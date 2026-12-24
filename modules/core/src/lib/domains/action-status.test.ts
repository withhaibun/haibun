import { describe, expect, it } from "vitest";
import { ACTION_STATUS, EARL_OUTCOME_SCHEME, ENDED_STATUSES, STEP_STATUS_SCHEME, UNFINISHED_STATUSES, actionStatusOf, isUnfinished } from "./action-status.js";
import { RECORDED_STATUS } from "./protocol.js";
import { EARL_OUTCOME } from "./earl.js";
import { NAMESPACE, SKOS_BROAD_MATCH } from "./vocabularies.js";

describe("schema.org's action statuses", () => {
	it("are each unfinished or ended, and never both", () => {
		expect([...UNFINISHED_STATUSES, ...ENDED_STATUSES].sort()).toEqual(Object.values(ACTION_STATUS).sort());
		for (const status of Object.values(ACTION_STATUS)) expect(isUnfinished(status)).toBe((UNFINISHED_STATUSES as readonly string[]).includes(status));
	});

	it("are read by their compact IRI, their full IRI and their name", () => {
		for (const text of [ACTION_STATUS.active, `${NAMESPACE.schema}ActiveActionStatus`, "ActiveActionStatus", " ActiveActionStatus "])
			expect(actionStatusOf(text)).toBe(ACTION_STATUS.active);
		expect(actionStatusOf("a text no scheme names")).toBeUndefined();
		expect(isUnfinished("a text no scheme names")).toBe(false);
	});
});

describe("a status scheme", () => {
	it("matches each value an actuality step records to a schema.org status through skos:broadMatch", () => {
		expect(STEP_STATUS_SCHEME.relation).toBe(SKOS_BROAD_MATCH);
		expect(Object.keys(STEP_STATUS_SCHEME.matches).sort()).toEqual(Object.values(RECORDED_STATUS).sort());
		expect([RECORDED_STATUS.running, RECORDED_STATUS.completed, RECORDED_STATUS.stopped, RECORDED_STATUS.untested].map(actionStatusOf)).toEqual([
			ACTION_STATUS.active,
			ACTION_STATUS.completed,
			ACTION_STATUS.failed,
			ACTION_STATUS.potential,
		]);
	});

	it("matches each EARL outcome to a schema.org status, so a failed test is ended and an untested one unfinished", () => {
		expect(EARL_OUTCOME_SCHEME.relation).toBe(SKOS_BROAD_MATCH);
		expect(Object.keys(EARL_OUTCOME_SCHEME.matches).sort()).toEqual(Object.values(EARL_OUTCOME).sort());
		expect([EARL_OUTCOME.failed, EARL_OUTCOME.untested].map(isUnfinished)).toEqual([false, true]);
		expect(actionStatusOf(EARL_OUTCOME.cantTell)).toBe(ACTION_STATUS.completed);
	});
});
