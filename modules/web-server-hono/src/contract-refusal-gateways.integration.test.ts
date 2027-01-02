/**
 * A call that its step's contract refuses responds with the refusal's statement: the statement in Unicode notation, its verdict,
 * and the triple that determined it. A call over RPC reads the refusal as its response, and a tool call over MCP from the `_meta` of the
 * failed tool's result, so each caller reads the same record of why its call was refused. A client that listed the tools checks a
 * result's structured content against the tool's output schema, so a refusal isn't stated there.
 */
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { RpcRefusalSchema, type TRpcRefusal, unexplainedRemedy } from "@haibun/core/lib/rpc-wire.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { REQUIRED_ISSUE } from "@haibun/core/lib/tool-validation.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import McpStepper from "./mcp-stepper.js";
import { REFUSAL_META } from "./pipelines/mcp.js";
import { actualityAt } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { DEF_PROTO_OPTIONS, freePort, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { AStepper, type IHasCycles, type IStepperCycles, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { doesntHold, parameter } from "@haibun/core/lib/steps/domains/contract.js";
import { GRANT, GrantSchema, REVOKED_GRANT } from "@haibun/core/lib/test/contract-grants.js";
import { Access } from "@haibun/core/lib/resources.js";
import { actionNotOK, actionOKWithProducts, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { DOMAIN_LINK } from "@haibun/core/lib/domains/domains.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import WebServerStepper from "./web-server-stepper.js";
import EveryCallerStepper, { everyCallerMay } from "./test/every-caller-stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** A delegation from a grant: its id. */
const DelegationSchema = z.object({ id: z.string() });
const GRANT_DOMAIN = "rpc-contract-grant";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[GRANT_DOMAIN]: z.output<typeof GrantSchema>;
		[GRANT_STATED_DOMAIN]: z.output<typeof GrantStatedSchema>;
	}
}
const DELEGATION_DOMAIN = "rpc-contract-delegation";
const GRANT_STATED_DOMAIN = "rpc-contract-grant-stated";
/** The grant a tool call states, by name: a revoked one, or none. */
const GrantStatedSchema = z.enum(["revoked", "unstated"]);
const GRANTS = {
	unstated: undefined,
	revoked: { id: "urn:grant:revoked", accessLevel: Access.confidential, generatedAtTime: "2026-10-01T00:00:00Z", revoked: "2026-11-01T00:00:00Z" },
} satisfies Record<z.output<typeof GrantStatedSchema>, z.input<typeof GrantSchema> | undefined>;
const METHOD = "Delegating-delegate";

/** Delegates from a grant under a contract that requires the grant isn't revoked. */
class Delegating extends AStepper implements IHasCycles {
	description = "Delegates from a grant under a contract that requires the grant isn't revoked.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [GRANT_DOMAIN], ...GRANT, description: "A grant a call states" }),
				declareDomain({ selectors: [GRANT_STATED_DOMAIN], schema: GrantStatedSchema, description: "The grant a tool call states" }),
				declareDomain({ selectors: [DELEGATION_DOMAIN], schema: DelegationSchema, description: "A delegation from a grant" }),
			],
			relations: [REVOKED_GRANT],
		}),
	};
	steps = declareSteps({
		delegate: {
			description: TEST_STEP,
			gwta: `delegate from {grant: ${GRANT_DOMAIN}}`,
			contract: { products: DELEGATION_DOMAIN, requires: [doesntHold(REVOKED_GRANT, parameter("grant"))], actionType: OUTSIDE_ACTION.create },
			action: ({ grant }) => Promise.resolve(actionOKWithProducts({ id: `${grant.id}:delegated` })),
		},
	});
}

/** Calls `delegate` over RPC and as a tool call over MCP, and holds the refusal each response states. */
class Calling extends AStepper {
	description = "Calls a step over RPC and as a tool call, and holds the refusal each response states.";
	refusals: TRpcRefusal[] = [];
	toolRefusals: TRpcRefusal[] = [];
	steps = declareSteps({
		call: {
			description: TEST_STEP,
			gwta: `call delegate from the {grant: ${GRANT_STATED_DOMAIN}} grant at {url: ${DOMAIN_LINK}}`,
			action: async ({ grant, url }) => {
				const body = { jsonrpc: "2.0", id: "1", method: METHOD, params: { grant: GRANTS[grant] }, actualityId: await actualityAt(new URL(String(url)).origin) };
				const response = await fetch(String(url), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
				const parsed = RpcRefusalSchema.safeParse(await response.json());
				if (!parsed.success) return actionNotOK(`the response to ${METHOD} doesn't state a refusal: ${parsed.error.message}`);
				this.refusals.push(parsed.data);
				return OK;
			},
		},
		callTool: {
			description: TEST_STEP,
			gwta: `call the delegate tool from the {grant: ${GRANT_STATED_DOMAIN}} grant at {url: ${DOMAIN_LINK}}`,
			action: async ({ grant, url }) => {
				const client = new Client({ name: "contract-refusal", version: "1.0" }, { capabilities: {} });
				await client.connect(new StreamableHTTPClientTransport(new URL(String(url))));
				try {
					// The client holds the output schema of each tool it lists, and checks the results of the tool's calls against it.
					const { tools } = await client.listTools();
					if (tools.find(({ name }) => name === METHOD)?.outputSchema === undefined) return actionNotOK(`the tool ${METHOD} states no output schema`);
					const result = CallToolResultSchema.parse(await client.callTool({ name: METHOD, arguments: { grant: GRANTS[grant] } }));
					const parsed = RpcRefusalSchema.safeParse(result._meta?.[REFUSAL_META]);
					if (result.isError !== true || !parsed.success) return actionNotOK(`the tool ${METHOD} doesn't state a refusal: ${JSON.stringify(result)}`);
					this.toolRefusals.push(parsed.data);
					return OK;
				} finally {
					await client.close();
				}
			},
		},
	});
}

describe("a call that its step's contract refuses", () => {
	it("responds with the statement that refused it, its verdict and the triple that determined it, the same over RPC and as a tool call", { timeout: 120_000 }, async () => {
		const port = await freePort();
		const options = {
			...DEF_PROTO_OPTIONS,
			moduleOptions: {
				[getStepperOptionName(WebServerStepper, "PORT")]: String(port),
				[getStepperOptionName(WebServerStepper, "RPC")]: "true",
				[getStepperOptionName(McpStepper, "PORT")]: String(port),
			},
		};
		const content = [
			everyCallerMay("Delegating:delegate"),
			'serve mcp tools at "/mcp"',
			'webserver is listening for "contract-refusal"',
			...GrantStatedSchema.options.flatMap((grant) => [
				`call delegate from the "${grant}" grant at "http://localhost:${port}/rpc/${METHOD}"`,
				`call the delegate tool from the "${grant}" grant at "http://localhost:${port}/mcp"`,
			]),
		].join("\n");
		const result = await passWithDefaults(
			[{ path: "/features/contract-refusal.feature", content }],
			[WebServerStepper, McpStepper, Delegating, Calling, LogicStepper, EveryCallerStepper],
			options,
		);
		expect(result.ok).toBe(true);
		const calling = result.world.runtime.steppers?.find((stepper) => stepper instanceof Calling);
		const { refusals, toolRefusals } = calling as Calling;
		const [refusal, unstated] = refusals;
		expect(refusal?.error).toContain("its contract requires that not that grant is revoked, which is refuted");
		expect(refusal?.statement?.statement).toBe("not that grant is revoked");
		expect(refusal?.error, "the second sentence is the remedy the verdict determines").toContain(refusal?.statement?.remedy);
		expect(refusal?.statement?.verdict).toBe(VERDICT.refuted);
		expect(refusal?.statement?.decidedBy).toContain("revoked_grant");
		for (const { step, remedy } of [refusal, toolRefusals[0]].filter((one) => one !== undefined))
			expect(remedy, "a refused call names the record of its step, which its remedy opens").toEqual(unexplainedRemedy(METHOD, z.string().parse(step)));
		expect(unstated, "a call whose input doesn't validate states the field to correct").toMatchObject(fieldRefusal("grant", REQUIRED_ISSUE));
		expect(
			toolRefusals.map((one, at) => (one.step === undefined ? one : { ...one, step: refusals[at]?.step, remedy: refusals[at]?.remedy })),
			"a tool call reads the same record as an RPC call, beside the record of its own step, which its remedy opens",
		).toEqual(refusals);
	});
});
