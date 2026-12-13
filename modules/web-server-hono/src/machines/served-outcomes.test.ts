/**
 * The hold of served call outcomes: one run per proof, the outcome of a call still running shared with the arrival that
 * carries its proof, the end of the hold, and the bound on the outcomes held.
 */
import { describe, expect, it } from "vitest";
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { servedOutcomes } from "./served-outcomes.js";

/** A clock that runs no timer of its own: a case ends a hold by calling the task its `after` recorded. */
function heldClock(): { clock: TClock; expiries: Array<() => void> } {
	const expiries: Array<() => void> = [];
	return {
		expiries,
		clock: {
			now: () => 0,
			wait: () => Promise.resolve(),
			after: (_ms, task) => {
				expiries.push(task);
				return () => expiries.splice(expiries.indexOf(task), 1);
			},
		},
	};
}

describe("servedOutcomes", () => {
	it("hands the outcome of a call still running to a later arrival under its proof, and runs the call once", async () => {
		const { clock } = heldClock();
		const outcomes = servedOutcomes(clock);
		const stillRunning = Promise.withResolvers<void>();
		let runs = 0;
		const slow = async () => {
			runs++;
			await stillRunning.promise;
			return { ok: true, runs };
		};
		const first = outcomes.runs("proof-1", slow);
		const second = outcomes.runs("proof-1", slow);
		stillRunning.resolve();
		expect(await first).toEqual({ ok: true, runs: 1 });
		expect(await second, "the resend reads the first attempt's outcome").toEqual({ ok: true, runs: 1 });
		expect(runs, "the call ran once").toBe(1);
	});

	it("holds a settled outcome for a later arrival, and ends the hold when its time is up", async () => {
		const { clock, expiries } = heldClock();
		const outcomes = servedOutcomes(clock, 60_000);
		let runs = 0;
		const serve = () => Promise.resolve(++runs);
		expect(await outcomes.runs("proof-2", serve)).toBe(1);
		expect(await outcomes.runs("proof-2", serve), "the resend reads the outcome held beside the proof").toBe(1);
		expect(expiries, "the settled outcome is held for one hold").toHaveLength(1);
		expiries[0]?.();
		expect(outcomes.reads("proof-2"), "the hold ended, so the proof is unknown again").toBeUndefined();
		expect(await outcomes.runs("proof-2", serve), "a call under the proof runs afresh once its hold ended").toBe(2);
	});

	it("holds the newest outcomes past the bound, and drops the oldest settled outcome first", async () => {
		const { clock, expiries } = heldClock();
		const outcomes = servedOutcomes(clock, 60_000, 2);
		for (const proof of ["proof-a", "proof-b", "proof-c"]) await outcomes.runs(proof, () => Promise.resolve(proof));
		expect(outcomes.reads("proof-a"), "the oldest settled outcome made room for the newest").toBeUndefined();
		expect(await outcomes.reads("proof-c")).toBe("proof-c");
		expect(expiries, "the dropped outcome's hold ended with it").toHaveLength(2);
	});

	it("holds nothing for a call that threw, so the next arrival under its proof reaches the step again", async () => {
		const { clock, expiries } = heldClock();
		const outcomes = servedOutcomes(clock, 60_000);
		let runs = 0;
		const serve = () => {
			runs++;
			return runs === 1 ? Promise.reject(new Error("the step didn't run")) : Promise.resolve({ ok: true });
		};
		await expect(outcomes.runs("proof-4", serve)).rejects.toThrow("the step didn't run");
		expect(outcomes.reads("proof-4")).toBeUndefined();
		expect(expiries, "a call that threw started no hold").toHaveLength(0);
		expect(await outcomes.runs("proof-4", serve)).toEqual({ ok: true });
	});
});
