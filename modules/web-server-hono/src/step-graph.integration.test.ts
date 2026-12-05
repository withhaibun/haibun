/**
 * web-server-hono's steppers held to the typed step graph their baseline records: each finding of the chain lint about them is
 * one the file names, and a finding fixed is removed from it.
 */
import { describe, it } from "vitest";
import path from "node:path";
import { expectStepGraphAsRecorded } from "@haibun/logic/test/step-graph-baseline.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import McpStepper from "./mcp-stepper.js";
import RecordingRelayStepper from "./relay-stepper.js";
import WebServerStepper from "./web-server-stepper.js";

describe("the typed step graph of web-server-hono's steppers", () => {
	it("has only the findings its baseline records", { timeout: 60_000 }, async () => {
		await expectStepGraphAsRecorded({
			owned: [WebServerStepper, McpStepper],
			unloaded: [{ stepper: RecordingRelayStepper, why: "it declares no step: a relay starts from the config, and a quantifier reads its exchanges" }],
			alongside: [Haibun],
			baselineFile: path.join(import.meta.dirname, "step-graph.baseline.json"),
			sourceDir: import.meta.dirname,
		});
	});
});
