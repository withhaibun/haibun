import { describe, expect, it, onTestFinished, vi } from "vitest";
import { tickerNeedsUndelegatedRefusal, UrakataRegistry, urakataNotRegisteredRefusal, urakataRunningRefusal, urakataStartInTurnRefusal, type TTickReporter } from "./urakata.js";
import { undeclaredTickerTypesRefusal } from "../steps/derivations/ticker-declarations.js";
import { RETAINED_TYPES, URAKATA_LABEL, type IUrakataTicker } from "../domains/urakata.js";
import { actualityFeatureOf, ENDED_BY_FIELD, formatRecordName, SEQ_PATH_EDGE, seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { activityInFlight } from "../actuality/domains/step-in-flight.js";
import { runWritingOf } from "../records/domains/engine-writes.js";
import { referencedIds } from "../records/domains/unit.js";
import { influencesOf } from "../records/derivations/stated-influences.js";
import { inTestStep } from "../test/declared-types.js";
import { getDefaultWorld as defaultWorld, callOfTest, aTurn, TURN_MODEL } from "../test/lib.js";
import { accessBound, actingFor, callerAt, confirmingOf, inCall, runAuthorizedWith, runConfirming, runInCall, runInTurn, runReadingAt } from "../domains/capability-context.js";
import { SessionAuthority } from "./session-authority.js";
import { AUTHORITY_KEY } from "../domains/session-authority.js";
import { actionsToReadAndWrite, EVERY_ACTION, NamedActionSchema, readAction, writeAction, writtenAt } from "../domains/actions.js";
import { Access, AccessQuery, LinkRelations, SEQ_PATH_LABEL } from "../domains/resources.js";
import { RECORDED_STATUS } from "../domains/protocol.js";
import { itemAt } from "../domains/item-at.js";
import { STORE_CLOSED, StoreClosingError } from "../domains/store-closing.js";
import { recordOf } from "../records/pipelines/record-reads.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { urakataTaskDomainDefinition } from "../domains/urakata.js";
import { actualityClock } from "../actuality/root.js";
import { nextSeqPath } from "../actuality/pipelines/step-dispatch.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { HOLDER_KIND } from "../domains/caveats.js";
/** A world that declares the types of the records a registration writes: the Urakata, which a test ticker writes too, and the step that records its work. */
const getDefaultWorld = () => {
	const world = defaultWorld();
	world.domains = { ...world.domains, ...mapDefinitionsToDomains([urakataTaskDomainDefinition, seqPathDomainDefinition], resolveOrigin) };
	return world;
};
/** The type of the records a test ticker writes. */
const TICKED = [URAKATA_LABEL];

/** The record of the task `id` the store of `world` holds. */
const readTask = async (world: ReturnType<typeof getDefaultWorld>, id: string) => recordOf(world.shared.getStore(), URAKATA_LABEL, id, AccessQuery.all);

/** A reporter that receives each failing start, recovery and stop of a failing task, or ignores them. */
const reporting = (
	failed: TTickReporter["failed"] = () => undefined,
	recovered: TTickReporter["recovered"] = () => undefined,
	stopped: TTickReporter["stopped"] = () => undefined,
): TTickReporter => ({ failed, recovered, stopped });
const STARTER = "did:example:starter";

function makeRegistry(failed?: TTickReporter["failed"], recovered?: TTickReporter["recovered"]) {
	return new UrakataRegistry(getDefaultWorld(), reporting(failed, recovered));
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Waits for the asserted state rather than for a length of time. A ticker on a loaded machine ticks later but still
 *  ticks, so a fixed wait would test the machine's speed. `vi.waitFor` retries until the assertion holds and reports
 *  the failing assertion at the timeout. */
const until = (holds: () => unknown): Promise<unknown> => vi.waitFor(holds, { timeout: 5000, interval: 1 });

describe("UrakataRegistry", () => {
	it("allocates a synthetic seqPath per registration and increments tickIndex per tick", async () => {
		const registry = makeRegistry();
		const seen: number[][] = [];
		const ticker: IUrakataTicker = {
			needs: [],
			id: "t1",
			targetCollection: TICKED,
			description: "test",
			intervalMs: 5,
			tick: ({ seqPath }) => {
				seen.push(seqPath);
			},
		};
		const u = registry.register(ticker);
		expect(u.stoppedAt).toBeUndefined();
		const rootLen = u.seqPath.length;
		await until(() => expect(seen.length > 1).toBe(true));
		await registry.stop(u.id);
		expect(seen.length).toBeGreaterThan(0);
		const tickRoot = itemAt(seen, 0).slice(0, rootLen);
		for (const sp of seen) {
			expect(sp.slice(0, rootLen)).toEqual(tickRoot);
			expect(sp).toHaveLength(rootLen + 1);
		}
		const tickSuffixes = seen.map((sp) => itemAt(sp, rootLen));
		expect(tickSuffixes).toEqual([...tickSuffixes].sort((a, b) => a - b));
	});

	it("releases the counts of the paths a tick allocated under its seqPath once the tick ends", async () => {
		const world = getDefaultWorld();
		const registry = new UrakataRegistry(world, reporting());
		const allocated: number[][] = [];
		const ticker: IUrakataTicker = {
			needs: [],
			id: "allocates",
			targetCollection: TICKED,
			description: "allocates a path under each tick and one under that",
			intervalMs: 5,
			tick: ({ seqPath }) => {
				const child = nextSeqPath(world, seqPath);
				allocated.push(nextSeqPath(world, child));
			},
		};
		registry.register(ticker);
		await until(() => expect(allocated.length).toBeGreaterThan(2));
		await registry.stop("allocates");
		expect([...world.runtime.seqPaths.keys()]).toEqual([]);
	});

	it("refuses a ticker a model's turn or a call confined to an audience or to types starts, whose ticks would run outside that bound", () => {
		const registry = makeRegistry();
		const ticker = (id: string): IUrakataTicker => ({
			id,
			targetCollection: TICKED,
			description: "test",
			intervalMs: 5,
			needs: [readAction(Access.confidential)],
			tick: () => undefined,
		});
		const starting = (call: Parameters<typeof callerAt>[0], id: string) => () => runInCall(callerAt(call), () => registry.register(ticker(id)));
		expect(starting({ held: [EVERY_ACTION], principal: undefined, turn: aTurn(Access.confidential) }, "in-a-turn")).toThrow(urakataStartInTurnRefusal("in-a-turn"));
		expect(starting({ held: [EVERY_ACTION], principal: undefined, audience: "https://a.example/actors/circle" }, "confined")).toThrow(urakataStartInTurnRefusal("confined"));
		expect(starting({ held: [EVERY_ACTION], principal: undefined, reads: TICKED }, "of-types")).toThrow(urakataStartInTurnRefusal("of-types"));
	});

	it("runs each tick with its ticker's needs, at the read ceiling those actions grant and as its starter", async () => {
		const registry = makeRegistry();
		const bounds: ReturnType<typeof accessBound>[] = [];
		const actors: (string | undefined)[] = [];
		const needs = actionsToReadAndWrite(Access.confidential, [Access.confidential, Access.unrestricted]);
		const ticker: IUrakataTicker = {
			id: "bound",
			targetCollection: TICKED,
			description: "test",
			intervalMs: 5,
			needs,
			tick: () => void (bounds.push(accessBound()), actors.push(inCall()?.principal)),
		};
		// Registers the ticker inside a step that holds every action. A feature line of actuality holds the same authority.
		const u = await runAuthorizedWith([EVERY_ACTION], () => runInCall({ ...callOfTest(), principal: STARTER, step: undefined }, () => Promise.resolve(registry.register(ticker))));
		await until(() => expect(bounds.length).toBeGreaterThan(0));
		await registry.stop(u.id);
		expect(bounds[0], "the tick holds its ticker's needs and doesn't hold every action the starting step held").toEqual({ ceiling: Access.confidential, held: needs });
		expect(actors[0]).toBe(STARTER);
		expect(writtenAt(Access.unrestricted, { type: "Published", levels: [Access.unrestricted] }, itemAt(bounds, 0)), "a tick writes an unrestricted record at unrestricted").toBe(
			Access.unrestricted,
		);
		expect(u).toMatchObject({ startedBy: STARTER, holds: needs });
	});

	it("holds each tick to the actions that a person confirms where the statement that starts its ticker states them", async () => {
		const registry = makeRegistry();
		const confirmed = NamedActionSchema.parse("Records:delete");
		const held: (readonly string[])[] = [];
		const ticker = { id: "ruled", description: "test", targetCollection: TICKED, intervalMs: 5, needs: [EVERY_ACTION], tick: () => void held.push(confirmingOf(inCall())) };
		runInCall(callOfTest(), () => runConfirming([confirmed], () => registry.register(ticker)));
		await until(() => expect(held.length).toBeGreaterThan(0));
		await registry.stop("ruled");
		expect(held[0]).toEqual([confirmed]);
	});

	it("runs a tick of a ticker that actuality starts as actuality itself, and a tick of one an unproven caller outside it starts as nobody's", async () => {
		const registry = makeRegistry();
		const acting = new Map<string, unknown>();
		const ticker = (id: string) => ({ id, description: id, targetCollection: TICKED, intervalMs: 10, needs: [EVERY_ACTION], tick: () => void acting.set(id, actingFor()) });
		runInCall(callOfTest(), () => registry.register(ticker("own")));
		runInCall(callerAt({ held: [EVERY_ACTION], principal: undefined }), () => registry.register(ticker("outside")));
		await until(() => expect([...acting.keys()].sort()).toEqual(["outside", "own"]));
		await registry.stopAll();
		expect(Object.fromEntries(acting)).toEqual({ own: { root: true }, outside: undefined });
	});

	it("records its work as an activity of its starter's, in which each tick runs, and ends the record as it stops", async () => {
		const world = getDefaultWorld();
		const registry = new UrakataRegistry(world, reporting());
		const feature = actualityFeatureOf(world.tag);
		const within: string[] = [];
		const ticker: IUrakataTicker = {
			needs: [],
			id: "recorded",
			targetCollection: TICKED,
			description: "count",
			intervalMs: 5,
			tick: () => void within.push(activityInFlight(feature)),
		};
		const u = runInCall(callerAt({ held: [EVERY_ACTION], principal: STARTER }), () => inTestStep("0.1", () => registry.register(ticker)));
		await until(() => expect(within.length > 0).toBe(true));
		const work = formatRecordName({ actuality: feature, path: u.seqPath });
		const recorded = () => recordOf(world.shared.getStore(), SEQ_PATH_LABEL, work, AccessQuery.all);
		expect(within[0], "what a record a tick writes names as its writer").toBe(work);
		expect(await recorded()).toMatchObject({ actionStatus: RECORDED_STATUS.running, stepText: "count" });
		await registry.stop(u.id);
		const ended = await recorded();
		expect(ended).toMatchObject({ actionStatus: RECORDED_STATUS.stopped, endedAtTime: expect.any(String) });
		expect(referencedIds(ended?.[SEQ_PATH_EDGE.performedBy])).toEqual([STARTER]);
		expect(referencedIds(ended?.[SEQ_PATH_EDGE.isPartOf]), "the step that started it").toEqual([formatRecordName({ actuality: feature, path: [0, 1] })]);
	});

	it("refuses a start by a caller that doesn't hold the ticker's needs, and names the actions to delegate", () => {
		const registry = makeRegistry();
		const ticker: IUrakataTicker = {
			id: "short",
			targetCollection: TICKED,
			description: "the watch of Trash",
			intervalMs: 5,
			needs: [readAction(Access.confidential), writeAction(Access.unrestricted)],
			tick: () => undefined,
		};
		expect(() => runAuthorizedWith([readAction(Access.confidential)], () => Promise.resolve(registry.register(ticker)))).toThrow(
			tickerNeedsUndelegatedRefusal("the watch of Trash", [`Write:${Access.unrestricted}`]),
		);
	});

	it("stops a ticker once the authority its starter proved is revoked, and records the reason in stopReason", async () => {
		const world = getDefaultWorld();
		const authority = new SessionAuthority(actualityClock());
		world.runtime.keys = { ...world.runtime.keys, [AUTHORITY_KEY]: authority };
		const registry = new UrakataRegistry(world, reporting());
		const ticker: IUrakataTicker = { id: "resting", targetCollection: TICKED, description: "test", intervalMs: 5, needs: [readAction(Access.confidential)], tick: () => undefined };
		const restsOn = {
			capabilities: ["urn:cap:starter"],
			controllers: [STARTER],
			delegators: [],
			delegation: { label: "Capability", id: "urn:cap:starter" },
			holder: HOLDER_KIND.agent,
		};
		const u = await runAuthorizedWith([readAction(Access.confidential)], () =>
			runInCall({ ...callOfTest(), principal: STARTER, restsOn: restsOn, step: undefined }, () => Promise.resolve(registry.register(ticker))),
		);
		authority.revoked("urn:cap:starter");
		await until(() => expect(registry.get(u.id).stoppedAt).toBeDefined());
		expect(registry.get(u.id).stopReason).toBe("urn:cap:starter was revoked");
	});

	it("schedules a ticker by setTimeout recursion so a slow tick never overlaps the next one", async () => {
		const registry = makeRegistry();
		let inFlight = 0;
		let maxInFlight = 0;
		let started = 0;
		const ticker: IUrakataTicker = {
			needs: [],
			id: "slow",
			targetCollection: TICKED,
			description: "slow",
			intervalMs: 1,
			tick: async () => {
				started++;
				inFlight++;
				maxInFlight = Math.max(maxInFlight, inFlight);
				await sleep(15);
				inFlight--;
			},
		};
		const u = registry.register(ticker);
		await until(() => expect(started > 1).toBe(true));
		await registry.stop(u.id);
		expect(maxInFlight).toBe(1);
	});

	it("wraps tick errors, increments errorCount, reports the failing once as it starts, and continues scheduling", async () => {
		const reported: Array<{ id: string; message: string }> = [];
		const registry = makeRegistry((id, _seq, err) => reported.push({ id, message: err.message }));
		let calls = 0;
		const ticker: IUrakataTicker = {
			needs: [],
			id: "bad",
			targetCollection: TICKED,
			description: "fails on every tick",
			intervalMs: 5,
			tick: () => {
				calls++;
				throw new Error("boom");
			},
		};
		const u = registry.register(ticker);
		await until(() => expect(calls > 1).toBe(true));
		await registry.stop(u.id);
		expect(calls).toBeGreaterThan(1);
		expect(registry.get(u.id).errorCount).toBe(calls);
		expect(reported).toEqual([{ id: "bad", message: "boom" }]);
	});

	it("stops a task whose tick a closing store refuses, stating why, and neither counts nor reports the refusal, since the task didn't fail", async () => {
		const failed = vi.fn();
		const world = getDefaultWorld();
		const due: (() => void)[] = [];
		world.clock = { ...world.clock, after: (_, run) => (due.push(run), () => undefined) };
		const [warned, registry] = [vi.spyOn(world.eventLogger, "warn"), new UrakataRegistry(world, reporting(failed))];
		const closing = () => Promise.reject(new Error("the read failed", { cause: new StoreClosingError("a read") }));
		const tick = vi.fn(closing);
		registry.register({ needs: [], id: "reads", targetCollection: TICKED, description: "reads the store on every tick", intervalMs: 1, tick });
		vi.spyOn(world.shared.getStore(), "merge").mockImplementation(closing);
		itemAt(due, 0)();
		await new Promise((ran) => setImmediate(ran));
		expect(tick).toHaveBeenCalledTimes(1);
		expect(due, "no tick is due after it").toHaveLength(1);
		expect(registry.get("reads").errorCount).toBe(0);
		expect(failed).not.toHaveBeenCalled();
		expect(warned).not.toHaveBeenCalled();
		expect(registry.get("reads")).toMatchObject({ actionStatus: RECORDED_STATUS.stopped, stopReason: STORE_CLOSED });
	});

	it("reports a task that succeeds after failing ticks once, with how many failed", async () => {
		const failed: string[] = [];
		const recovered: Array<{ id: string; occurrences: number; latest: string }> = [];
		const registry = makeRegistry(
			(id, _seq, err) => failed.push(`${id}: ${err.message}`),
			(id, _seq, held) => recovered.push({ id, occurrences: held.occurrences, latest: held.latest }),
		);
		let calls = 0;
		const ticker: IUrakataTicker = {
			needs: [],
			id: "flaky",
			targetCollection: TICKED,
			description: "fails twice, then succeeds",
			intervalMs: 5,
			tick: () => {
				calls++;
				if (calls <= 2) throw new Error(`failure ${calls}`);
			},
		};
		const u = registry.register(ticker);
		await until(() => expect(calls).toBeGreaterThan(3));
		await registry.stop(u.id);
		expect(failed).toEqual(["flaky: failure 1"]);
		expect(recovered).toEqual([{ id: "flaky", occurrences: 2, latest: "failure 2" }]);
		expect(registry.get(u.id).errorCount).toBe(2);
	});

	it("on tickTimeoutMs: aborts the tick, counts one error, and never overlaps the next tick with the aborted one", async () => {
		const reported: string[] = [];
		const registry = makeRegistry((_id, _sp, err) => reported.push(err.message));
		let calls = 0;
		let inFlight = 0;
		let maxInFlight = 0;
		let sawAbort = false;
		const ticker: IUrakataTicker = {
			needs: [],
			id: "hang",
			targetCollection: TICKED,
			description: "runs past its timeout and returns on the abort",
			intervalMs: 5,
			tickTimeoutMs: 10,
			tick: async ({ signal }) => {
				calls++;
				inFlight++;
				maxInFlight = Math.max(maxInFlight, inFlight);
				await new Promise<void>((resolve) => {
					const t = setTimeout(resolve, 200);
					signal.addEventListener(
						"abort",
						() => {
							sawAbort = true;
							clearTimeout(t);
							resolve();
						},
						{ once: true },
					);
				});
				inFlight--;
			},
		};
		const u = registry.register(ticker);
		await until(() => expect(calls > 1 && sawAbort).toBe(true));
		await registry.stop(u.id);
		expect(calls).toBeGreaterThan(1);
		expect(sawAbort).toBe(true);
		expect(maxInFlight).toBe(1);
		// This tick resolves on the abort, so the registry counts one error per timed-out tick and reports the failing once.
		expect(reported).toHaveLength(1);
		expect(registry.get(u.id).errorCount).toBeGreaterThanOrEqual(reported.length);
		expect(reported.every((m) => m.includes("exceeded 10ms"))).toBe(true);
	});

	it("stop aborts an in-flight tick, awaits its settlement, sets stoppedAt, and doesn't count an error", async () => {
		const reported: string[] = [];
		const registry = makeRegistry((_id, _sp, err) => reported.push(err.message));
		let settledAfterAbort = false;
		let inFlight = false;
		const ticker: IUrakataTicker = {
			needs: [],
			id: "long",
			targetCollection: TICKED,
			description: "blocks until its signal fires",
			intervalMs: 1,
			tick: ({ signal }) =>
				new Promise<void>((resolve) => {
					if (signal.aborted) return resolve();
					inFlight = true;
					signal.addEventListener(
						"abort",
						() => {
							settledAfterAbort = true;
							resolve();
						},
						{ once: true },
					);
				}),
		};
		const u = registry.register(ticker);
		// The stop is made while a tick is in flight, which a loaded run doesn't start within a fixed wait.
		await until(() => expect(inFlight).toBe(true));
		await registry.stop(u.id);
		expect(settledAfterAbort).toBe(true);
		expect(registry.get(u.id).stoppedAt).toBeDefined();
		expect(registry.get(u.id).errorCount).toBe(0);
		expect(reported).toHaveLength(0);
	});

	it("refuses an id that names a running ticker, ends a failing task's failing as it stops, and starts the stopped one again", async () => {
		const world = getDefaultWorld();
		const failed: string[] = [];
		const stopped: string[] = [];
		const registry = new UrakataRegistry(
			world,
			reporting(
				(id) => failed.push(id),
				undefined,
				(id, _seq, held) => stopped.push(`${id} after ${held.occurrences}`),
			),
		);
		const ticker: IUrakataTicker = {
			needs: [],
			id: "dup",
			targetCollection: TICKED,
			description: "fails on every tick",
			intervalMs: 5,
			tick: () => {
				throw new Error("boom");
			},
		};
		registry.register(ticker);
		expect(() => registry.register(ticker)).toThrow(urakataRunningRefusal("dup"));
		await until(() => expect(failed).toEqual(["dup"]));
		await registry.stop("dup");
		expect(stopped, "the stop of a failing task, reported as the failing's end").toEqual([expect.stringMatching(/^dup after \d+$/)]);
		expect(registry.register(ticker)).toMatchObject({ actionStatus: RECORDED_STATUS.running, errorCount: 0 });
		expect(registry.get("dup").stoppedAt, "the ticker started again").toBeUndefined();
		await until(() => expect(failed, "the failing of the started ticker, reported as it starts again").toEqual(["dup", "dup"]));
		await until(async () => expect(await readTask(world, "dup")).toMatchObject({ actionStatus: RECORDED_STATUS.running }));
		expect((await readTask(world, "dup"))?.stoppedAt, "the record of the started ticker, without the stop of the one before").toBeUndefined();
		await registry.stop("dup");
	});

	it("refuses a ticker that names a type the world doesn't declare as persisted", () => {
		expect(() => makeRegistry().register({ needs: [], id: "stray", targetCollection: ["Nowhere"], description: "", intervalMs: 1000, tick: () => undefined })).toThrow(
			undeclaredTickerTypesRefusal("stray", ["Nowhere"]),
		);
	});

	it("throws on unknown id for get/stop", async () => {
		const registry = makeRegistry();
		expect(() => registry.get("nope")).toThrow(urakataNotRegisteredRefusal("nope"));
		await expect(registry.stop("nope")).rejects.toThrow(urakataNotRegisteredRefusal("nope"));
	});

	it("`forget` stops the task and removes it, and a later lookup throws", async () => {
		const registry = makeRegistry();
		const u = registry.register({ needs: [], id: "f1", targetCollection: TICKED, description: "", intervalMs: 1000, tick: () => undefined });
		await registry.forget(u.id);
		expect(() => registry.get(u.id)).toThrow(urakataNotRegisteredRefusal(u.id));
	});

	it("stopAll halts every registered urakata", async () => {
		const registry = makeRegistry();
		const ticks = vi.fn();
		registry.register({ needs: [], id: "a", targetCollection: TICKED, description: "", intervalMs: 5, tick: ticks });
		registry.register({ needs: [], id: "b", targetCollection: TICKED, description: "", intervalMs: 5, tick: ticks });
		await until(() => expect(ticks.mock.calls.length > 1).toBe(true));
		await registry.stopAll();
		const ticksAtStop = ticks.mock.calls.length;
		// Waits a fixed span after the stop. A wait for a state can't show that a further tick doesn't happen.
		await sleep(20);
		expect(ticks.mock.calls.length).toBe(ticksAtStop);
	});
});

/** A world whose store writes each record a turn of the event loop after the write starts. */
const slowlyWriting = () => {
	const world = getDefaultWorld();
	const store = world.shared.getStore();
	const merge = store.merge.bind(store);
	vi.spyOn(store, "merge").mockImplementation(async (node) => {
		await new Promise((resolve) => setTimeout(resolve, 0));
		return merge(node);
	});
	return world;
};

describe("UrakataRegistry stops", () => {
	it("return once the stop's record is written", async () => {
		const world = slowlyWriting();
		const registry = new UrakataRegistry(world, reporting());
		registry.register({ needs: [], id: "s1", targetCollection: TICKED, description: "", intervalMs: 1000, tick: () => undefined });
		await registry.stop("s1");
		expect(await readTask(world, "s1")).toMatchObject({ actionStatus: RECORDED_STATUS.stopped, stoppedAt: expect.any(String) });
	});

	it("run once for a task, and a later stop returns the first one's settlement, so the task keeps the time it stopped", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		onTestFinished(() => void vi.useRealTimers());
		const registry = makeRegistry();
		registry.register({ needs: [], id: "s2", targetCollection: TICKED, description: "", intervalMs: 1000, tick: () => undefined });
		vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
		await registry.stop("s2");
		vi.setSystemTime(new Date("2026-01-02T00:00:00.000Z"));
		await registry.stop("s2");
		expect(registry.get("s2").stoppedAt).toBe("2026-01-01T00:00:00.000Z");
	});

	it("of every task return from stopAll once each task's record states its stop", async () => {
		const world = slowlyWriting();
		const registry = new UrakataRegistry(world, reporting());
		for (const id of ["a", "b"]) registry.register({ needs: [], id, targetCollection: TICKED, description: "", intervalMs: 1000, tick: () => undefined });
		await registry.stopAll();
		for (const id of ["a", "b"]) expect((await readTask(world, id))?.stoppedAt).toEqual(expect.any(String));
	});

	it("record the retained types of a ticker that works over them, as its registration resolves them", () => {
		expect(makeRegistry().register({ needs: [], id: "i1", targetCollection: RETAINED_TYPES, description: "", intervalMs: 1000, tick: () => undefined }).targetCollection).toContain(
			URAKATA_LABEL,
		);
	});
});

describe("UrakataRegistry persistence of transitions", () => {
	it("persists the individual on registration, on an error and on stop, and keeps one row per id with the latest transition", async () => {
		const world = getDefaultWorld();
		const registry = new UrakataRegistry(world, reporting());
		// The task fails only after the row is read at registration, so a tick that runs before that read doesn't count an error.
		let fail = false;
		const u = registry.register({
			needs: [],
			id: "p1",
			targetCollection: TICKED,
			description: "persisting task",
			intervalMs: 5,
			tick: () => {
				if (fail) throw new Error("boom");
			},
		});
		// The registration's write lands after it returns, so the case waits for the row its write states.
		await until(async () => expect((await readTask(world, u.id))?.actuality).toBe(world.tag.key));
		const atStart = await readTask(world, u.id);
		expect(atStart?.actuality).toBe(world.tag.key);
		expect(atStart?.stoppedAt).toBeUndefined();
		expect(atStart?.errorCount).toBe(0);

		fail = true;
		await until(async () => expect(Number((await readTask(world, u.id))?.errorCount)).toBeGreaterThan(0));
		fail = false;
		const afterError = await readTask(world, u.id);
		expect(Number(afterError?.errorCount)).toBeGreaterThan(0);

		await registry.stop(u.id);
		await until(async () => expect((await readTask(world, u.id))?.stoppedAt).toBeDefined());
		const afterStop = await readTask(world, u.id);
		expect(afterStop?.stoppedAt).toBeDefined();
	});

	it("links on the record of a ticker's work, once it stops, the influence of the model whose turn one of its ticks opened, at the most confidential level a turn read at", async () => {
		const world = getDefaultWorld();
		const registry = new UrakataRegistry(world, reporting());
		const levels = [Access.confidential, Access.unrestricted];
		const needs = [readAction(Access.confidential)];
		const opens = async () => {
			const level = levels.shift();
			if (level !== undefined) await runReadingAt(level, () => runInTurn({ agent: TURN_MODEL }, () => Promise.resolve()));
		};
		const u = registry.register({ needs, id: "asks", targetCollection: TICKED, description: "asks a model", intervalMs: 5, tick: opens });
		await until(() => expect(levels).toEqual([]));
		await registry.stop(u.id);
		const work = formatRecordName({ actuality: actualityFeatureOf(world.tag), path: u.seqPath });
		const held = await recordOf(world.shared.getStore(), SEQ_PATH_LABEL, work, AccessQuery.all);
		expect(referencedIds(held?.[LinkRelations.QUALIFIED_INFLUENCE.rel])).toEqual(influencesOf(aTurn(Access.confidential)).map(({ id }) => id));
	});

	it("leaves the store as it was after a tick that holds, so a periodic sample writes only at its transitions", async () => {
		const world = getDefaultWorld();
		const registry = new UrakataRegistry(world, reporting());
		const u = registry.register({ needs: [], id: "quiet", targetCollection: TICKED, description: "a quiet sample", intervalMs: 5, tick: () => undefined });
		await until(async () => expect((await readTask(world, u.id))?.actuality).toBe(world.tag.key));
		const merged = vi.spyOn(world.shared.getStore(), "merge");
		onTestFinished(() => {
			merged.mockRestore();
		});
		const from = u.tickIndex;
		await until(() => expect(u.tickIndex).toBeGreaterThan(from + 3));
		expect(merged).not.toHaveBeenCalled();
		await registry.stop(u.id);
	});

	it("leaves a prior instance's row unchanged, and registering its id again overwrites it with the current instance", async () => {
		const world = getDefaultWorld();
		// Writes a row from another actuality instance whose task didn't stop cleanly.
		await runWritingOf(URAKATA_LABEL, () =>
			world.shared
				.getStore()
				.merge({
					accessLevel: Access.confidential,
					"@type": URAKATA_LABEL,
					id: "worker.idle.acct/queue",
					targetCollection: TICKED,
					description: "from a prior instance",
					actuality: "OTHER-INSTANCE",
					seqPath: [0],
					startedAt: new Date().toISOString(),
					tickIndex: 5,
					errorCount: 0,
					actionStatus: RECORDED_STATUS.running,
					holds: [],
					generatedAtTime: new Date(),
				}),
		);
		const registry = new UrakataRegistry(world, reporting());
		const fresh = registry.register({ needs: [], id: "different.task", targetCollection: TICKED, description: "new", intervalMs: 1000, tick: () => undefined });
		await until(async () => expect((await readTask(world, fresh.id))?.actuality).toBe(world.tag.key));
		const prior = await readTask(world, "worker.idle.acct/queue");
		expect(prior?.actuality).toBe("OTHER-INSTANCE"); // untouched
		expect(prior?.stoppedAt).toBeUndefined();
		const freshRow = await readTask(world, fresh.id);
		expect(freshRow?.actuality).toBe(world.tag.key);
		await registry.stopAll();

		// A restart registers the prior id again. The registration overwrites the row with the current instance and leaves
		// stoppedAt unset.
		const registry2 = new UrakataRegistry(world, reporting());
		registry2.register({ needs: [], id: "worker.idle.acct/queue", targetCollection: TICKED, description: "restarted", intervalMs: 1000, tick: () => undefined });
		await until(async () => expect((await readTask(world, "worker.idle.acct/queue"))?.description).toBe("restarted"));
		const restarted = await readTask(world, "worker.idle.acct/queue");
		expect(restarted?.actuality).toBe(world.tag.key);
		expect(restarted?.stoppedAt).toBeUndefined();
		await registry2.stopAll();
	});

	it("writes a registration over a row a start-up ended as interrupted without the end that row states", async () => {
		const world = getDefaultWorld();
		await runWritingOf(URAKATA_LABEL, () =>
			world.shared
				.getStore()
				.merge({
					accessLevel: Access.confidential,
					"@type": URAKATA_LABEL,
					id: "ended.task",
					targetCollection: TICKED,
					description: "ended by a start-up",
					actuality: "OTHER-INSTANCE",
					seqPath: [0],
					startedAt: new Date().toISOString(),
					lastTickAt: new Date().toISOString(),
					tickIndex: 5,
					errorCount: 0,
					actionStatus: RECORDED_STATUS.interrupted,
					stoppedAt: new Date().toISOString(),
					[ENDED_BY_FIELD]: "a-start-up",
					holds: [],
					generatedAtTime: new Date(),
				}),
		);
		const registry = new UrakataRegistry(world, reporting());
		registry.register({ needs: [], id: "ended.task", targetCollection: TICKED, description: "started again", intervalMs: 1000, tick: () => undefined });
		await until(async () => expect((await readTask(world, "ended.task"))?.description).toBe("started again"));
		const row = await readTask(world, "ended.task");
		expect(row).toMatchObject({ actionStatus: RECORDED_STATUS.running, actuality: world.tag.key });
		for (const field of ["stoppedAt", ENDED_BY_FIELD, "lastTickAt"]) expect(row?.[field], `the row's ${field}`).toBeUndefined();
		await registry.stopAll();
	});
});
