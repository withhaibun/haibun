import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { InMemorySpanExporter, NodeTracerProvider, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-node";
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from "@opentelemetry/sdk-logs";
import { logs } from "@opentelemetry/api-logs";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import {
	BlipEvent,
	EVENT_KIND,
	EVENT_TYPE,
	LifecycleEvent,
	LIFECYCLE_STAGE,
	LOG_LEVEL_INFO,
	LogEvent,
	STATUS,
	VERDICT,
	type THaibunEvent,
} from "@haibun/core/lib/domains/protocol.js";
import MonitorOtelStepper, { EXPORTED_LEVEL, flushFailedSaid } from "./monitor-otel-stepper.js";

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
/** The monitor over the providers this file registers, whose exporters hold what they export. */
class RecordedMonitor extends MonitorOtelStepper {
	protected override providers = () => ({ tracerProvider: provider("traces", () => Promise.resolve()), loggerProvider: provider("logs", () => Promise.resolve()) });
}

/** Starts a monitor that exports up to `level`. */
async function started<T extends MonitorOtelStepper>(monitor: T, level: AccessLevel): Promise<T> {
	const world = getDefaultWorld();
	world.moduleOptions = { [getStepperOptionName(monitor, EXPORTED_LEVEL)]: level };
	await monitor.setWorld(world, []);
	await monitor.cycles.startActuality?.({ featureFilter: undefined } as never);
	return monitor;
}

describe("monitor-otel at the end of actuality", () => {
	it("fails, stating the export that failed, after it shuts down each provider", async () => {
		const stepper = await started(new RefusedMonitor(), Access.confidential);
		await expect(stepper.cycles.endActuality?.({} as never)).rejects.toThrow(flushFailedSaid("traces", "collector refused"));
		expect(shutdowns.sort()).toEqual(["logs", "traces"]);
	});
});

describe("the events monitor-otel exports", () => {
	const [spans, records] = [new InMemorySpanExporter(), new InMemoryLogRecordExporter()];
	const [FEATURE, SECRET_LINE, OPEN_LINE, FAILURE, SAID] = [
		"/a-private-feature.ts",
		"read the confidential mail",
		"list the open letters",
		"no such mail",
		"a confidential statement",
	];
	const at = (id: string, accessLevel: AccessLevel) => ({ id, timestamp: 1, accessLevel });
	const step = (id: string, line: string, accessLevel: AccessLevel) => {
		const called = { ...at(id, accessLevel), kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.step, in: line, stepperName: "Mail", actionName: "read" };
		return {
			start: LifecycleEvent.parse({ ...called, stage: LIFECYCLE_STAGE.start }),
			failed: LifecycleEvent.parse({ ...called, stage: LIFECYCLE_STAGE.end, status: STATUS.failed, error: FAILURE, verdict: VERDICT.refuted }),
		};
	};
	const feature = (stage: string, ended = {}) =>
		LifecycleEvent.parse({ ...at("0.1", Access.confidential), kind: EVENT_KIND.lifecycle, type: EVENT_TYPE.feature, stage, featurePath: FEATURE, featureName: FEATURE, ...ended });
	const [secret, open] = [step("0.1.1", SECRET_LINE, Access.confidential), step("0.1.2", OPEN_LINE, Access.disclosed)];
	const EVENTS: THaibunEvent[] = [
		feature(LIFECYCLE_STAGE.start),
		secret.start,
		LogEvent.parse({ ...at("0.1.1", Access.confidential), kind: EVENT_KIND.log, level: LOG_LEVEL_INFO, message: SAID }),
		secret.failed,
		open.start,
		// The step reads at disclosed and fails on what a confidential record states.
		{ ...open.failed, accessLevel: Access.confidential },
		feature(LIFECYCLE_STAGE.end, { status: STATUS.failed }),
	];
	const exported = () =>
		JSON.stringify([
			spans.getFinishedSpans().map(({ name, status, attributes, events }) => ({ name, status, attributes, events })),
			records.getFinishedLogRecords().map(({ body, attributes }) => ({ body, attributes })),
		]);

	beforeAll(() => {
		new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }).register();
		logs.setGlobalLoggerProvider(new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: records })] }));
	});
	beforeEach(() => {
		spans.reset();
		records.reset();
	});

	it("exports every event where the exported level is confidential", async () => {
		const monitor = await started(new RecordedMonitor(), Access.confidential);
		for (const event of EVENTS) await monitor.cycles.onEvent?.(event);
		for (const stated of [FEATURE, SECRET_LINE, OPEN_LINE, FAILURE, SAID]) expect(exported()).toContain(stated);
	});

	it("states nothing of a confidential event where the exported level is unrestricted, and exports the disclosed ones", async () => {
		const monitor = await started(new RecordedMonitor(), Access.unrestricted);
		for (const event of EVENTS) await monitor.cycles.onEvent?.(event);
		expect(exported()).toContain(OPEN_LINE);
		for (const stated of [FEATURE, SECRET_LINE, FAILURE, SAID]) expect(exported()).not.toContain(stated);
	});

	it("leaves a confidential blip out of an opened step's span, and adds a disclosed one", async () => {
		const monitor = new RecordedMonitor();
		await started(monitor, Access.unrestricted);
		await monitor.cycles.onEvent?.(open.start);
		const blip = (name: string, accessLevel: AccessLevel) => BlipEvent.parse({ ...at("0.1.2", accessLevel), kind: "blip", name, seqPath: "0.1.2", value: 1 });
		for (const event of [blip("test.private", Access.confidential), blip("test.opened", Access.disclosed)]) monitor.getWorld().eventLogger.emit(event);
		await monitor.cycles.onEvent?.({ ...open.failed });
		expect(spans.getFinishedSpans().flatMap(({ events }) => events.map(({ name }) => name))).toEqual(["test.opened"]);
	});
});
