import { describe, expect, it } from "vitest";
import * as z from "zod";
import { StepGraphBaselineFileSchema } from "./step-graph-baseline.js";

describe("the step-graph baseline file schema", () => {
	it("matches haibun-logic-step-graph-baseline.schema.json", async () => {
		const schema = `${JSON.stringify(z.toJSONSchema(StepGraphBaselineFileSchema, { target: "draft-2020-12" }), null, 2)}\n`;
		await expect(schema).toMatchFileSnapshot("../../haibun-logic-step-graph-baseline.schema.json");
	});
});
