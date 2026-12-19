import { describe, it, expect, vi, beforeEach } from "vitest";
import TuiMonitorStepper, { PROMPT_CANCELLED } from "./monitor-tui-stepper.js";
import { TWorld } from "@haibun/core/lib/world.js";

describe("TuiMonitorStepper", () => {
	let stepper: TuiMonitorStepper;
	let mockWorld: TWorld;

	beforeEach(() => {
		stepper = new TuiMonitorStepper();
		mockWorld = { prompter: { subscribe: vi.fn() } } as unknown as TWorld;
	});

	it("subscribes to world prompter on setWorld", async () => {
		await stepper.setWorld(mockWorld, []);
		expect(mockWorld.prompter.subscribe).toHaveBeenCalledWith(stepper);
	});

	it("handles prompt and resolve", async () => {
		const prompt = { id: "p1", message: "test prompt" };

		// prompt() sets promptResolver. resolve() doesn't depend on the ink render that startActuality creates.

		const promptPromise = stepper.prompt(prompt);

		stepper.resolve("p1", "choice");

		const result = await promptPromise;
		expect(result).toBe("choice");
	});

	it("handles cancel", async () => {
		const prompt = { id: "p2", message: "to cancel" };
		const promptPromise = stepper.prompt(prompt);

		stepper.cancel("p2");

		await expect(promptPromise).rejects.toThrow(PROMPT_CANCELLED);
	});
});
