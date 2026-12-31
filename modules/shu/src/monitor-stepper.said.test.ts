// What a run logs becomes a record under the step that logged it, so a reader who was not there to hear it asks for it
// the way they ask for anything else. The record is the durable copy of a statement the reader was already told over
// the stream, which is why writing it isn't announced.
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as z from "zod";
import { actualityFeatureOf, formatRecordName } from "@haibun/core/lib/seq-path.js";
import { isRead, leavesRecord } from "@haibun/core/lib/domains/actions.js";
import type { QuadStore } from "@haibun/core/lib/quad-store.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { storeDeclaring, TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { asDomainKey, registerDomains } from "@haibun/core/lib/domains/domains.js";
import { LOG_MESSAGE_FIELD, LOG_MESSAGE_LABEL, logMessageDomainDefinition } from "@haibun/core/lib/domains/log-message.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL, runArtifactDomainDefinition, RunArtifactSchema } from "@haibun/core/lib/domains/run-artifact.js";
import { ArtifactEvent, HAIBUN_LOG_LEVELS, type THaibunEvent, type TLogEvent } from "@haibun/core/lib/domains/protocol.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { StepRegistry, createStepTool } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { buildFeatureStepForTransport } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { dispatchStep } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { StoreClosingError } from "@haibun/core/lib/domains/store-closing.js";
import MonitorStepper, { logLineOf } from "./monitor-stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { droppedSaid, leftAtCloseSaid } from "./monitor-stepper.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const said = (over: Partial<THaibunEvent> = {}): THaibunEvent =>
	({ id: "0.1.2", timestamp: 1700, kind: "log", level: "warn", message: "what it said", ...over }) as unknown as THaibunEvent;

/** The actuality that holds these records: one feature of one process, which is what an actuality feature is. */
const TAG = { key: "1700000000000", featureNum: 1 };

/** What the monitor's event logger does with a warning: `IGNORED` drops it, and `LOGGED` emits it as a log event to the
 *  monitor, as actuality's logger does. */
const WARNINGS = { IGNORED: "ignored", LOGGED: "logged" } as const;

/** The monitor with a store to write to, its event hook reachable, and the end of a feature that a test awaits. Recording is
 *  started from the event hook, which returns before the store has the record; the feature ends with every record
 *  written, so a reader of the store waits until the feature ends. */
function monitorOver(
	store: QuadStore,
	warnings: (typeof WARNINGS)[keyof typeof WARNINGS],
): { started: () => void; onEvent: (e: THaibunEvent) => void; ended: () => Promise<void> } {
	const stepper = new MonitorStepper() as unknown as {
		getWorld: () => unknown;
		cycles: { startFeature: () => void; onEvent: (e: THaibunEvent) => void; endFeature: (ended: { shouldClose: boolean }) => Promise<void>; featureEnded: () => Promise<void> };
	};
	stepper.getWorld = () => ({
		tag: TAG,
		shared: { getStore: () => store },
		eventLogger: { warn: (message: string) => (warnings === WARNINGS.LOGGED ? stepper.cycles.onEvent(said({ message })) : undefined), emit: () => undefined },
		domains: { [asDomainKey(logMessageDomainDefinition.selectors)]: logMessageDomainDefinition, [asDomainKey(runArtifactDomainDefinition.selectors)]: runArtifactDomainDefinition },
		runtime: { [WEBSERVER]: { addRouteIfAbsent: () => undefined } },
	});
	return {
		started: () => stepper.cycles.startFeature(),
		onEvent: (e) => stepper.cycles.onEvent(e),
		ended: () => stepper.cycles.endFeature({ shouldClose: true }).then(() => stepper.cycles.featureEnded()),
	};
}

describe("what a run logged, as a record", () => {
	let store: QuadStore;
	beforeEach(() => {
		store = storeDeclaring({ [LOG_MESSAGE_LABEL]: {}, [RUN_ARTIFACT_LABEL]: {} }, TEST_LEVELS);
	});

	it("records the statement, its level, when it was logged and the step it was logged during", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent(said());
		await monitor.ended();
		const [record] = await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS);
		expect(record?.[LOG_MESSAGE_FIELD.message]).toBe("what it said");
		expect(record?.[LOG_MESSAGE_FIELD.level]).toBe("warn");
		expect(record?.[LOG_MESSAGE_FIELD.generatedAtTime]).toBe(new Date(1700).toISOString());
		expect(record?.isPartOf, "the step it was logged during").toBe(formatRecordName({ actuality: actualityFeatureOf(TAG), path: [0, 1, 2] }));
	});

	it("keeps two statements of one step apart, including two logged in the same millisecond, which a clock doesn't separate", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent(said({ message: "first", timestamp: 1700 }));
		monitor.onEvent(said({ message: "second", timestamp: 1700 }));
		await monitor.ended();
		const records = await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS);
		expect(records.map((r) => r[LOG_MESSAGE_FIELD.message]).sort()).toEqual(["first", "second"]);
	});

	it("doesn't record an event that is not something actuality logged", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent({ id: "0.1", timestamp: 1700, kind: "lifecycle", level: "info", stage: "end" } as unknown as THaibunEvent);
		await monitor.ended();
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS)).toEqual([]);
	});

	it("is part of the step it was logged during, named as any record of actuality is named", async () => {
		const store = storeDeclaring({ [LOG_MESSAGE_LABEL]: {}, [RUN_ARTIFACT_LABEL]: {} }, TEST_LEVELS);
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent(said({ id: "0.-1.525", message: "what went wrong" }));
		await monitor.ended();
		const [record] = await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS);
		expect(record?.isPartOf).toBe(formatRecordName({ actuality: actualityFeatureOf(TAG), path: [0, -1, 525] }));
		expect(record?.id, "its own name is that step's, and which of what it logged this is").toBe(
			formatRecordName({ actuality: actualityFeatureOf(TAG), path: [0, -1, 525], ordinal: 0 }),
		);
	});

	it("ends the feature with every record written, since the store closes as the feature ends", async () => {
		// A write that has not reached the store when the feature ends is a statement actuality made and does not hold.
		// This store holds its write open until the case lets it finish, so the feature can only end after it.
		let finish: () => void = () => undefined;
		const held = new Promise<void>((release) => {
			finish = release;
		});
		const writes = store.create.bind(store);
		store.create = async (node) => {
			await held;
			return await writes(node);
		};
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent(said({ message: "said just before the feature ends" }));
		let ended = false;
		const ending = monitor.ended().then(() => {
			ended = true;
		});
		await new Promise((ran) => setImmediate(ran));
		expect(ended, "the feature has not ended while a record write is under way").toBe(false);
		finish();
		await ending;
		expect((await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS)).length, "the record the feature waited for").toBe(1);
	});

	it("reports a record write that fails once on the console, doesn't record the report, and fails the end of the feature", async () => {
		const REFUSED = "the store refuses the write";
		let writes = 0;
		store.create = () => {
			writes += 1;
			return Promise.reject(new Error(REFUSED));
		};
		const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const monitor = monitorOver(store, WARNINGS.LOGGED);
		monitor.onEvent(said());
		await expect(monitor.ended(), "the end of the feature fails with the write's error").rejects.toThrow(REFUSED);
		expect(writes, "one write, and the failure doesn't start another").toBe(1);
		expect(reported, "reported once").toHaveBeenCalledTimes(1);
		reported.mockRestore();
	});

	it("doesn't record what a refused write logs, stops writing once the store closes while logs keep arriving, and reports that once", async () => {
		const write = store.create.bind(store);
		let closed = false;
		let writes = 0;
		let logged: (message: string) => void = () => undefined;
		// A store whose engine logs each statement it refuses, as an instrumented engine logs a failed query.
		store.create = (node) => {
			writes += 1;
			if (!closed) return write(node);
			logged(`refused write ${writes}`);
			return Promise.reject(new StoreClosingError("a write"));
		};
		const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		logged = (message) => monitor.onEvent(said({ message }));
		monitor.onEvent(said({ message: "before the close" }));
		closed = true;
		for (const n of [1, 2, 3]) monitor.onEvent(said({ message: `while closing ${n}` }));
		await monitor.ended();
		for (const n of [4, 5]) monitor.onEvent(said({ message: `after the close ${n}` }));
		await new Promise((ran) => setImmediate(ran));
		expect(writes, "one write for each log before the refusals arrive, and a refused write's own log isn't written").toBe(4);
		expect(reported, "reported once").toHaveBeenCalledTimes(1);
		expect(reported).toHaveBeenCalledWith(leftAtCloseSaid(3));
		expect((await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS)).map((r) => r[LOG_MESSAGE_FIELD.message])).toEqual([
			"before the close",
		]);
		reported.mockRestore();
	});

	it("records what a feature logs where the store of the feature before it closed while a record was being written", async () => {
		const write = store.create.bind(store);
		let closed = true;
		store.create = (node) => (closed ? Promise.reject(new StoreClosingError("a write")) : write(node));
		const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.started();
		monitor.onEvent(said({ message: "as the first feature's store closes" }));
		await monitor.ended();
		closed = false;
		monitor.started();
		monitor.onEvent(said({ message: "in the second feature" }));
		await monitor.ended();
		expect((await readUpTo(store, { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS)).map((r) => r[LOG_MESSAGE_FIELD.message])).toEqual([
			"in the second feature",
		]);
		expect(reported.mock.calls, "the count of the first feature alone").toEqual([[leftAtCloseSaid(1)]]);
		reported.mockRestore();
	});

	it("declares that writing it isn't announced, since actuality logging it was the announcement", () => {
		expect(logMessageDomainDefinition.topology).toMatchObject({ announceWrites: false });
	});
});

describe("what a run produced, as a record", () => {
	// An artifact is a file; the record of it states where it is and what it is, and points at the step that produced it.
	let store: QuadStore;
	beforeEach(() => {
		store = storeDeclaring({ [LOG_MESSAGE_LABEL]: {}, [RUN_ARTIFACT_LABEL]: {} }, TEST_LEVELS);
	});

	it("records where it is, what it is and the step that produced it", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent({
			id: "0.1.2",
			timestamp: 1700,
			kind: "artifact",
			level: "info",
			artifactType: "image",
			path: "1-1/featn-1/image/shot.png",
			mimetype: "image/png",
		} as unknown as THaibunEvent);
		await monitor.ended();
		const [record] = await readUpTo(store, { accessLevel: AccessQuery.all, label: RUN_ARTIFACT_LABEL }, MAX_PAGE_ROWS);
		expect(record).toMatchObject({
			[RUN_ARTIFACT_FIELD.artifactType]: "image",
			[RUN_ARTIFACT_FIELD.path]: "1-1/featn-1/image/shot.png",
			[RUN_ARTIFACT_FIELD.mediaType]: "image/png",
			isPartOf: formatRecordName({ actuality: actualityFeatureOf(TAG), path: [0, 1, 2] }),
		});
	});

	it("states the path and the media type of each kind of artifact that names a file, as its type requires", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		const path = "1-1/featn-1/a-file";
		const kinds = ArtifactEvent.options.flatMap(({ shape }) => ("path" in shape ? [shape.artifactType.value] : []));
		// A file's event states its media type, and each other kind has one of its own.
		for (const artifactType of kinds)
			monitor.onEvent(
				ArtifactEvent.parse({ id: `0.1.${artifactType}`, timestamp: 1700, kind: "artifact", artifactType, path, mimetype: artifactType === "file" ? MEDIA_TYPE.json : undefined }),
			);
		await monitor.ended();
		const records = (await readUpTo(store, { accessLevel: AccessQuery.all, label: RUN_ARTIFACT_LABEL }, MAX_PAGE_ROWS)).map((record) => RunArtifactSchema.parse(record));
		expect(records.map(({ artifactType }) => artifactType).sort()).toEqual([...kinds].sort());
	});

	it("keeps two produced in one millisecond apart", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		const shot = (path: string) => ({ id: "0.1", timestamp: 1700, kind: "artifact", level: "info", artifactType: "image", path }) as unknown as THaibunEvent;
		monitor.onEvent(shot("1-1/featn-1/image/one.png"));
		monitor.onEvent(shot("1-1/featn-1/image/two.png"));
		await monitor.ended();
		expect((await readUpTo(store, { accessLevel: AccessQuery.all, label: RUN_ARTIFACT_LABEL }, MAX_PAGE_ROWS)).length).toBe(2);
	});

	it("doesn't record an artifact that doesn't name a file: a quad a store announces, or a trace of actuality's own machinery", async () => {
		const monitor = monitorOver(store, WARNINGS.IGNORED);
		monitor.onEvent({ id: "0.1", timestamp: 1700, kind: "artifact", level: "debug", artifactType: "json", json: {} } as unknown as THaibunEvent);
		monitor.onEvent({ id: "http-trace-1", timestamp: 1700, kind: "artifact", level: "debug", artifactType: "http-trace", trace: {} } as unknown as THaibunEvent);
		await monitor.ended();
		expect(
			await readUpTo(store, { accessLevel: AccessQuery.all, label: RUN_ARTIFACT_LABEL }, MAX_PAGE_ROWS),
			"an artifact is a file, and a record of it points at that file",
		).toEqual([]);
	});
});

/** A monitor whose world keeps what it logs, each as its level and message. */
function loggingMonitor(): { steps: MonitorStepper["steps"]; logged: string[] } {
	const stepper = new MonitorStepper();
	const logged: string[] = [];
	const at = (level: string, message: string) => logged.push(`${level} ${message}`);
	(stepper as unknown as { getWorld: () => unknown }).getWorld = () => ({ eventLogger: { at, debug: (message: string) => at("debug", message), hasSubscribers: () => false } });
	return { steps: stepper.steps, logged };
}

describe("what the bridge carries", () => {
	it("receives a blip batch as a page's report, which isn't a read and leaves no record, so actuality doesn't record what it never retains", () => {
		const { steps } = new MonitorStepper();
		expect(isRead(steps.recordClientBlips), "a batch reaches actuality's telemetry").toBe(false);
		expect(leavesRecord(steps.recordClientBlips), "a recorded batch is a step whose events reach the page and repaint a scene that then records what it drew").toBe(false);
	});

	it("reports what one page's buffer dropped, whatever the pages before it sent", async () => {
		const { steps, logged } = loggingMonitor();
		const blip = { name: "haibun.shu.view.scroll", at: 0 };
		await steps.recordClientBlips.action({ batch: { blips: [blip, blip, blip], dropped: 0 } });
		await steps.recordClientBlips.action({ batch: { blips: [blip], dropped: 1 } });
		expect(logged).toEqual([`debug ${droppedSaid(1)}`]);
	});
});

describe("what the page logs", () => {
	it("is logged at the level the page states, its source before its message", () => {
		const { steps, logged } = loggingMonitor();
		for (const level of HAIBUN_LOG_LEVELS) steps.logClient.action({ event: { level, message: "the page said", source: "page" } });
		expect(logged).toEqual(HAIBUN_LOG_LEVELS.map((level) => `${level} [page] the page said`));
	});
});

describe("what a page logs, as a call a transport carries", () => {
	// The page's diagnostic reaches actuality's event log, and a call of the monitor's step for it is a read: dispatch doesn't
	// record a programmatic call of a step declared read, so the diagnostic never becomes a record of the steps of actuality.
	it("reaches the event log without a SeqPath record of the call or a Body holding the event", async () => {
		const world = getDefaultWorld();
		registerDomains(world, [
			[
				declareDomain({
					selectors: ["shu-log-event"],
					schema: z.object({ level: z.enum(HAIBUN_LOG_LEVELS), message: z.string(), source: z.string().optional(), attributes: z.record(z.string(), z.unknown()).optional() }),
					description: "Client-side log event forwarded from the SPA",
				}),
			],
		]);
		const monitor = new MonitorStepper();
		monitor.world = world;
		const registry = new StepRegistry([], world);
		registry.inject([createStepTool(monitor, "logClient", monitor.steps.logClient, world)]);
		const tool = registry.get(stepMethodName("MonitorStepper", "logClient"));
		if (!tool) throw new Error("Expected the client-log step to be registered");
		const store = world.shared.getStore();
		const logged: TLogEvent[] = [];
		world.eventLogger.subscribe((event) => {
			if (event.kind === "log") logged.push(event);
		});
		const path = [0, -1, 5, 1];
		const result = await runAuthorizedWith(RUN_AUTHORITY, () =>
			dispatchStep({ registry, world, steppers: [monitor] }, buildFeatureStepForTransport(tool, { event: { level: "info", message: "the page said", source: "the page" } }, path)),
		);
		expect(result.ok, result.errorMessage).toBe(true);
		expect(logged, "the event reaches the event log").toEqual([expect.objectContaining({ level: "info", message: logLineOf("the page", "the page said") })]);
		expect(
			await store.query({ subject: formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), namedGraph: SEQ_PATH_LABEL }),
			"the call doesn't leave a SeqPath record",
		).toEqual([]);
		expect(
			(await store.all()).some((quad) => String(quad.object).includes("the page said")),
			"and a Body doesn't hold the event",
		).toBe(false);
	});
});
