/**
 * The calls one instance served, held by the proof each request carried. The client of a slow call sends it again with the
 * proof of its first attempt, since `RpcClient` signs a call once before it is sent, and the instance's replay protection
 * refuses that proof a second time. A refused proof isn't a second call: an arrival that carries a proof this instance took
 * once reads the outcome of the call that arrived under that proof first. This machine holds that outcome from the moment
 * the first call's step begins, so the two arrivals reach the step once, and for `OUTCOME_HELD_MS` after the outcome settles.
 */
import type { TClock } from "@haibun/core/lib/actuality/ports.js";

/** How long a settled outcome is held for a resend of its proof. A host client sends a call up to `HOST_CALL_TIMING`'s
 *  attempts, each waiting `CALL_TIMEOUT_MS` with backoff between them, so its last attempt arrives within about three of
 *  those windows after its first. The hold is longer, so the last attempt reads the outcome rather than the refusal. */
export const OUTCOME_HELD_MS = 5 * 60_000;

/** The most settled outcomes held at once. The oldest goes when the hold is full, so the outcome of a call no client sent
 *  again doesn't grow the instance without bound. The outcomes of calls still running aren't counted: those end when the
 *  calls do, and the instance bounds them by the connections it accepts. */
export const MOST_SETTLED_OUTCOMES = 64;

/** What the hold keeps of one call: the outcome its first arrival's step produced, whether that call settled, and how to
 *  end the hold its step began. */
type TServedCall = { outcome: Promise<unknown>; settled: boolean; release: () => void };

/** The outcomes this instance holds beside the proofs it took, so a call sent again reads its first attempt's outcome. */
export type TServedOutcomes = {
	/** The outcome of the call that arrived under `proof` first, where this instance is serving it or has served it.
	 *  Undefined where no call has arrived under `proof`. */
	reads(proof: string): Promise<unknown> | undefined;
	/** Runs `serve` and holds what it returns beside `proof`. Where a call under `proof` is already held, this returns that
	 *  call's outcome and `serve` doesn't run, so a step's action runs once for one proof. A call that throws leaves nothing
	 *  held, so the next arrival under `proof` reaches the step again rather than reading a fault that ended no outcome. */
	runs<T>(proof: string, serve: () => Promise<T>): Promise<T>;
};

/** The outcomes of the calls this instance served under a proof. Each settled outcome is held for `heldMs` and then ends;
 *  past `most` settled outcomes the oldest ends first. */
export function servedOutcomes(clock: TClock, heldMs: number = OUTCOME_HELD_MS, most: number = MOST_SETTLED_OUTCOMES): TServedOutcomes {
	const held = new Map<string, TServedCall>();
	/** Ends the hold of the oldest settled outcome. Once an outcome is dropped, a later arrival under its proof is refused as
	 *  a replay again, as a captured request is today. */
	const dropOldest = (): void => {
		for (const [proof, call] of held) {
			if (!call.settled) continue;
			call.release();
			held.delete(proof);
			return;
		}
	};
	return {
		reads: (proof) => held.get(proof)?.outcome,
		runs: <T>(proof: string, serve: () => Promise<T>): Promise<T> => {
			const known = held.get(proof);
			if (known !== undefined) return known.outcome as Promise<T>;
			const call: TServedCall = { outcome: serve(), settled: false, release: () => undefined };
			held.set(proof, call);
			call.outcome = call.outcome.then(
				(answered: unknown) => {
					call.settled = true;
					call.release = clock.after(heldMs, () => held.delete(proof), false);
					while ([...held.values()].filter((call) => call.settled).length > most) dropOldest();
					return answered;
				},
				(fault: unknown) => {
					held.delete(proof);
					throw fault;
				},
			);
			return call.outcome as Promise<T>;
		},
	};
}
