import { describe, expect, it } from "vitest";

describe("step method's import order", () => {
	it("a module that reads a step's method holds its schema where the step method's module is imported first", async () => {
		await import("./step-method.js");
		const { StepDescriptorSchema } = await import("./step-discovery.js");
		const { DomainPreviewSchema } = await import("../../domains/domain-preview.js");
		expect([StepDescriptorSchema.safeParse({}).success, DomainPreviewSchema.safeParse({}).success]).toEqual([false, false]);
	});
});
