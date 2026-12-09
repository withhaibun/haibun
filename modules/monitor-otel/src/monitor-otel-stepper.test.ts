import { describe, expect, it, vi } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";

const shutdowns: string[] = [];
const provider = (name: string, flush: () => Promise<void>) => ({
	forceFlush: flush,
	shutdown: () => {
		shutdowns.push(name);
		return Promise.resolve();
	},
});
vi.mock("./root.js", () => ({
	otelProviders: () => ({ tracerProvider: provider("traces", () => Promise.reject(new Error("collector refused"))), loggerProvider: provider("logs", () => Promise.resolve()) }),
}));

describe("monitor-otel at the end of actuality", () => {
	it("fails, stating the export that failed, after it shuts down each provider", async () => {
		const { default: MonitorOtelStepper } = await import("./monitor-otel-stepper.js");
		const stepper = new MonitorOtelStepper();
		await stepper.setWorld(getDefaultWorld(), []);
		await stepper.cycles.startActuality?.({ featureFilter: undefined } as never);
		await expect(stepper.cycles.endActuality?.({} as never)).rejects.toThrow(/flushing traces failed: collector refused/);
		expect(shutdowns.sort()).toEqual(["logs", "traces"]);
	});
});
