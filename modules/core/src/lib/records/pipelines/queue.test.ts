/**
 * A queue's tick attempts each due record once an attempt holds it, writes each outcome on its record, and leaves a record another
 * process holds to that process.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Access, PersistedVertexSchema, type TDomainDefinition } from "../../domains/resources.js";
import { storeOfDomains } from "../../test/declared-types.js";
import { QUEUE_ORDER, QUEUED_PROPERTIES, QUEUED_SORT_COLUMNS, QUEUED_STATUS, QueuedFields, type TAttemptOutcome, type TQueue } from "../domains/queue.js";
import { NODE_KEY } from "../domains/unit.js";
import { attemptDue, type TQueueAt } from "./queue.js";

const JOB = "Job";
const JobSchema = PersistedVertexSchema.extend({ ...QueuedFields, host: z.string() });
type TJob = z.infer<typeof JobSchema>;
const JOB_DOMAIN: TDomainDefinition = {
	selectors: ["job"],
	schema: JobSchema,
	description: "A job a test's queue attempts.",
	topology: { persistedAs: JOB, id: "id", accessLevel: Access.private, properties: { ...QUEUED_PROPERTIES, host: "name" }, sortColumns: QUEUED_SORT_COLUMNS },
};
const QUEUE: TQueue<TJob> = {
	label: JOB,
	parse: (vertex) => JobSchema.parse(vertex),
	batch: 2,
	together: { most: 4, perKey: { of: ({ host }) => host, most: 1 } },
	holdMs: 60_000,
	attempts: 3,
	retry: { firstMs: 1_000, mostMs: 4_000 },
};
const START = new Date("2026-11-24T00:00:00.000Z");
const at = (now: Date, signal = new AbortController().signal): TQueueAt => ({ now: () => now, signal });
const later = (ms: number) => new Date(START.getTime() + ms);

/** A store that holds a potential job for each id, each due at the start. */
async function storeOfJobs(...ids: string[]) {
	const store = storeOfDomains([JOB_DOMAIN]);
	for (const id of ids) await store.merge({ [NODE_KEY.type]: JOB, id, host: `host-${id}`, actionStatus: QUEUED_STATUS.potential, attempts: 0, [QUEUE_ORDER]: START.toISOString() });
	return store;
}
const jobOf = async (store: Awaited<ReturnType<typeof storeOfJobs>>, id: string) => JobSchema.parse(await store.readRecord({ label: JOB, schema: JobSchema }, id));
const answering = (outcome: TAttemptOutcome) => () => Promise.resolve(outcome);

describe("a tick of a queue", () => {
	it("attempts each due record, reading again past one batch, and completes each attempt that completes", async () => {
		const store = await storeOfJobs("a", "b", "c");
		const tick = await attemptDue(store, QUEUE, answering({ completed: true }), at(START));
		expect(tick).toEqual({ attempted: 3, completed: 3, failed: 0, again: 0 });
		for (const id of ["a", "b", "c"]) expect(await jobOf(store, id)).toMatchObject({ actionStatus: QUEUED_STATUS.completed, attempts: 1, endedAtTime: START.toISOString() });
	});

	it("schedules an attempt that may complete later after the queue's wait, or the later time it returns, and fails it once its attempts end", async () => {
		const store = await storeOfJobs("a");
		const again = answering({ completed: false, error: "the host returned 503", again: true });
		await attemptDue(store, QUEUE, again, at(START));
		expect(await jobOf(store, "a")).toMatchObject({
			actionStatus: QUEUED_STATUS.potential,
			attempts: 1,
			error: "the host returned 503",
			[QUEUE_ORDER]: later(1_000).toISOString(),
		});
		expect(await attemptDue(store, QUEUE, again, at(START)), "a record isn't attempted before its time").toEqual({ attempted: 0, completed: 0, failed: 0, again: 0 });
		await attemptDue(store, QUEUE, answering({ completed: false, error: "the host returned 429", again: true, notBefore: later(30_000) }), at(later(1_000)));
		expect((await jobOf(store, "a"))[QUEUE_ORDER], "the later of the wait and the time the attempt returns").toBe(later(30_000).toISOString());
		await attemptDue(store, QUEUE, again, at(later(30_000)));
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: QUEUED_STATUS.failed, attempts: 3, error: "the host returned 503" });
	});

	it("fails a record at once where its attempt returns that a later one doesn't complete, or throws, and attempts the others", async () => {
		const store = await storeOfJobs("a", "b", "c");
		const attempt = ({ id }: TJob): Promise<TAttemptOutcome> => {
			if (id === "a") return Promise.resolve({ completed: false, error: "the inbox returned 403", again: false });
			if (id === "b") return Promise.reject(new Error("the job names a group the store doesn't hold"));
			return Promise.resolve({ completed: true });
		};
		expect(await attemptDue(store, QUEUE, attempt, at(START))).toEqual({ attempted: 3, completed: 1, failed: 2, again: 0 });
		expect(await jobOf(store, "b")).toMatchObject({ actionStatus: QUEUED_STATUS.failed, error: "the job names a group the store doesn't hold" });
	});

	it("writes the units an attempt returns with its record's outcome, and attempts in the same tick a record they write that is due", async () => {
		const store = await storeOfJobs("a");
		const spawned = {
			verb: "merge",
			node: { [NODE_KEY.type]: JOB, id: "a.1", host: "host-a", actionStatus: QUEUED_STATUS.potential, attempts: 0, [QUEUE_ORDER]: START.toISOString() },
		} as const;
		const attempt = ({ id }: TJob): Promise<TAttemptOutcome> => Promise.resolve(id === "a" ? { completed: true, with: [spawned] } : { completed: true });
		expect(await attemptDue(store, QUEUE, attempt, at(START))).toMatchObject({ attempted: 2, completed: 2 });
		expect(await jobOf(store, "a.1")).toMatchObject({ actionStatus: QUEUED_STATUS.completed, attempts: 1 });
	});

	it("leaves a record another tick holds, and attempts it again once that hold ends, failing it where its attempts ended", async () => {
		const store = await storeOfJobs("a");
		let release = (): void => undefined;
		const held = attemptDue(store, QUEUE, () => new Promise<TAttemptOutcome>((resolve) => (release = () => resolve({ completed: true }))), at(START));
		await new Promise((resolve) => setImmediate(resolve));
		await new Promise((resolve) => setImmediate(resolve));
		expect(await jobOf(store, "a")).toMatchObject({ actionStatus: QUEUED_STATUS.active, attempts: 1, [QUEUE_ORDER]: later(60_000).toISOString() });
		expect(await attemptDue(store, QUEUE, answering({ completed: true }), at(later(1_000))), "a record another tick holds").toMatchObject({ attempted: 0 });
		release();
		await held;
		const stopped = await storeOfJobs("b");
		await stopped.merge({ [NODE_KEY.type]: JOB, id: "b", actionStatus: QUEUED_STATUS.active, attempts: 3, [QUEUE_ORDER]: START.toISOString() });
		expect(await attemptDue(stopped, QUEUE, answering({ completed: true }), at(START))).toMatchObject({ attempted: 1, failed: 1 });
		expect(await jobOf(stopped, "b")).toMatchObject({ actionStatus: QUEUED_STATUS.failed, error: "its 3 attempts ended while an attempt held it" });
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
