import { beforeAll, describe, it, expect } from "vitest";
import { getDefaultWorld, warmPipeline } from "../lib/test/lib.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import ConsoleMonitorStepper, { QUIET_MS } from "./console-monitor-stepper.js";
import { getStepperOptionName } from "../lib/domains/util.js";
import { EVENT_KIND, EVENT_TYPE, HYPERMEDIA, LIFECYCLE_STAGE, type THaibunEvent } from "../lib/domains/protocol.js";
import { Runner } from "../lib/pipelines/runner.js";
import { asFeatures } from "../lib/test/resolver-features.js";
import { SYMBOLS } from "../lib/domains/symbols.js";

beforeAll(warmPipeline);

describe("ConsoleMonitorStepper", () => {
	it("refuses an option that isn't true or false", () => {
		for (const [name, { parse }] of Object.entries(new ConsoleMonitorStepper().options)) {
			expect(parse("no"), name).toHaveProperty("parseError");
			for (const stated of [true, false]) expect(parse(String(stated)), name).toEqual({ result: stated });
		}
	});

	it("receives events via onEvent hook", async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		const runner = new Runner(world);

		// Mock console.log to capture output
		const consoleLogs: string[] = [];
		const originalLog = console.log;
		console.log = (...args: unknown[]) => {
			consoleLogs.push(args.join(" "));
		};

		try {
			const features = asFeatures([{ path: "/features/test", content: 'given x as "hello"', base: "test-base" }]);

			// Include the ConsoleMonitorStepper
			const res = await runner.runFeaturesAndBackgrounds([VariablesStepper, Haibun, ConsoleMonitorStepper], { features, backgrounds: [] });

			expect(res.ok).toBe(true);

			// At least one step completion should have been logged to console.
			const stepLogs = consoleLogs.filter((log) => log.includes(SYMBOLS.passed.glyph) || log.includes(SYMBOLS.failed.glyph));
			expect(stepLogs.length).toBeGreaterThan(0);
		} finally {
			// Restore console.log
			console.log = originalLog;
		}
	});

	it("shows the innermost step that runs, how long it has run, and the latest log of the outermost step that runs, once the console stays without a line", async () => {
		// The clock holds one time, so the monitor's start and the steps' start are the same instant and only a stated time passes.
		const started = Date.parse("2026-01-01T00:00:00Z");
		const base = getDefaultWorld({ HAIBUN_LOG_LEVEL: "info" });
		const world = { ...base, clock: { ...base.clock, now: () => started } };
		const monitor = new ConsoleMonitorStepper();
		await monitor.setWorld(world, [monitor]);
		const consoleLogs: string[] = [];
		const originalLog = console.log;
		console.log = (...args: unknown[]) => void consoleLogs.push(args.join(" "));
		try {
			await monitor.cycles.startActuality();
			const step = (id: string, stage: (typeof LIFECYCLE_STAGE)[keyof typeof LIFECYCLE_STAGE], line: string): THaibunEvent =>
				({ id, timestamp: started, source: "haibun", kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.step, stage, level: "trace", in: line, status: "running" }) as THaibunEvent;
			monitor.cycles.onEvent(step("0.1.1.1", LIFECYCLE_STAGE.start, "the federation's instances serve"));
			monitor.cycles.onEvent(step("0.1.1.1.6", LIFECYCLE_STAGE.start, "start haibun instances together"));
			monitor.cycles.onEvent({
				id: "0.1.1.1.6.log.1",
				timestamp: started,
				source: "haibun",
				kind: EVENT_KIND.log,
				level: "trace",
				message: "forked instance 12\u001b[2J",
			} as THaibunEvent);
			monitor.showRunning(started + QUIET_MS - 1);
			expect(consoleLogs, "before the console stays quiet for its interval").toEqual([]);
			monitor.showRunning(started + QUIET_MS);
			expect(consoleLogs).toEqual([expect.stringContaining(`running for ${QUIET_MS / 1000} s: start haibun instances together: forked instance 12`)]);
			expect(consoleLogs.join(""), "a control character a log carries").not.toContain("\u001b");
			monitor.cycles.onEvent(step("0.1.1.1.6", LIFECYCLE_STAGE.end, "start haibun instances together"));
			monitor.cycles.onEvent(step("0.1.1.1", LIFECYCLE_STAGE.end, "the federation's instances serve"));
			monitor.showRunning(started + 3 * QUIET_MS);
			expect(
				consoleLogs.filter((line) => line.includes("running for")),
				"once each step in flight ended",
			).toHaveLength(1);
		} finally {
			console.log = originalLog;
			await monitor.cycles.endActuality();
		}
	});

	it("handles verbose mode", async () => {
		const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "none" });
		world.moduleOptions = { ...world.moduleOptions, CONSOLE_MONITOR_VERBOSE: "true" };
		const runner = new Runner(world);

		const consoleLogs: string[] = [];
		const originalLog = console.log;
		console.log = (...args: unknown[]) => {
			consoleLogs.push(args.join(" "));
		};

		try {
			const features = asFeatures([{ path: "/features/test", content: 'given y as "world"', base: "test-base" }]);

			const res = await runner.runFeaturesAndBackgrounds([VariablesStepper, Haibun, ConsoleMonitorStepper], { features, backgrounds: [] });

			expect(res.ok).toBe(true);
		} finally {
			console.log = originalLog;
		}
	});

	describe("a step's product summary", () => {
		const SUMMARY = "3 Actions: 2 open";
		const ended = (products: Record<string, unknown>): THaibunEvent =>
			({
				id: "0.1.0.1",
				timestamp: 1,
				source: "haibun",
				kind: EVENT_KIND.lifecycle,
				type: EVENT_TYPE.step,
				stage: LIFECYCLE_STAGE.end,
				level: "info",
				in: "list",
				status: "completed",
				verdict: "proved",
				products,
			}) as THaibunEvent;
		const shownFor = async (products: boolean, event: THaibunEvent): Promise<string[]> => {
			const world = getDefaultWorld({ HAIBUN_LOG_LEVEL: "info" });
			const monitor = new ConsoleMonitorStepper();
			world.moduleOptions = {
				...world.moduleOptions,
				[getStepperOptionName(monitor, "CONSOLE_MONITOR_PRODUCTS")]: String(products),
				[getStepperOptionName(monitor, "CONSOLE_MONITOR_LIFECYCLE")]: "false",
			};
			await monitor.setWorld(world, [monitor]);
			const consoleLogs: string[] = [];
			const originalLog = console.log;
			console.log = (...args: unknown[]) => void consoleLogs.push(args.join(" "));
			try {
				await monitor.cycles.startActuality();
				monitor.cycles.onEvent(event);
			} finally {
				console.log = originalLog;
				await monitor.cycles.endActuality();
			}
			return consoleLogs;
		};

		it("is the only line a step's end shows where the monitor shows products and not lifecycle", async () => {
			expect(await shownFor(true, ended({ [HYPERMEDIA.SUMMARY]: SUMMARY }))).toEqual([expect.stringContaining(SUMMARY)]);
		});

		it("isn't shown where the option is off, or where the products state no summary", async () => {
			expect(await shownFor(false, ended({ [HYPERMEDIA.SUMMARY]: SUMMARY }))).toEqual([]);
			expect(await shownFor(true, ended({}))).toEqual([]);
		});
	});
});
