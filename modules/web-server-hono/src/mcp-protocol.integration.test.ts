import { PRESENTED_REQUEST_HEADERS } from "./domains/web-server.js";
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { passWithDefaults, DEF_PROTO_OPTIONS, freePort } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import McpStepper from "./mcp-stepper.js";
import WebServerStepper from "./web-server-stepper.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { DOMAIN_NUMBER, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

interface _ListToolsResult {
	tools: { name: string; description?: string }[];
}

interface _CallToolResult {
	content: { type: string; text: string }[];
}

class TestStepper extends AStepper {
	description = "Steps an MCP client calls, and a step that checks the MCP protocol a run serves.";
	steps = declareSteps({
		testStep: {
			description: TEST_STEP,
			exact: "test mcp action",
			action: () => {
				return OK;
			},
		},
		testStepWithSpaces: {
			description: TEST_STEP,
			gwta: `test mcp action with { arg: ${DOMAIN_TEXT} }`,
			action: ({ arg }) => {
				if (arg !== "spaced") throw Error(`expected spaced, got ${arg}`);
				return OK;
			},
		},
		verifyProtocol: {
			description: TEST_STEP,
			gwta: `verify mcp protocol on port {port: ${DOMAIN_NUMBER}}`,
			action: async ({ port }) => {
				const mcpUrl = `http://localhost:${port}/mcp`;
				// A browser sends a preflight before the headers a signed invocation carries, and sends each header only where the preflight's response allows it.
				const preflight = await fetch(mcpUrl, { method: "OPTIONS" });
				const allowed = (preflight.headers.get("access-control-allow-headers") ?? "").toLowerCase().split(", ");
				const refused = PRESENTED_REQUEST_HEADERS.filter((header) => !allowed.includes(header));
				if (refused.length > 0) throw new Error(`a browser's preflight doesn't allow ${refused.join(", ")}`);
				// Manual JSON-RPC handshake to bypass SDK transport issues in test environment
				const rpcPayload = {
					jsonrpc: "2.0",
					id: 1,
					method: "initialize",
					params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test-client", version: "1.0" } },
				};

				const response = await fetch(mcpUrl, {
					method: "POST",
					headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
					body: JSON.stringify(rpcPayload),
				});

				if (!response.ok) {
					const txt = await response.text();
					throw new Error(`MCP handshake failed: ${response.status} ${txt}`);
				}

				const json: unknown = await response.json();
				const parsed = InitializeResponseSchema.safeParse(json);
				if (!parsed.success) throw new Error(`Invalid MCP initialize response: ${JSON.stringify(json)}`);
				const { result } = parsed.data;

				if (result.serverInfo.name !== "haibun-mcp") {
					throw new Error(`Unexpected server name: ${String(result.serverInfo.name)}`);
				}

				// Also check version presence
				if (!result.serverInfo.version) {
					throw new Error("Server version missing");
				}

				return OK;
			},
		},
	});
}

/** The part of an MCP initialize response the test reads: the server's name and version. */
const InitializeResponseSchema = z.object({ result: z.object({ serverInfo: z.object({ name: z.string(), version: z.string().optional() }) }) });
describe("McpStepper Protocol Conformance", () => {
	it("allows a browser's preflight and completes the MCP initialize handshake over HTTP", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
serve mcp tools at "/mcp"
verify mcp protocol on port ${port}
`,
		};

		const moduleOptions = { [getStepperOptionName(WebServerStepper, "PORT")]: String(port) };

		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, TestStepper, LogicStepper], { ...DEF_PROTO_OPTIONS, moduleOptions });
		if (!result.ok) {
			let errors = "";
			for (const fr of result.featureResults || []) {
				for (const sr of fr.stepResults) {
					if (!sr.ok) {
						errors += `Step FAILED: ${sr.in} - RESULT: ${JSON.stringify(sr, (key, value) => (key === "world" || key === "shared" ? undefined : value))}\n`;
					}
				}
			}
			throw new Error(`Feature failed:\n${errors}`);
		}
		expect(result.ok).toBe(true);
	}, 15000);
});
