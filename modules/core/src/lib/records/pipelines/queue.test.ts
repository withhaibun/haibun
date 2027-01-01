/**
 * A queue's tick attempts each due record once an attempt holds it, writes each outcome on its record, and leaves a record another
 * process holds to that process.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, PersistedVertexSchema, AccessQuery } from "../../domains/resources.js";
import { storeOfDomains } from "../../test/declared-types.js";
import { QUEUE_ORDER, QUEUED_PROPERTIES, QUEUED_REFUSAL_CHECK, QUEUED_SORT_COLUMNS, QueuedFields, type TAttemptOutcome, type TQueue } from "../domains/queue.js";
import { ENGINE_WRITE_ISSUE, runEngineWrite } from "../domains/engine-writes.js";
import { NODE_KEY, type TUnitWrite } from "../domains/unit.js";
import { LONGEST_STATED_WAIT_MS, attemptDue, type TQueueAt } from "./queue.js";
import { refusedWritesRefusal, unitWriteRefusal } from "./write-many.js";
import { declareDomain } from "../../domains/declared-at.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { carriedRefusal, CausedRefusal, refusalSaid } from "../../transport/domains/rpc-wire.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { ACTION_STATUS } from "../../domains/action-status.js";

const JOB = "Job";
/** A job, which may be a part of another job: its whole. */
const JobSchema = PersistedVertexSchema.extend({ ...QueuedFields, host: z.string(), partOf: z.string().optional() }).refine(...QUEUED_REFUSAL_CHECK);
type TJob = z.infer<typeof JobSchema>;
const JOB_DOMAIN = declareDomain({
	selectors: ["job"],
	schema: JobSchema,
	description: "A job a test's queue attempts.",
	topology: {
		persistedAs: JOB,
		identity: MADE_HERE,
		id: "id",
		accessLevel: Access.confidential,
		properties: { ...QUEUED_PROPERTIES, host: "name" },
		edges: { partOf: { rel: LinkRelations.PART_OF.rel, range: [JOB], functional: true } },
		sortColumns: QUEUED_SORT_COLUMNS,
	},
});
const QUEUE: TQueue<TJob> = {
	label: JOB,
	parse: (vertex) => JobSchema.parse(vertex),
	batch: 2,
	together: { most: 4, perKey: { of: ({ host }) => host, most: 1 } },
	holdMs: 60_000,
	attempts: 3,
	retry: { firstMs: 1_000, mostMs: 4_000 },
	parts: { partOf: "partOf" },
};
const START = new Date("2026-11-24T00:00:00.000Z");
/** The time a tick reads, with a signal that doesn't end it and rounds started until a day past `now`. */
const at = (now: Date, signal: AbortSignal = new AbortController().signal): TQueueAt => ({ now: () => now, signal, startsRoundsUntil: new Date(now.getTime() + 86_400_000) });
/** A tick that didn't attempt a record. */
const IDLE = { attempted: 0, completed: 0, failed: 0, again: 0, continued: 0, awaiting: 0, superseded: 0 };
const later = (ms: number) => new Date(START.getTime() + ms);

/** A store that holds a potential job for each id, each due at the start. */
async function storeOfJobs(...ids: string[]) {
	const store = storeOfDomains([JOB_DOMAIN]);
	for (const id of ids) await store.merge(potentialJob(id));
	return store;
}
/** The node of a potential job due at the start, a part of `whole` where it names one. */
const potentialJob = (id: string, whole?: string) => ({
	[NODE_KEY.type]: JOB,
	id,
	accessLevel: Access.confidential,
	host: `host-${id}`,
	actionStatus: ACTION_STATUS.potential,
	attempts: 0,
	[QUEUE_ORDER]: START.toISOString(),
	...(whole === undefined ? {} : { partOf: whole }),
});
const jobOf = async (store: Awaited<ReturnType<typeof storeOfJobs>>, id: string) => JobSchema.parse(await store.readRecord({ label: JOB, schema: JobSchema }, id, AccessQuery.all));
const answering = (outcome: TAttemptOutcome) => () => Promise.resolve(outcome);

describe("a tick of a queue", () => {
	it("writes the records of a type its engine alone writes, while an attempt's own write of one is refused", async () => {
		const store = storeOfDomains([{ ...JOB_DOMAIN, topology: { ...JOB_DOMAIN.topology, writtenByEngine: true } }]);
		await runEngineWrite(() => store.merge(potentialJob("a")));
		await expect(store.merge(potentialJob("b")), "a write outside the queue").rejects.toMatchObject({ refused: { issue: ENGINE_WRITE_ISSUE } });
		const refused = vi.fn();
		const attempt = async (): Promise<TAttemptOutcome> => {
			await store.merge(potentialJob("b")).catch((err: unknown) => refused(carriedRefusal(err).refused));
			return { completed: true };
		};
		expect(await attemptDue(store, QUEUE, attempt, at(START))).toMatchObject({ attempted: 1, completed: 1 });
		expect(refused.mock.calls, "the attempt's own write").toEqual([[expect.objectContaining({ issue: ENGINE_WRITE_ISSUE })]]);
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.completed });
	});

	it("attempts each due record, reading again past one batch, and completes each attempt that completes", async () => {
		const store = await storeOfJobs("a", "b", "c");
		const tick = await attemptDue(store, QUEUE, answering({ completed: true }), at(START));
		expect(tick).toEqual({ ...IDLE, attempted: 3, completed: 3 });
		for (const id of ["a", "b", "c"]) expect(await jobOf(store, id)).toMatchObject({ actionStatus: ACTION_STATUS.completed, attempts: 1, endedAtTime: START.toISOString() });
	});

	it("states when an ended record's last attempt began as its scheduled time, never later than when it ended, where it ends within its hold", async () => {
		const store = await storeOfJobs("a", "b");
		const ticked = later(5_000);
		await attemptDue(store, QUEUE, async (job) => (job.id === "a" ? { completed: true } : { completed: false, again: false, error: "no" }), at(ticked));
		for (const [id, actionStatus] of [
			["a", ACTION_STATUS.completed],
			["b", ACTION_STATUS.failed],
		] as const) {
			const job = await jobOf(store, id);
			expect(job).toMatchObject({ actionStatus, [QUEUE_ORDER]: ticked.toISOString(), endedAtTime: ticked.toISOString() });
			expect(Date.parse(job[QUEUE_ORDER])).toBeLessThanOrEqual(Date.parse(job.endedAtTime ?? ""));
		}
	});

	it("writes the completed attempt's fields with its status in one versioned update", async () => {
		const store = await storeOfJobs("a");
		const tick = await attemptDue(store, QUEUE, answering({ completed: true, fields: { host: "worker-1" } }), at(START));
		expect(tick).toEqual({ ...IDLE, attempted: 1, completed: 1 });
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.completed, host: "worker-1" });
	});

	it("schedules an attempt that may complete later after the queue's wait, or the later time it returns, and fails it once its attempts end", async () => {
		const store = await storeOfJobs("a");
		const again = answering({ completed: false, error: "the host returned 503", again: true });
		await attemptDue(store, QUEUE, again, at(START));
		expect(await jobOf(store, "a")).toMatchObject({
			actionStatus: ACTION_STATUS.potential,
			attempts: 1,
			error: "the host returned 503",
			[QUEUE_ORDER]: later(1_000).toISOString(),
		});
		expect(await attemptDue(store, QUEUE, again, at(START)), "a record isn't attempted before its time").toEqual(IDLE);
		await attemptDue(store, QUEUE, answering({ completed: false, error: "the host returned 429", again: true, notBefore: later(30_000) }), at(later(1_000)));
		expect((await jobOf(store, "a"))[QUEUE_ORDER], "the later of the wait and the time the attempt returns").toBe(later(30_000).toISOString());
		await attemptDue(store, QUEUE, again, at(later(30_000)));
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.failed, attempts: 3, error: "the host returned 503" });
	});

	it("waits a day at most where an attempt returns a later time than that", async () => {
		const store = await storeOfJobs("a");
		await attemptDue(store, QUEUE, answering({ completed: false, error: "the host returned 429", again: true, notBefore: later(LONGEST_STATED_WAIT_MS * 400) }), at(START));
		expect((await jobOf(store, "a"))[QUEUE_ORDER]).toBe(later(LONGEST_STATED_WAIT_MS).toISOString());
	});

	it("fails a record at once where its attempt returns that a later one doesn't complete, or throws, and attempts the others", async () => {
		const store = await storeOfJobs("a", "b", "c");
		const attempt = ({ id }: TJob): Promise<TAttemptOutcome> => {
			if (id === "a") return Promise.resolve({ completed: false, error: "the inbox returned 403", again: false });
			if (id === "b") return Promise.reject(new Error("the job names a group the store doesn't hold"));
			return Promise.resolve({ completed: true });
		};
		expect(await attemptDue(store, QUEUE, attempt, at(START))).toEqual({ ...IDLE, attempted: 3, completed: 1, failed: 2 });
		expect(await jobOf(store, "b")).toMatchObject({ actionStatus: ACTION_STATUS.failed, error: "the job names a group the store doesn't hold" });
	});

	it("writes a refusal an attempt returns or throws as its cause and its remedy, with their text as the error, and removes them where a later attempt fails without one", async () => {
		const store = await storeOfJobs("a", "b");
		const refused: TRefusalCause = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.dependents, stated: "101", held: "100" };
		const remedy = individualRemedy({ persistedAs: JOB, id: "a" });
		const refusing = ({ id }: TJob): Promise<TAttemptOutcome> =>
			id === "a" ? Promise.resolve({ completed: false, refused, remedy, again: true }) : Promise.reject(new CausedRefusal(refused, remedy, "the detail its thrower states"));
		expect(await attemptDue(store, QUEUE, refusing, at(START))).toEqual({ ...IDLE, attempted: 2, again: 1, failed: 1 });
		const stated = { refused, remedy, error: refusalSaid(refused, remedy) };
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.potential, ...stated });
		expect(await jobOf(store, "b")).toMatchObject({ actionStatus: ACTION_STATUS.failed, ...stated });
		await attemptDue(store, QUEUE, answering({ completed: false, error: "the host returned 503", again: false }), at(later(1_000)));
		const failed = await jobOf(store, "a");
		expect(failed).toMatchObject({ actionStatus: ACTION_STATUS.failed, error: "the host returned 503" });
		expect([failed.refused, failed.remedy]).toEqual([undefined, undefined]);
	});

	it("refuses a queued record that states the cause of a refusal without its remedy, or the remedy without the cause", () => {
		const queued = potentialJob("a");
		const refused: TRefusalCause = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.depth, stated: "9", held: "8" };
		const remedy = individualRemedy({ persistedAs: JOB, id: "a" });
		expect(JobSchema.safeParse({ ...queued, refused, remedy }).success).toBe(true);
		expect(JobSchema.safeParse(queued).success).toBe(true);
		expect(JobSchema.safeParse({ ...queued, refused }).success).toBe(false);
		expect(JobSchema.safeParse({ ...queued, remedy }).success).toBe(false);
	});

	it("attempts again at once a record whose attempt continues, without counting the attempt, so it isn't failed past its attempts", async () => {
		const store = await storeOfJobs("a");
		let runs = 0;
		const attempt = (): Promise<TAttemptOutcome> =>
			Promise.resolve(++runs <= QUEUE.attempts + 2 ? { completed: false, continues: true, fields: { host: `run-${runs}` } } : { completed: true });
		expect(await attemptDue(store, QUEUE, attempt, at(START))).toMatchObject({ continued: QUEUE.attempts + 2, completed: 1 });
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.completed, attempts: 1, host: `run-${QUEUE.attempts + 2}` });
	});

	it("completes a whole whose parts each ended, and makes a waiting whole due once its last part ends, completing it in the same tick", async () => {
		const store = await storeOfJobs("whole");
		const attempt = async ({ id }: TJob): Promise<TAttemptOutcome> => {
			if (id !== "whole") return { completed: id !== "whole#2", error: "the part's host refused it", again: false } as TAttemptOutcome;
			const held = await store.readRecords({ accessLevel: AccessQuery.all, label: JOB, named: ["whole#1"], bound: pageBound(1), skipCount: true });
			if (held.vertices.length === 0)
				await store.writeMany([potentialJob("whole#1", "whole"), potentialJob("whole#2", "whole")].map((node) => ({ verb: "create", node }) as const));
			return { completed: false, awaitsParts: true };
		};
		const tick = await attemptDue(store, QUEUE, attempt, at(START));
		expect(tick).toMatchObject({ awaiting: 1, completed: 2, failed: 1 });
		expect(await jobOf(store, "whole"), "the whole, whose parts each ended, one of them failed").toMatchObject({ actionStatus: ACTION_STATUS.completed, attempts: 1 });
		expect(await jobOf(store, "whole#2")).toMatchObject({ actionStatus: ACTION_STATUS.failed });
	});

	it("completes a whole at once whose attempt awaits its parts where it doesn't hold a part, and else waits one hold", async () => {
		const empty = await storeOfJobs("whole");
		expect(await attemptDue(empty, QUEUE, answering({ completed: false, awaitsParts: true }), at(START))).toMatchObject({ completed: 1, awaiting: 0 });
		const pending = await storeOfJobs("whole");
		await pending.merge({ ...potentialJob("whole#1", "whole"), [QUEUE_ORDER]: later(5_000).toISOString() });
		expect(await attemptDue(pending, QUEUE, answering({ completed: false, awaitsParts: true }), at(START))).toMatchObject({ awaiting: 1 });
		expect(await jobOf(pending, "whole")).toMatchObject({ actionStatus: ACTION_STATUS.potential, attempts: 0, [QUEUE_ORDER]: later(QUEUE.holdMs).toISOString() });
	});

	it("keeps a refusal and the time an inbox states where the tick's signal ended its attempt, and the fields of an outcome that continues", async () => {
		const refused = await storeOfJobs("a");
		const ending = new AbortController();
		const refusing = (): Promise<TAttemptOutcome> => {
			ending.abort();
			return Promise.resolve({ completed: false, error: "the inbox returned 410", again: false });
		};
		expect(await attemptDue(refused, QUEUE, refusing, at(START, ending.signal))).toMatchObject({ failed: 1, continued: 0 });
		const stated = await storeOfJobs("a");
		const statedEnd = new AbortController();
		const later429 = (): Promise<TAttemptOutcome> => {
			statedEnd.abort();
			return Promise.resolve({ completed: false, error: "the inbox returned 429", again: true, notBefore: later(30_000) });
		};
		await attemptDue(stated, QUEUE, later429, at(START, statedEnd.signal));
		expect((await jobOf(stated, "a"))[QUEUE_ORDER], "the time the inbox states").toBe(later(30_000).toISOString());
		const cursor = await storeOfJobs("a");
		const cursorEnd = new AbortController();
		const continuing = (): Promise<TAttemptOutcome> => {
			cursorEnd.abort();
			return Promise.resolve({ completed: false, continues: true, fields: { host: "page 2" } });
		};
		await attemptDue(cursor, QUEUE, continuing, at(START, cursorEnd.signal));
		expect(await jobOf(cursor, "a")).toMatchObject({ actionStatus: ACTION_STATUS.potential, host: "page 2", attempts: 0 });
	});

	it("throws where the store refuses an outcome for another cause than a hold another tick took over", async () => {
		const held = await storeOfJobs("a");
		const REFUSED = "refused";
		const refusing = {
			readRecords: held.readRecords.bind(held),
			versionOf: held.versionOf.bind(held),
			writeMany: (units: readonly TUnitWrite[]) =>
				units.some(({ node }) => node.host === REFUSED) ? Promise.resolve(units.map(() => ({ refused: "the type's contract refuses the write" }))) : held.writeMany(units),
		};
		await expect(attemptDue(refusing, QUEUE, answering({ completed: false, continues: true, fields: { host: REFUSED } }), at(START))).rejects.toThrow(
			refusedWritesRefusal([unitWriteRefusal("Job a", "the type's contract refuses the write")]),
		);
	});

	it("doesn't count an attempt that the tick's signal ended before it completed, and doesn't start a round past its time", async () => {
		const store = await storeOfJobs("a");
		const controller = new AbortController();
		const attempt = (): Promise<TAttemptOutcome> => {
			controller.abort();
			return Promise.resolve({ completed: false, error: "the request was aborted", again: true });
		};
		expect(await attemptDue(store, QUEUE, attempt, at(START, controller.signal))).toMatchObject({ continued: 1, again: 0 });
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.potential, attempts: 0 });
		const past = { ...at(START), startsRoundsUntil: START };
		expect(await attemptDue(store, QUEUE, answering({ completed: true }), past)).toEqual(IDLE);
	});

	it("leaves the outcome of an attempt whose hold another tick took over, since the outcome is written from the version its hold wrote", async () => {
		const store = await storeOfJobs("a");
		const attempt = async (): Promise<TAttemptOutcome> => {
			await store.merge({ accessLevel: Access.confidential, [NODE_KEY.type]: JOB, id: "a", actionStatus: ACTION_STATUS.completed });
			return { completed: false, error: "the host returned 503", again: true };
		};
		expect(await attemptDue(store, QUEUE, attempt, at(START))).toMatchObject({ attempted: 1, superseded: 1, again: 0 });
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.completed });
	});

	it("leaves a record another tick holds, and attempts it again once that hold ends, failing it where its attempts ended", async () => {
		const store = await storeOfJobs("a");
		let release = (): void => undefined;
		const held = attemptDue(store, QUEUE, () => new Promise<TAttemptOutcome>((resolve) => (release = () => resolve({ completed: true }))), at(START));
		await new Promise((resolve) => setImmediate(resolve));
		await new Promise((resolve) => setImmediate(resolve));
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: ACTION_STATUS.active, attempts: 1, [QUEUE_ORDER]: later(60_000).toISOString() });
		expect(await attemptDue(store, QUEUE, answering({ completed: true }), at(later(1_000))), "a record another tick holds").toMatchObject({ attempted: 0 });
		release();
		await held;
		const stopped = await storeOfJobs("b");
		await stopped.merge({ accessLevel: Access.confidential, [NODE_KEY.type]: JOB, id: "b", actionStatus: ACTION_STATUS.active, attempts: 3, [QUEUE_ORDER]: START.toISOString() });
		expect(await attemptDue(stopped, QUEUE, answering({ completed: true }), at(START))).toMatchObject({ attempted: 1, failed: 1 });
		expect(await jobOf(stopped, "b")).toMatchObject({ actionStatus: ACTION_STATUS.failed, error: "its 3 attempts ended while an attempt held it" });
	});

	it("attempts a record once where two ticks read it together, since the second tick's hold states a version the first changed", async () => {
		const store = await storeOfJobs("a");
		let attempts = 0;
		const attempt = () => {
			attempts++;
			return Promise.resolve({ completed: true } as const);
		};
		const ticks = await Promise.all([attemptDue(store, QUEUE, attempt, at(START)), attemptDue(store, QUEUE, attempt, at(START))]);
		expect(attempts).toBe(1);
		expect(ticks.map(({ attempted }) => attempted).sort()).toEqual([0, 1]);
	});

	it("reads zero records once its signal ends it", async () => {
		const store = await storeOfJobs("a");
		const controller = new AbortController();
		controller.abort();
		expect(await attemptDue(store, QUEUE, answering({ completed: true }), at(START, controller.signal))).toMatchObject({ attempted: 0 });
	});
});
