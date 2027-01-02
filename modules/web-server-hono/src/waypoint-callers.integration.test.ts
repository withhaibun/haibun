/**
 * A caller over RPC and a caller over MCP each find a waypoint as they find a step, from what the transport first offers alone: the
 * handshake and the read of the definitions over RPC, and the list of tools over MCP. Each finds the waypoint by a word of its
 * description, calls it by the method its entry states with its parameters, and reads that the call held.
 */
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { passWithDefaults, DEF_PROTO_OPTIONS, freePort } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import McpStepper from "./mcp-stepper.js";
import WebServerStepper from "./web-server-stepper.js";
import EveryCallerStepper, { everyCallerMay } from "./test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { AStepper, type CStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { MATCHING_METHOD, SHOW_STEP_DEFINITIONS_LINE, WAYPOINTS_AMONG_STEPS, readStepDefinitions, type TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { ACTION_BEGIN, HandshakeSchema } from "@haibun/core/lib/rpc-wire.js";
import { ENTRY_KIND, waypointMethod } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

const OUTCOME = "Greeted {who}";
/** A word of the waypoint's description, which is its wayfare's title. */
const WORD = "newcomer";
const WAYFARE = [wayfareHeading(`Welcome a ${WORD}`), "given greeted as {who}", `waypoint ${OUTCOME} with variable greeted is {who}`];
const JSON_HEADERS = { "Content-Type": "application/json" };
const AnswerSchema = z.record(z.string(), z.unknown());

/** What a caller found and read: the definition a word of its description returned, what its call answered, and the value its wayfare set. */
type TFound = { definition: TStepDefinition; answer: Record<string, unknown>; greeted: unknown; firstOffered: string };

/** A stepper whose step finds and calls the waypoint as `caller` does, at the port its line states, and holds what it found. */
function callingStepper(caller: (port: number) => Promise<Omit<TFound, "greeted">>) {
	const held: { found?: TFound } = {};
	class CallerStepper extends AStepper {
		description = "Finds a waypoint and calls it, as a caller over a transport does.";
		steps = declareSteps({
			findAndCall: {
				description: TEST_STEP,
				gwta: `a caller at port {port: ${DOMAIN_NUMBER}} finds the waypoint and calls it`,
				action: async ({ port }) => {
					held.found = { ...(await caller(Number(port))), greeted: await this.getWorld().shared.get("greeted") };
					return OK;
				},
			},
		});
	}
	return { CallerStepper, held };
}

/** Runs a feature that serves `served` and whose caller finds and calls the waypoint, and returns what the caller found. */
async function foundBy(caller: (port: number) => Promise<Omit<TFound, "greeted">>, served: string[], steppers: CStepper[]): Promise<TFound> {
	const port = await freePort();
	const { CallerStepper, held } = callingStepper(caller);
	const feature = {
		path: "/features/waypoint-callers.feature",
		content: [everyCallerMay(EVERY_ACTION), ...served, `a caller at port ${port} finds the waypoint and calls it`, ...WAYFARE].join("\n"),
	};
	const moduleOptions = {
		[getStepperOptionName(WebServerStepper, "PORT")]: String(port),
		[getStepperOptionName(WebServerStepper, "RPC")]: "true",
		[getStepperOptionName(McpStepper, "PORT")]: String(port),
	};
	const result = await passWithDefaults([feature], [WebServerStepper, ...steppers, CallerStepper, WayfareStepper, VariablesStepper, Haibun, LogicStepper, EveryCallerStepper], {
		...DEF_PROTO_OPTIONS,
		moduleOptions,
	});
	expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	if (held.found === undefined) throw new Error("the caller's step didn't run");
	return held.found;
}

/** The one entry a read of the definitions by WORD returned. */
const oneDefinition = (products: unknown): TStepDefinition => {
	const { steps } = readStepDefinitions(products);
	expect(steps.map(({ method }) => method)).toEqual([waypointMethod(OUTCOME)]);
	return itemAt(steps, 0);
};

const expectFound = ({ definition, greeted }: TFound): void => {
	expect(definition).toMatchObject({ kind: ENTRY_KIND.waypoint, pattern: OUTCOME, callable: true, _links: { call: { method: waypointMethod(OUTCOME) } } });
	expect(Object.keys(definition.inputSchema.properties)).toEqual(["who"]);
	expect(greeted, "the call ran the waypoint's wayfare with its value").toBe("Ada");
};

describe("a caller that finds a waypoint as it finds a step", () => {
	it("over RPC, from the handshake and the read of the definitions", async () => {
		const found = await foundBy(
			async (port) => {
				const url = `http://localhost:${port}/rpc`;
				const post = async (body: Record<string, unknown>) =>
					AnswerSchema.parse(
						await (
							await fetch(`${url}/${String(body.method)}`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: "1", params: {}, ...body }) })
						).json(),
					);
				const { actualityId } = HandshakeSchema.parse(await post({ method: ACTION_BEGIN }));
				const read = await post({ method: MATCHING_METHOD, params: { text: WORD, statement: SHOW_STEP_DEFINITIONS_LINE }, actualityId, asks: "read" });
				const definition = oneDefinition(read);
				const shown = readStepDefinitions(
					await post({ method: MATCHING_METHOD, params: { text: "Haibun-showStepDefinitions", statement: SHOW_STEP_DEFINITIONS_LINE }, actualityId, asks: "read" }),
				);
				const answer = await post({ method: definition._links.call.method, params: { who: "Ada" }, actualityId });
				return { definition, answer, firstOffered: itemAt(shown.steps, 0).description };
			},
			['webserver is listening for "waypoint-callers"'],
			[],
		);
		expectFound(found);
		expect(found.answer.error, "the call held").toBeUndefined();
		expect(found.firstOffered, "the read of the definitions states that it lists waypoints").toContain(WAYPOINTS_AMONG_STEPS);
	});

	it("over MCP, from the list of tools", async () => {
		const found = await foundBy(
			async (port) => {
				const client = new Client({ name: "client", version: "1.0" }, { capabilities: {} });
				try {
					await client.connect(new StreamableHTTPClientTransport(new URL(`http://localhost:${port}/mcp`)));
					const { tools } = await client.listTools();
					const tool = tools.find(({ description }) => description?.includes(WORD));
					if (tool === undefined) throw new Error(`no tool's description holds "${WORD}" among ${tools.map(({ name }) => name).join(", ")}`);
					const read = z
						.object({ content: z.array(z.object({ text: z.string() })) })
						.parse(await client.callTool({ name: MATCHING_METHOD, arguments: { text: tool.name, statement: SHOW_STEP_DEFINITIONS_LINE } }));
					const definition = oneDefinition(JSON.parse(itemAt(read.content, 0).text));
					const answer = AnswerSchema.parse(await client.callTool({ name: tool.name, arguments: { who: "Ada" } }));
					return { definition, answer, firstOffered: client.getInstructions() ?? "" };
				} finally {
					await client.close();
				}
			},
			['serve mcp tools at "/mcp"'],
			[McpStepper],
		);
		expectFound(found);
		expect(found.answer.isError, "the call held").not.toBe(true);
		expect(found.firstOffered, "the instructions state that the list holds waypoints").toContain(WAYPOINTS_AMONG_STEPS);
	});
});
