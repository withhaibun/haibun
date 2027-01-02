import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { passWithDefaults, DEF_PROTO_OPTIONS, freePort } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import McpStepper from "./mcp-stepper.js";
import WebServerStepper from "./web-server-stepper.js";
import EveryCallerStepper, { everyCallerMay } from "./test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { MATCHING_METHOD, SHOW_STEPS_LINE, SHOW_STEPS_METHOD, readStepSummaries } from "@haibun/core/lib/step-discovery.js";
import { runRegistry } from "@haibun/core/lib/step-registry.js";
import { ToolListChangedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

class TestStepper extends AStepper {
	description = "Steps that check the MCP tools a run lists.";
	steps = declareSteps({
		testA: { description: TEST_STEP, exact: "test action a", action: async () => OK },
		verifyTools: {
			description: TEST_STEP,
			gwta: `verify mcp tools on port {port: ${DOMAIN_NUMBER}}`,
			action: async ({ port }) => {
				const mcpUrl = `http://localhost:${port}/mcp`;
				const client = new Client({ name: "client", version: "1.0" }, { capabilities: {} });
				try {
					await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl)));
					const { tools } = await client.listTools();
					const names = tools.map((tool) => tool.name);
					for (const expected of ["TestStepper-testA", "TestStepper-verifyTools", SHOW_STEPS_METHOD]) {
						if (!names.includes(expected)) throw Error(`${expected} is not listed among ${names.join(", ")}`);
					}
					const verifyTool = tools.find((tool) => tool.name === "TestStepper-verifyTools");
					if (!verifyTool || !(verifyTool.inputSchema as { properties?: Record<string, unknown> }).properties?.port)
						throw Error(`verifyTools doesn't list a port: ${JSON.stringify(verifyTool)}`);
					let listChanged = (): void => undefined;
					const toldOfChange = new Promise<void>((resolve) => (listChanged = resolve));
					client.setNotificationHandler(ToolListChangedNotificationSchema, () => listChanged());
					const registry = runRegistry(this.getWorld());
					const passes = registry.get("TestStepper-testA");
					if (!passes) throw Error("TestStepper-testA is not registered");
					registry.inject([{ ...passes, descriptor: { ...passes.descriptor, method: StepMethodSchema.parse("Injected-testA"), stepperName: "Injected" } }]);
					await toldOfChange;
					if (!(await client.listTools()).tools.some((tool) => tool.name === "Injected-testA"))
						throw Error("a step injected into actuality is not listed after the client was notified that the list changed");
					const instructions = client.getInstructions() ?? "";
					if (instructions.includes("TestStepper")) throw Error(`the instructions, set before any caller connects, name a stepper: ${instructions}`);
					if (!instructions.includes(SHOW_STEPS_METHOD)) throw Error(`the instructions don't state how to find a step: ${instructions}`);
					const shown = (await client.callTool({ name: MATCHING_METHOD, arguments: { text: "TestStepper-", statement: SHOW_STEPS_LINE } })) as { content: Array<{ text: string }> };
					const methods = readStepSummaries(JSON.parse(itemAt(shown.content, 0).text)).steps.map((step) => step.method);
					if (methods.join(",") !== "TestStepper-testA,TestStepper-verifyTools") throw Error(`show steps returned ${methods.join(", ")}`);
					const resources = await client.listResources();
					if (!resources.resources.find((r) => r.name === "Haibun MCP Server Info"))
						throw Error(`Missing Haibun MCP Server Info resource. Found: ${resources.resources.map((r) => r.name).join(", ")}`);
				} finally {
					await client.close();
				}
				return OK;
			},
		},
	});
}

describe("McpStepper tools", () => {
	it("states in its instructions how to find a step without naming a stepper, lists the caller's steps as tools, show steps among them, notifies a client when the list changes, and calls one", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/tools.feature",
			content: `
${everyCallerMay(EVERY_ACTION)}
serve mcp tools at "/mcp"
verify mcp tools on port ${port}
`,
		};

		const moduleOptions = { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(McpStepper, "PORT")]: String(port) };

		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, TestStepper, Haibun, LogicStepper, EveryCallerStepper], {
			...DEF_PROTO_OPTIONS,
			moduleOptions,
		});

		if (!result.ok) {
			throw new Error(JSON.stringify(result.featureResults, null, 2));
		}
		expect(result.ok).toBe(true);
	});
});
