import { describe, expect, it } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import MonitorOtelStepper, { flushFailedSaid } from "./monitor-otel-stepper.js";

const shutdowns: string[] = [];
const provider = (name: string, flush: () => Promise<void>) => ({
	forceFlush: flush,
	shutdown: () => {
		shutdowns.push(name);
		return Promise.resolve();
	},
});
/** The monitor over providers whose collector refuses the traces' export. */
class RefusedMonitor extends MonitorOtelStepper {
	protected override providers = () => ({
		tracerProvider: provider("traces", () => Promise.reject(new Error("collector refused"))),
		loggerProvider: provider("logs", () => Promise.resolve()),
	});
}

describe("monitor-otel at the end of actuality", () => {
	it("fails, stating the export that failed, after it shuts down each provider", async () => {
		const stepper = new RefusedMonitor();
		await stepper.setWorld(getDefaultWorld(), []);
		await stepper.cycles.startActuality?.({ featureFilter: undefined } as never);
		await expect(stepper.cycles.endActuality?.({} as never)).rejects.toThrow(flushFailedSaid("traces", "collector refused"));
		expect(shutdowns.sort()).toEqual(["logs", "traces"]);
	});
});
