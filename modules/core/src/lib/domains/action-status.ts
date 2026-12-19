/**
 * schema.org's action statuses (schema:ActionStatusType), and the value sets haibun states a status in, each a SKOS concept scheme whose
 * values match schema.org's statuses through `skos:broadMatch`. A view and a planner read a record's status through `actionStatusOf`, so
 * a plan row, a queued record, an actuality step and an EARL outcome are unfinished or ended by one rule.
 */
import { RECORDED_STATUS, type TRecordedStatus } from "./protocol.js";
import { EARL_OUTCOME, type TEarlOutcome } from "./earl.js";
import {
	NAMESPACE,
	SCHEMA_ACTIVE_ACTION_STATUS,
	SCHEMA_COMPLETED_ACTION_STATUS,
	SCHEMA_FAILED_ACTION_STATUS,
	SCHEMA_POTENTIAL_ACTION_STATUS,
	SKOS_BROAD_MATCH,
	hbnTerm,
} from "./vocabularies.js";

/** How an action stands: potential until work on it starts, active while it is in progress, and completed or failed once it ends. */
export const ACTION_STATUS = {
	potential: SCHEMA_POTENTIAL_ACTION_STATUS,
	active: SCHEMA_ACTIVE_ACTION_STATUS,
	completed: SCHEMA_COMPLETED_ACTION_STATUS,
	failed: SCHEMA_FAILED_ACTION_STATUS,
} as const;
export type TActionStatus = (typeof ACTION_STATUS)[keyof typeof ACTION_STATUS];

/** The statuses of an action that hasn't ended: its work is still to do. */
export const UNFINISHED_STATUSES = [ACTION_STATUS.potential, ACTION_STATUS.active] as const;
/** The statuses of an action that has ended, whether or not it did what it was for. */
export const ENDED_STATUSES = [ACTION_STATUS.completed, ACTION_STATUS.failed] as const;

/** A value set declared as a SKOS concept scheme: its IRI, the SKOS relation its values match schema.org's statuses through, and each
 *  value's match. */
export type TStatusScheme<V extends string> = { readonly id: string; readonly relation: typeof SKOS_BROAD_MATCH; readonly matches: Readonly<Record<V, TActionStatus>> };

// X-DECISION: a step stopped or interrupted ended without doing what it was for, so it matches FailedActionStatus, as a step that failed does.
/** The statuses an actuality step records. */
export const STEP_STATUS_SCHEME: TStatusScheme<TRecordedStatus> = {
	id: hbnTerm("StepStatusScheme"),
	relation: SKOS_BROAD_MATCH,
	matches: {
		[RECORDED_STATUS.running]: ACTION_STATUS.active,
		[RECORDED_STATUS.completed]: ACTION_STATUS.completed,
		[RECORDED_STATUS.failed]: ACTION_STATUS.failed,
		[RECORDED_STATUS.stopped]: ACTION_STATUS.failed,
		[RECORDED_STATUS.interrupted]: ACTION_STATUS.failed,
		[RECORDED_STATUS.untested]: ACTION_STATUS.potential,
	},
};

// X-DECISION: a test whose outcome is cantTell or inapplicable was carried out, so its assertion matches CompletedActionStatus; its outcome
// states what it found.
/** The outcomes an EARL assertion states (earl:OutcomeValue). */
export const EARL_OUTCOME_SCHEME: TStatusScheme<TEarlOutcome> = {
	id: hbnTerm("EarlOutcomeScheme"),
	relation: SKOS_BROAD_MATCH,
	matches: {
		[EARL_OUTCOME.passed]: ACTION_STATUS.completed,
		[EARL_OUTCOME.failed]: ACTION_STATUS.failed,
		[EARL_OUTCOME.cantTell]: ACTION_STATUS.completed,
		[EARL_OUTCOME.inapplicable]: ACTION_STATUS.completed,
		[EARL_OUTCOME.untested]: ACTION_STATUS.potential,
	},
};

/** The schemes a status is read through. */
const STATUS_SCHEMES: readonly TStatusScheme<string>[] = [STEP_STATUS_SCHEME, EARL_OUTCOME_SCHEME];

/** Each text that names a status: schema.org's status by its compact IRI, its full IRI and its name, and each scheme's value. Two schemes
 *  that match one value to different statuses are refused here, where they are declared. */
const STATUS_OF_TEXT: ReadonlyMap<string, TActionStatus> = (() => {
	const byText = new Map<string, TActionStatus>();
	const state = (text: string, status: TActionStatus, source: string): void => {
		const held = byText.get(text);
		if (held !== undefined && held !== status) throw new Error(`${source} maps the text "${text}" to the status ${status}, and another scheme already maps it to ${held}`);
		byText.set(text, status);
	};
	for (const status of Object.values(ACTION_STATUS)) {
		const name = status.slice(status.indexOf(":") + 1);
		for (const text of [status, `${NAMESPACE.schema}${name}`, name]) state(text, status, "schema.org");
	}
	for (const { id, matches } of STATUS_SCHEMES) for (const [value, status] of Object.entries(matches)) state(value, status, id);
	return byText;
})();

/** Returns the schema.org status `value` names: a status by its compact IRI, its full IRI or its name, or a value of a declared scheme;
 *  undefined for other text. */
export const actionStatusOf = (value: string): TActionStatus | undefined => STATUS_OF_TEXT.get(value.trim());

/** Whether `value` names a status of an action whose work is still to do. */
export const isUnfinished = (value: string): boolean => {
	const status = actionStatusOf(value);
	return status !== undefined && (UNFINISHED_STATUSES as readonly string[]).includes(status);
};

/** Whether `value` names a status of an action that has ended. */
export const isEnded = (value: string): boolean => {
	const status = actionStatusOf(value);
	return status !== undefined && (ENDED_STATUSES as readonly string[]).includes(status);
};
