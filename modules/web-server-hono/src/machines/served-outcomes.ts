/**
 * The calls one instance served, held by what names each call. A client states one call id in the bytes it sends and proves
 * every send of that call anew, so a call that outlives its client's timeout reaches the host again under a fresh proof over
 * those same bytes. The instance verifies each proof it receives in full, and an arrival whose proof it verified reads the
 * outcome of the call its caller's key, that call id and those bytes name, rather than running the step a second time. This
 * machine holds that outcome from the moment the first send's step begins, so the two arrivals reach the step once, and for
 * `OUTCOME_HELD_MS` after the outcome settles.
 */
import type { TClock } from "@haibun/core/lib/actuality/ports.js";

/** How long a settled outcome is held for a later send of its call. A host client sends a call up to `HOST_CALL_TIMING`'s
 *  attempts, each waiting `CALL_TIMEOUT_MS` with backoff between them, so its last attempt arrives within about three of
 *  those windows after its first. The hold is longer, so the last attempt reads the outcome rather than starting again. */
export const OUTCOME_HELD_MS = 5 * 60_000;

/** The most settled outcomes held at once. The oldest goes when the hold is full, so the outcome of a call no client sent
 *  again doesn't grow the instance without bound. The outcomes of calls still running aren't counted: those end when the
 *  calls do, and the instance bounds them by the connections it accepts. */
export const MOST_SETTLED_OUTCOMES = 64;

/** What the hold keeps of one call: the outcome its first send's step produced, whether that call settled, and how to
 *  end the hold its step began. */
type TServedCall = { outcome: Promise<unknown>; settled: boolean; release: () => void };

/** The outcomes this instance holds beside what names each call, so a later send of a call reads its first send's outcome. */
export type TServedOutcomes = {
	/** The outcome of the call named by `key`, where this instance is serving it or has served it. Undefined where no call
	 *  that name has arrived. */
	reads(key: string): Promise<unknown> | undefined;
	/** Runs `serve` and holds what it returns beside `key`. Where a call named by `key` is already held, this returns that
	 *  call's outcome and `serve` doesn't run, so a step's action runs once for one call. A call that throws leaves nothing
	 *  held, so the next arrival under `key` reaches the step again rather than reading a fault that ended no outcome. */
	runs<T>(key: string, serve: () => Promise<T>): Promise<T>;
};

/** The outcomes of the calls this instance served under each name. Each settled outcome is held for `heldMs` and then ends;
 *  past `most` settled outcomes the oldest ends first. */
export function servedOutcomes(clock: TClock, heldMs: number = OUTCOME_HELD_MS, most: number = MOST_SETTLED_OUTCOMES): TServedOutcomes {
	const held = new Map<string, TServedCall>();
	/** Ends the hold of the oldest settled outcome. Once an outcome is dropped, a later send of its call is served as its own
	 *  call again, so a send that reaches no reply runs its step again rather than reading a dropped outcome. */
	const dropOldest = (): void => {
		for (const [name, call] of held) {
			if (!call.settled) continue;
			call.release();
			held.delete(name);
			return;
		}
	};
	return {
		reads: (key) => held.get(key)?.outcome,
		runs: <T>(key: string, serve: () => Promise<T>): Promise<T> => {
			const known = held.get(key);
			if (known !== undefined) return known.outcome as Promise<T>;
			const call: TServedCall = { outcome: serve(), settled: false, release: () => undefined };
			held.set(key, call);
			call.outcome = call.outcome.then(
				(answered: unknown) => {
					call.settled = true;
					call.release = clock.after(heldMs, () => held.delete(key), false);
					while ([...held.values()].filter((call) => call.settled).length > most) dropOldest();
					return answered;
				},
				(fault: unknown) => {
					held.delete(key);
					throw fault;
				},
			);
			return call.outcome as Promise<T>;
		},
	};
}
