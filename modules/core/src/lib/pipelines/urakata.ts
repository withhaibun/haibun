/**
 * Urakata: the steps that run outside the feature flow.
 *
 * A stepper declares the tickers it runs in its concerns (`getConcerns().tickers`). UrakataStepper registers each one whose options
 * start it in the featureStarted cycle, once each stepper's startFeature has returned, and actuality's Tickers phase refuses, before a
 * feature runs, a ticker that can't start (`requireStartableTickers`). A step that starts a ticker of its own, as the IMAP watch does,
 * reads the registry through `urakataOf` and registers it. A stepper doesn't implement its own timer or AbortController. The registry:
 *   - schedules each tick after the one before it settles, through the world's clock, so a slow tick doesn't overlap the next.
 *   - gives each tick an AbortSignal. On a timeout or a stop it aborts the in-flight tick
 *     and awaits its settlement, so ticks don't overlap on any path.
 *   - wraps every tick in a try/catch, so an exception isn't left unhandled.
 *   - allocates a synthetic seqPath root per registration, so each ticker's trace has its own root, and records the ticker's work
 *     there as an activity of its starter's, in which each tick runs, so a record a tick writes names who wrote it.
 *   - reports a task's failing ticks once as they start failing, with the first error, and once as a tick succeeds again,
 *     with how many failed. UrakataStepper's reporter logs the start as a step.failure warning.
 *   - stops a ticker at the first tick that a closing store refuses, which isn't a failure of the ticker, and states why it stopped.
 *
 * UrakataStepper calls stopAll() on endFeature(shouldClose). A ticker's timer doesn't hold the
 * process open unless the ticker sets keepAlive.
 *
 * A ticker holds its own state and a tick method, and the registry schedules it. A long-lived task is a ticker whose tick
 * blocks until there is work or the signal aborts.
 *
 * A task's record states it running from its registration, and stop() records its stoppedAt and its stopped status. A
 * process that ends first leaves its tasks' records running, and the next start of a persistent store ends them as
 * interrupted.
 */

import { allocateSyntheticSeqPath } from "../domains/host-id.js";
import { isStoreClosing, STORE_CLOSED } from "../domains/store-closing.js";
import { releaseSeqPaths } from "../actuality/pipelines/step-dispatch.js";
import { callConfinement, inCall, inStep, runAsTaken, runInCall, startedCall, turnBound, turnTaken, type TCallContext } from "../domains/capability-context.js";
import { capabilityAllows } from "../domains/actions.js";
import type { TRestsOn } from "../domains/authority-types.js";
import { getAuthority } from "../domains/session-authority.js";
import { runWritingOf } from "../records/domains/engine-writes.js";
import { actualityFeatureOf, ENDED_BY_FIELD, formatSeqPath } from "../actuality/domains/seq-path.js";
import { activityInFlight } from "../actuality/domains/step-in-flight.js";
import { recordTime } from "../actuality/domains/record-time.js";
import { startedWork } from "../actuality/pipelines/move-actuality.js";
import { endRecord, type TStepRecord } from "../actuality/derivations/step-records.js";
import { SEQ_PATH_LABEL } from "../domains/record-labels.js";
import { turnOfAll, type TCallTurn } from "../domains/turn.js";
import type { TNode } from "../records/domains/unit.js";
import { ownsUrakata, URAKATA, URAKATA_LABEL, URAKATA_LEVEL, type IUrakataRegistry, type IUrakataTicker, type TUrakata } from "../domains/urakata.js";
import { errorDetail, getFromRuntime } from "../domains/util.js";
import { constructorName } from "../domains/constructor-name.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TClock } from "../actuality/ports.js";
import { RECORDED_STATUS, type TSeqPath } from "../domains/protocol.js";
import { Conditions, type THeldCondition } from "../machines/conditions.js";
import { requireTargetTypes, tickerRefusals } from "../steps/derivations/ticker-declarations.js";
import { declaredTickers, type AStepper } from "../steps/domains/stepper.js";

/** The fields of a task's record that a registration leaves unstated, as it starts: what a stop, a lapse or a start-up wrote of an
 *  earlier registration of its id. */
/** The refusal of a ticker whose id names a ticker that is still running. */
export const urakataRunningRefusal = (id: string): string => `an urakata with the id "${id}" is already running. Stop it first, or register this one under another id.`;
/** The refusal of a ticker started from inside a model's turn or a call whose confidential reads an audience or a component's delegation limits, whose
 *  ticks would run outside that limit. */
export const urakataStartInTurnRefusal = (id: string): string =>
	`the urakata "${id}" can't be started from inside a model's turn, or from a call whose confidential reads are limited to an audience or to the types of a component, because its ticks would run outside that limit. Start it from a statement in a feature.`;
/** The refusal of a ticker whose needed actions the starting call doesn't hold, naming them and the key they are delegated to. */
export const tickerNeedsUndelegatedRefusal = (description: string, missing: string[]): string =>
	`Can't start ${description}: it needs the actions ${missing.join(", ")}, which haven't been delegated to the caller. Delegate ${missing.join(", ")} to the key that starts it.`;
/** The refusal of a lookup of an urakata id that no ticker is registered under. */
export const urakataNotRegisteredRefusal = (id: string): string => `no urakata with the id "${id}" is registered. List the urakata to see the registered ids.`;
const CLEARED_AT_START: readonly (keyof TUrakata)[] = ["stoppedAt", "stopReason", "lastTickAt", ENDED_BY_FIELD, "startedBy"];

/** The registry persists a failing ticker's first error and every Nth error after it. errorCount stays exact in memory, and stop() persists the exact count. */
const URAKATA_ERROR_PERSIST_EVERY = 10;
/** The most tasks whose failing the registry holds at once, one per registered task. */
const FAILING_TASKS_HELD = 1_000;

/** Receives a task's failing ticks: `failed` as they start, with the first error, and `recovered` as a tick succeeds after
 *  them, with what the failing held. A tick that fails while the task fails already counts and isn't reported. */
export type TTickReporter = {
	failed(urakataId: string, seqPath: TSeqPath, err: Error): void;
	recovered(urakataId: string, seqPath: TSeqPath, held: THeldCondition): void;
	/** A task stopped while its ticks failed, which ends the failing as a stop rather than as a recovery. */
	stopped(urakataId: string, seqPath: TSeqPath, held: THeldCondition): void;
};

interface RuntimeEntry {
	urakata: TUrakata;
	stop(): Promise<void>;
}

export class UrakataRegistry implements IUrakataRegistry {
	private entries = new Map<string, RuntimeEntry>();
	/** The latest write of each task's record, which its next write follows. */
	private readonly persisting = new Map<string, Promise<void>>();
	private readonly failing = new Conditions(FAILING_TASKS_HELD);
	constructor(
		private world: TWorld,
		private reporter: TTickReporter,
	) {}

	/** Counts a failed tick, persists the task's first error and every Nth, and reports the error where the task starts failing. */
	private tickFailed(urakata: TUrakata, seqPath: TSeqPath, err: Error): void {
		urakata.errorCount++;
		if (this.failing.occurs(urakata.id, err.message, this.world.clock.now())) this.reporter.failed(urakata.id, seqPath, err);
		if (urakata.errorCount === 1 || urakata.errorCount % URAKATA_ERROR_PERSIST_EVERY === 0) void this.persist(urakata);
	}

	/** Reports a task's recovery where a tick succeeds after failing ticks. */
	private tickHeld(urakata: TUrakata, seqPath: TSeqPath): void {
		const ended = this.failing.ends(urakata.id);
		if (ended !== undefined) this.reporter.recovered(urakata.id, seqPath, ended);
	}

	/** Registers and starts `spec`. A ticker whose id names a stopped one starts again in its place, and an id that names a running
	 *  one is refused. */
	register(spec: IUrakataTicker): TUrakata {
		const registered = this.entries.get(spec.id);
		if (registered !== undefined && registered.urakata.stoppedAt === undefined) throw new Error(urakataRunningRefusal(spec.id));
		// A ticker outlives the call that starts it, so a confined call or a model's turn doesn't start one. A tick keeps what limits its starter (`startedCall`).
		const { audience, reads, records } = callConfinement();
		if (audience !== undefined || reads !== undefined || records !== undefined || turnBound() !== undefined) throw new Error(urakataStartInTurnRefusal(spec.id));
		// The registry checks the starting step here once, so a missing action fails at the start rather than on every tick.
		// Outside a dispatch inCall()?.held returns undefined, and the check passes. A feature statement of actuality holds
		// RUN_AUTHORITY, which allows every action.
		const held = inCall()?.held;
		const missing = held === undefined ? [] : spec.needs.filter((action) => !capabilityAllows(held, action));
		if (missing.length > 0) {
			throw new Error(tickerNeedsUndelegatedRefusal(spec.description, missing));
		}
		const targetCollection = requireTargetTypes(spec.targetCollection, this.world.domains, spec.id);
		const seqPath = allocateSyntheticSeqPath(this.world);
		const now = new Date(this.world.clock.now());
		const urakata: TUrakata = {
			id: spec.id,
			description: spec.description,
			actuality: this.world.tag.key,
			actionStatus: RECORDED_STATUS.running,
			seqPath,
			startedAt: now.toISOString(),
			tickIndex: 0,
			errorCount: 0,
			generatedAtTime: now,
			startedBy: inCall()?.principal,
			holds: [...spec.needs],
			targetCollection,
			accessLevel: URAKATA_LEVEL,
		};
		const restsOn = inCall()?.restsOn;
		const work = startedWork(this.world, urakata, activityInFlight(actualityFeatureOf(this.world.tag)));
		// The record of the ticker's work is written before the first tick, whose records name it.
		void this.persistWork(spec.id, work);
		const started = startedCall(inCall(), [...spec.needs]);
		// Each tick is a call of its own, so what one tick writes isn't of a model's turn that an earlier tick opened.
		const tickCall = () => inStep(started, { seqPath: formatSeqPath(seqPath), reportsAt: undefined });
		this.entries.set(spec.id, this.startTicker(spec, urakata, tickCall, work));
		if (restsOn) this.stopWhenLapsed(urakata, restsOn);
		this.persistStart(urakata);
		return urakata;
	}

	/**
	 * Upserts a task's current state by id as a persisted individual. It runs on each transition: a registration, a stop,
	 * the first error and every Nth error. It doesn't run per tick. It writes to the store that world.shared.getStore()
	 * returns, so tests use the built-in in-memory store and a registered backing store makes the record durable. A
	 * persistence failure is logged as a warning and doesn't stop the task.
	 */
	private persist(urakata: TUrakata): Promise<void> {
		return this.write(urakata.id, { "@type": URAKATA_LABEL, ...urakata });
	}

	/** Writes the record of the work of the ticker `id`, as its registration starts it and as its stop ends it. */
	private persistWork(id: string, work: TStepRecord): Promise<void> {
		return this.write(id, { "@type": SEQ_PATH_LABEL, ...work });
	}

	/** Persists a task as its registration starts it. A field it doesn't hold is written as null, which removes what an earlier
	 *  registration of its id left. */
	private persistStart(urakata: TUrakata): void {
		const cleared = Object.fromEntries(CLEARED_AT_START.filter((field) => urakata[field] === undefined).map((field) => [field, null]));
		void this.write(urakata.id, { "@type": URAKATA_LABEL, ...urakata, ...cleared });
	}

	/** Writes `node`, the record of the task `id`, after the task's write before it, so a stop isn't written over by its
	 *  registration. A failed write is logged as a warning, other than one that a closing store refuses, which can't record the warning either. Returns the write, which settles without an error. */
	private write(id: string, node: TNode): Promise<void> {
		const store = this.world.shared.getStore();
		const prior = this.persisting.get(id);
		const merge = () => runWritingOf(node["@type"], () => store.merge(node));
		const written = (prior === undefined ? merge() : prior.then(merge)).then(
			() => undefined,
			(err: unknown) => {
				if (!isStoreClosing(err)) this.world.eventLogger.warn(`[urakata] could not persist "${id}": ${errorDetail(err)}`);
			},
		);
		this.persisting.set(id, written);
		void written.then(() => {
			if (this.persisting.get(id) === written) this.persisting.delete(id);
		});
		return written;
	}

	/** Stops a task once the authority its starter proved lapses. The authority lapses when a capability the proof rests
	 *  on is revoked or its expiry passes. A task that actuality's own statements started doesn't rest on a proof. */
	private stopWhenLapsed(urakata: TUrakata, restsOn: TRestsOn): void {
		const held = getAuthority(this.world.runtime)?.holdWhile(restsOn);
		if (!held) return;
		const lapsed = () => {
			urakata.stopReason = String(held.signal.reason);
			this.world.eventLogger.warn(`[urakata] stopped "${urakata.id}": ${urakata.stopReason}`);
			void this.entries.get(urakata.id)?.stop();
		};
		if (held.signal.aborted) lapsed();
		else held.signal.addEventListener("abort", lapsed, { once: true });
		const entry = this.entries.get(urakata.id);
		if (entry) this.entries.set(urakata.id, { ...entry, stop: () => entry.stop().finally(held.release) });
	}

	private startTicker(spec: IUrakataTicker, urakata: TUrakata, tickCall: () => TCallContext, work: TStepRecord): RuntimeEntry {
		let cancel: (() => void) | null = null;
		let stopped = false;
		/** The model's turn of every turn a tick opened, which the ticker's work took part in. */
		let taken: TCallTurn | undefined;
		/** The running tick's controller and settlement, or null between ticks. stop() aborts the tick through it and awaits the settlement. */
		let inflight: { controller: AbortController; settled: Promise<void> } | null = null;
		const schedule = () => {
			if (stopped) return;
			cancel = this.world.clock.after(spec.intervalMs, () => void runOnce(), spec.keepAlive === true);
		};
		const runOnce = async (): Promise<void> => {
			const tickSeqPath = [...urakata.seqPath, urakata.tickIndex];
			urakata.lastTickAt = new Date().toISOString();
			urakata.tickIndex++;
			const controller = new AbortController();
			// settled resolves after the registry records the tick's outcome, so stop() and the timeout await a consistent
			// state. A tick that stop() aborts ends normally and doesn't count as an error. A tick holds its ticker's needs,
			// reads at the access ceiling those actions grant, and acts as its starter. It doesn't inherit the actions the
			// starting step held through the async context. That context lasts for the life of the process and would grant
			// a tick more than its work requires.
			const tick = tickCall();
			const settled: Promise<void> = runInCall(tick, async () => {
				try {
					await Promise.resolve(spec.tick({ seqPath: tickSeqPath, tickIndex: urakata.tickIndex - 1, signal: controller.signal }));
					if (!controller.signal.aborted) this.tickHeld(urakata, tickSeqPath);
				} catch (err) {
					if (stopped && controller.signal.aborted) return;
					// A store closes as its instance or its feature ends, so a tick that it refuses stops the ticker and isn't a failure of it. The stop waits for this tick to settle.
					if (isStoreClosing(err)) {
						urakata.stopReason = STORE_CLOSED;
						void this.stop(urakata.id);
						return;
					}
					this.tickFailed(urakata, tickSeqPath, err instanceof Error ? err : new Error(String(err)));
				} finally {
					taken = turnOfAll([taken, turnTaken(tick)]);
					releaseSeqPaths(this.world, tickSeqPath);
				}
			});
			inflight = { controller, settled };
			if (spec.tickTimeoutMs !== undefined) {
				const timeout = timeoutHandle(this.world.clock, spec.tickTimeoutMs);
				const outcome = await Promise.race([settled.then(() => "settled" as const), timeout.fired.then(() => "timeout" as const)]);
				if (outcome === "timeout") {
					this.tickFailed(urakata, tickSeqPath, new Error(`urakata "${spec.id}" tick exceeded ${spec.tickTimeoutMs}ms`));
					controller.abort();
					// Awaits the tick's settlement so the next tick never overlaps the aborted one. settled never rejects,
					// because its body catches every error. The timeout counts one error. The registry counts a second error
					// when the aborted tick rejects, because only a stop() abort is exempt.
					await settled;
				} else {
					timeout.cancel();
				}
			} else {
				await settled;
			}
			inflight = null;
			schedule();
		};
		/** The task's stop, which a later stop() returns, so a task stops and records its stop once. */
		let stopping: Promise<void> | undefined;
		const stop = async (): Promise<void> => {
			stopped = true;
			cancel?.();
			if (inflight) {
				inflight.controller.abort();
				await inflight.settled;
			}
			urakata.stoppedAt = new Date().toISOString();
			urakata.actionStatus = RECORDED_STATUS.stopped;
			const failing = this.failing.ends(urakata.id);
			if (failing !== undefined) this.reporter.stopped(urakata.id, urakata.seqPath, failing);
			const ended = endRecord(work, { status: urakata.actionStatus }, recordTime(this.world));
			await runAsTaken({ ...tickCall(), turn: taken }, () => this.persistWork(urakata.id, ended));
			await this.persist(urakata);
		};
		schedule();
		return { urakata, stop: () => (stopping ??= stop()) };
	}

	list(): readonly TUrakata[] {
		// Returns snapshots. A later `stop`, `forget` or errorCount increment doesn't change an array already returned.
		return [...this.entries.values()].map((e) => ({ ...e.urakata }));
	}

	failures(): readonly string[] {
		return this.list().flatMap(({ id, stopReason }) => {
			const failing = this.failing.held(id);
			if (failing !== undefined) return [`"${id}" failed ${failing.occurrences} times since ${new Date(failing.since).toISOString()}, the latest with: ${failing.latest}`];
			return stopReason === undefined ? [] : [`"${id}" stopped: ${stopReason}`];
		});
	}

	get(id: string): TUrakata {
		const e = this.entries.get(id);
		if (!e) throw new Error(urakataNotRegisteredRefusal(id));
		return e.urakata;
	}

	async stop(id: string): Promise<void> {
		const e = this.entries.get(id);
		if (!e) throw new Error(urakataNotRegisteredRefusal(id));
		await e.stop();
	}

	async forget(id: string): Promise<void> {
		await this.stop(id);
		this.entries.delete(id);
	}

	/** Stops every task, and returns once each task's writes, its stop's included, have settled. */
	async stopAll(): Promise<void> {
		await Promise.all([...this.entries.values()].map((e) => e.stop()));
		await Promise.all(this.persisting.values());
	}
}

/** A timer whose `fired` promise resolves when the interval elapses and never rejects. The caller calls `cancel` to clear the timer when the tick settles first. */
function timeoutHandle(clock: TClock, ms: number): { fired: Promise<void>; cancel: () => void } {
	let cancel = () => undefined as void;
	const fired = new Promise<void>((resolve) => {
		cancel = clock.after(ms, resolve, false);
	});
	return { fired, cancel };
}

/** The urakata registry actuality holds for the feature in progress. Throws where actuality doesn't hold one, naming the stepper that
 *  owns it. */
export function urakataOf(world: TWorld): IUrakataRegistry {
	const registry = getFromRuntime<IUrakataRegistry | undefined>(world.runtime, URAKATA);
	if (registry === undefined) throw new Error("a ticker can't start because no urakata registry is available. Load urakata-stepper, which provides it.");
	return registry;
}

/** Each ticker `steppers` declare, with the stepper that declares it. */
const declarationsOf = (steppers: readonly AStepper[]) => steppers.flatMap((stepper) => declaredTickers(stepper).map((declaration) => ({ stepper, declaration })));

/** Throws where a ticker `steppers` declare can't start: its options start it without the stepper that owns the registry, another
 *  declares its id, or it names a type `domains` don't declare as persisted. Actuality's Tickers phase calls it before a feature runs. */
export function requireStartableTickers(steppers: readonly AStepper[], domains: TWorld["domains"]): void {
	const declared = declarationsOf(steppers).map(({ stepper, declaration }) => ({
		stepper: constructorName(stepper),
		id: declaration.id,
		targetCollection: declaration.targetCollection,
		starts: declaration.startsIn(),
	}));
	const refusals = tickerRefusals(declared, steppers.some(ownsUrakata), domains);
	if (refusals.length > 0) throw new Error(refusals.join("\n"));
}

/** Registers each ticker `steppers` declare whose options start it. The registry resolves the types of its records. */
export function registerDeclaredTickers(registry: IUrakataRegistry, steppers: readonly AStepper[]): void {
	for (const { declaration } of declarationsOf(steppers)) {
		if (!declaration.startsIn()) continue;
		const { id, description, targetCollection, run } = declaration;
		registry.register({ id, description, targetCollection, ...run() });
	}
}
