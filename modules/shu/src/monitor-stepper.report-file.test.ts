// The file a `saves shu to` step names: it is written once more as its feature ends, where the step wrote it, and by that feature alone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TFeatureStep } from "@haibun/core/lib/astepper.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import MonitorStepper from "./monitor-stepper.js";
import { reportHtml } from "./pipelines/monitor-report.js";
import { reportWriter } from "./root.js";

vi.mock("./pipelines/monitor-report.js", async (actual) => ({ ...(await actual<object>()), reportHtml: vi.fn(async () => "<!DOCTYPE html>") }));

const WHERE = "/reports/shu.html";

describe("the file a step saves the report to", () => {
	const written: string[] = [];
	let monitor: MonitorStepper;
	const saves = () => monitor.steps.savesShuTo.action({ where: WHERE }, { in: `saves shu to "${WHERE}"` } as TFeatureStep);
	const ends = () => monitor.cycles.endFeature?.({ shouldClose: false } as Parameters<NonNullable<typeof monitor.cycles.endFeature>>[0]);

	beforeEach(() => {
		written.length = 0;
		vi.spyOn(reportWriter, "write").mockImplementation((path) => void written.push(path));
		monitor = new MonitorStepper();
		monitor.world = getDefaultWorld();
	});
	afterEach(() => vi.restoreAllMocks());

	it("is written again as the feature ends, and not by a later feature that doesn't save a report", async () => {
		await saves();
		await ends();
		expect(written, "by the step, and at the feature's end").toEqual([WHERE, WHERE]);
		await ends();
		expect(written, "after a later feature").toEqual([WHERE, WHERE]);
	});

	it("isn't written as the feature ends where the step's own write failed, as it does for a caller that may not read what the report holds", async () => {
		vi.mocked(reportHtml).mockRejectedValueOnce(new Error("the caller may not read records"));
		await expect(saves()).rejects.toThrow("the caller may not read records");
		await ends();
		expect(written).toEqual([]);
	});
});
