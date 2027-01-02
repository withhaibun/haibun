/**
 * Derives the steps offered on a record, as a viewport shows them: the record type's kaname steps first, then the steps
 * the record's own `_links` offer, then its other acts and reads.
 */
import { stepOfMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { invokeOf, STEP_ASKS, type TCallLink, type TRecordStep } from "@haibun/core/lib/domains/hypermedia.js";
import { RECORD_REL } from "@haibun/core/lib/domains/call-links.js";
import { AccessLevelSchema, CALL_INVOKE, DOMAIN_PERSISTED_TYPE, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { RecordSchema } from "@haibun/core/lib/domains/json-text.js";
import { DOMAIN_RECORD_ID, DOMAIN_STRING } from "@haibun/core/lib/domains/domains.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TStepList } from "../machines/registry.js";
import { stepNamed } from "./steps.js";
import { namedStepAction, requestsRead, requirementsOf } from "@haibun/core/lib/domains/actions.js";
import { replacePlaceholders } from "@haibun/core/lib/steps/domains/phrase.js";
import { WAYPOINT_OUTCOME_PARAM, waypointParams, WaypointCallSchema, type TWaypointCall } from "@haibun/core/lib/steps/domains/waypoint-call.js";

/** The words that open a clause of a step's phrase: a taken parameter after one is named as the record, and an operation's label leaves
 *  one out with the input it takes. */
const CLAUSE_OPENERS = new Set(["as", "at", "by", "for", "from", "in", "into", "of", "on", "to", "under", "until", "with"]);

/** Returns the verb phrase of a step: its pattern with a taken parameter after a preposition named as the record, "on this Email", and
 *  any remaining placeholders replaced with an ellipsis. Another taken parameter is dropped, with a type noun before it, which names
 *  the record already; without `typeLabel`, the phrase drops each taken parameter and a trailing preposition. */
// U-DECISION: a phrase names the record a press binds, "note on this Email with …", rather than leaving the preposition that took it
// without its object, "note on with …".
export function stepVerb(step: { pattern: string; gwta?: string } | string, takenParameter: string | ReadonlySet<string> | readonly string[], typeLabel?: string): string {
	const raw = typeof step === "string" ? step : (step.gwta ?? step.pattern);
	const taken = typeof takenParameter === "string" ? new Set([takenParameter]) : new Set(takenParameter);
	const labelLower = typeLabel?.toLowerCase();
	const subject = typeLabel === undefined ? "" : `this ${typeLabel}`;

	let result = replacePlaceholders(raw, ({ name }) => (taken.has(name) ? `__TAKEN_${name}__` : "…"));
	// Taken parameters in a row, "{label} {id}", name the one record, so the first of them names it for all of them.
	result = result.replace(/(__TAKEN_\w+?__)(?:\s+__TAKEN_\w+?__)+/g, "$1");

	for (const name of taken) {
		const nameLower = name.toLowerCase();
		const marker = `__TAKEN_${name}__`;
		const regex = new RegExp(`(?:\\b(\\w+)\\s+)?${marker}`, "g");
		result = result.replace(regex, (_m: string, word: string | undefined) => {
			if (word) {
				const wLower = word.toLowerCase();
				if (wLower === labelLower || wLower === nameLower || (labelLower !== undefined && wLower.includes(labelLower))) {
					return "";
				}
				return CLAUSE_OPENERS.has(wLower) ? `${word} ${subject}` : word;
			}
			return "";
		});
	}

	result = result.replace(/\s+/g, " ").trim();
	result = result.replace(/\s+(?:for|of|on|in|at|by|from)$/i, "").trim();
	return result;
}

/** The most words of a clause before the input it takes, "with access …". */
const CLAUSE_WORDS = 2;

/**
 * Returns the label of an operation a record offers: its phrase up to the first input a reader fills, without the clause that opens
 * the input, so "extract entities from this Email with access …" reads "extract entities from this Email". A phrase that opens with
 * an input stays whole.
 */
// U-DECISION: a control's label states the declared operation and the record it binds, and its form takes the rest, so a label
// doesn't end on a placeholder or a preposition without its object. The control's description states the step's whole summary.
export function operationLabel(verb: string): string {
	const open = verb.indexOf("…");
	if (open < 0) return verb;
	const head = verb.slice(0, open).trim();
	if (head === "") return verb;
	const words = head.split(/\s+/);
	const opener = words.slice(-CLAUSE_WORDS).findIndex((word) => CLAUSE_OPENERS.has(word.toLowerCase()));
	const kept = opener < 0 ? words : words.slice(0, words.length - Math.min(CLAUSE_WORDS, words.length) + opener);
	return kept.length === 0 ? verb : kept.join(" ");
}

/** What an offer states where the page doesn't hold the declaration of the step a record's link names. */
export const UNDECLARED_STEP = "the page doesn't hold this step's declaration";

/** Returns the inputs of `step` that `bound` doesn't fill. */
export const openParamsOf = (step: { paramDomains: Readonly<Record<string, string>> }, bound: Readonly<Record<string, unknown>>): string[] =>
	Object.keys(step.paramDomains).filter((param) => !(param in bound));

/** A link a page follows to a step: its params, and the placeholders of its waypoint call a page fills, where it calls a waypoint. */
type TFollowed = Pick<TCallLink, "params" | "fields" | "waypointFills">;
/** A step a link follows, by the inputs it declares. */
type TFollowedStep = { paramDomains: Readonly<Record<string, string>> };

/** The message for a waypoint link whose params don't state its call under the outcome's param, naming the call. */
export const waypointCallUnstatedRefusal = (call: string): string => `${call} fills a waypoint's call, and its link doesn't state the call under ${WAYPOINT_OUTCOME_PARAM}`;

/** The message for a call that takes a selected passage where the press doesn't state one. */
export const selectionUnstatedRefusal = (call: string): string => `${call} takes a selected passage, and the press doesn't state one`;

/** The message for a call that takes no selected passage where the press states one. */
export const selectionUnexpectedRefusal = (call: string): string => `${call} doesn't take a selected passage, and the press states one`;

/** The message for a press whose value the call's open inputs don't take: the call leaves `open` inputs open where a press fills `filling`. */
export const pressFillsRefusal = (call: string, open: number, filling: number): string => `${call} leaves ${open} inputs open where a press fills ${filling}`;

/** The message for a reader that fills one input in place where the call leaves `open` inputs open. */
export const readerFillsOneRefusal = (call: string, open: number): string => `${call} leaves ${open} inputs open where one is filled in place`;

/** Returns the waypoint call a link's params state under the `ensure` step's outcome. Throws, naming `call`, where they don't state one. */
function waypointCallOf(link: TFollowed, call: string): TWaypointCall {
	const parsed = WaypointCallSchema.safeParse(link.params?.[WAYPOINT_OUTCOME_PARAM]);
	if (!parsed.success) throw new Error(waypointCallUnstatedRefusal(call));
	return parsed.data;
}

/** Returns the inputs a reader or a count fills of the call `link` names to `step`: a waypoint call's open placeholder, or the inputs
 *  of `step` the link's params don't fill. */
export function openInputsOf(step: TFollowedStep, link: TFollowed): string[] {
	const fills = link.waypointFills;
	if (fills !== undefined) return fills.input === undefined ? [] : [fills.input];
	return openParamsOf(step, link.params === undefined ? {} : link.params);
}

/** Returns the params of the call `link` names with the inputs `filled` states, and its selection taking the passage `selected` a reader
 *  selected. A waypoint call takes them among its placeholders' values. Throws, naming `call`, where the call takes a selected passage and
 *  the press doesn't state one, or the press states one the call doesn't take. */
export function pressedParams(link: TFollowed, filled: Readonly<Record<string, string>>, call: string, selected?: string): Record<string, unknown> {
	const bound = link.params === undefined ? {} : link.params;
	const fills = link.waypointFills;
	const selection = fills === undefined ? undefined : fills.selection;
	if ((selection === undefined) !== (selected === undefined)) throw new Error(selection === undefined ? selectionUnexpectedRefusal(call) : selectionUnstatedRefusal(call));
	if (fills === undefined) return { ...bound, ...filled };
	const waypoint = waypointCallOf(link, call);
	const passage = selection === undefined || selected === undefined ? {} : { [selection]: selected };
	return { ...bound, ...waypointParams(waypoint.waypoint, { ...waypoint.params, ...filled, ...passage }) };
}

/**
 * Returns the params of the call `link` names to `step`, with its one open input taking `value` and its selection the passage `selected`,
 * where it takes one (`pressedParams`).
 * Throws, naming `call`, where `value` is stated and the call doesn't leave one input open, or `value` is absent and the call leaves an
 * input open, since a press fills only the value it holds.
 */
export function filledCall(step: TFollowedStep, link: TFollowed, value: string | undefined, call: string, selected?: string): Record<string, unknown> {
	const open = openInputsOf(step, link);
	const [input] = open;
	const filling = value === undefined ? 0 : 1;
	if (open.length !== filling) throw new Error(pressFillsRefusal(call, open.length, filling));
	return pressedParams(link, input === undefined || value === undefined ? {} : { [input]: value }, call, selected);
}

/** Returns the one input a reader fills in place of the call `link` names to `step`. Throws, naming `call`, where the call leaves
 *  another number of inputs open. */
export function oneOpenInput(step: TFollowedStep, link: TFollowed, call: string): string {
	const open = openInputsOf(step, link);
	const [input, ...others] = open;
	if (input === undefined || others.length > 0) throw new Error(readerFillsOneRefusal(call, open.length));
	return input;
}

/** Returns the verb of the call `link` names to `step`, as a record of `label` offers it: a waypoint's outcome without the placeholders
 *  the record fills, the action phrase the step's stepper declares, or, for a step whose stepper declares none, as a test's may, the
 *  step's pattern without the inputs the link fills. */
// U-DECISION: a record's step is labelled by its declared phrase alone, since the menu it is listed in is the record's.
function verbOf(step: TStepList["steps"][number], link: TFollowed, label: string): string {
	const bound = link.params === undefined ? {} : link.params;
	if (link.waypointFills === undefined) return step.phrase ?? stepVerb(step, Object.keys(bound), label);
	const { waypoint, params } = waypointCallOf(link, `the waypoint call to ${step.method}`);
	return stepVerb(waypoint, Object.keys(params), label);
}

/** Returns the link to `step` that `link` names, as a record of `label` offers it. */
function stepLink(step: TStepList["steps"][number], link: TFollowed, label: string, summary: string, kaname: boolean, invoke: TCallLink["invoke"]): TRecordStep {
	const asks = requestsRead(step) ? STEP_ASKS.read : STEP_ASKS.act;
	const open = openInputsOf(step, link);
	const unboundCount = open.length;
	const requiredCount = link.waypointFills === undefined ? open.filter((param) => step.inputSchema.required?.includes(param)).length : unboundCount;
	return {
		method: step.method,
		params: link.params === undefined ? {} : link.params,
		verb: verbOf(step, link, label),
		summary,
		asks,
		...requirementsOf(step),
		...(step.descriptionMedia === undefined ? {} : { descriptionMedia: step.descriptionMedia }),
		...(kaname ? { kaname: true as const } : {}),
		unboundCount,
		invoke: invokeOf({ method: step.method, asks, unboundCount, requiredCount }, invoke),
		...(link.fields === undefined ? {} : { fields: link.fields }),
		...(link.waypointFills === undefined ? {} : { waypointFills: link.waypointFills }),
	};
}

/** Returns the step a record's link names where actuality doesn't declare it. Its summary states that the page doesn't hold the
 *  step's declaration; it is offered locked, by the authority its method names, and a press makes the call as the link states it,
 *  for the site to state its refusal. The link states how the page runs the call and its open input, and the declaration that would
 *  state more is the metadata the offer discloses as unavailable. */
// X-DECISION: without the declaration a call is offered as an act, since a read is what a declaration states; its open inputs are the
// link's own placeholder (waypointFills), and it runs at once where the link states no way and holds no open input.
function undeclaredStep(link: TCallLink & { method: string }, rel: string): TRecordStep {
	const summary = `${link.summary ?? link.method} (${UNDECLARED_STEP})`;
	const { stepperName, stepName } = stepOfMethod(link.method);
	const unboundCount = link.waypointFills?.input === undefined ? 0 : 1;
	return {
		method: link.method,
		params: link.params === undefined ? {} : link.params,
		verb: summary,
		summary,
		asks: STEP_ASKS.act,
		capability: namedStepAction(stepperName, stepName),
		unboundCount,
		invoke: link.invoke ?? (unboundCount === 0 ? CALL_INVOKE.direct : CALL_INVOKE.form),
		rel,
		...(link.waypointFills === undefined ? {} : { waypointFills: link.waypointFills }),
		...(link.primary === undefined ? {} : { primary: link.primary }),
	};
}

/** Returns the values that the form of `link` starts with where a record that states `level` as its level offers it, by parameter, as JSON. A step that takes the data of a record that exists writes the record at the level the
 *  data states, so its form states the level the record has, which a person may change. The form of a call that proposes such a step states it among that step's arguments. */
export function startsAtLevel(list: TStepList, { method, params = {}, fields }: Pick<TRecordStep, "method" | "params" | "fields">, level: unknown): Record<string, string> {
	const startOf = (name: string, given: Readonly<Record<string, unknown>>): Record<string, unknown> => {
		const { recordData = {}, recordIds = {}, stepArgs = {} } = stepNamed(list, name) ?? {};
		const held = new Set(Object.values(recordIds));
		const data = Object.entries(recordData).flatMap(([param, type]) =>
			held.has(type) && !(param in given) ? [[param, { [LinkRelations.ACCESS_LEVEL.rel]: level }] as const] : [],
		);
		const args = Object.entries(stepArgs).flatMap(([param, step]) => {
			const named = given[step];
			const start = typeof named === "string" ? startOf(named, RecordSchema.catch({}).parse(given[param])) : {};
			return Object.keys(start).length === 0 ? [] : [[param, start] as const];
		});
		return Object.fromEntries([...data, ...args]);
	};
	if (!AccessLevelSchema.safeParse(level).success || (fields !== undefined && !fields.includes(LinkRelations.ACCESS_LEVEL.rel))) return {};
	return Object.fromEntries(Object.entries(startOf(method, params)).map(([param, start]) => [param, JSON.stringify(start)]));
}

/** A call that several records offer under one rel: the first record's, and the calls of the others, which take the same input. */
export type TSharedCall = { rel: string; step: TRecordStep; others: readonly TRecordStep[] };

/** Returns the calls that each of several records offers and that a reader fills in place, by the steps of each record: each is a call of a library waypoint under one rel. */
export function sharedCalls(ofEach: ReadonlyArray<readonly TRecordStep[]>): TSharedCall[] {
	const [first, ...rest] = ofEach;
	if (first === undefined || rest.length === 0) return [];
	return first.flatMap((step) => {
		const { rel } = step;
		if (rel === undefined || step.waypointFills === undefined || step.invoke !== CALL_INVOKE.inline) return [];
		const others = rest.flatMap((steps) => steps.filter((other) => other.rel === rel).slice(0, 1));
		return others.length === rest.length ? [{ rel, step, others }] : [];
	});
}

/** The relations of a record's links that the page follows to show or copy the record, so it doesn't offer them as steps. */
const READ_BY_THE_PAGE: ReadonlySet<string> = new Set([RECORD_REL.self, RECORD_REL.collection, RECORD_REL.describes, RECORD_REL.alternate]);

/**
 * Returns the links to the steps a record takes, as a viewport shows them: the record type's kaname steps first, then the
 * steps the record's own `_links` offer, then its other acts and reads. Each states its verb phrase, full description, required capability, and
 * how many inputs remain to be filled.
 */
export function recordSteps(list: TStepList, label: string, id: string, recordLinks?: Record<string, TCallLink>): TRecordStep[] {
	const result: TRecordStep[] = [];
	const seenMethods = new Set<string>();

	if (recordLinks) {
		for (const [rel, link] of Object.entries(recordLinks)) {
			if (READ_BY_THE_PAGE.has(rel)) continue;
			if (!link.method) continue;
			// A call that takes a passage a reader selects is offered where the reader selects it, in the record's text.
			if (link.waypointFills?.selection !== undefined) continue;
			// A step the caller may not call is offered from its declaration, locked by the action it requires.
			const step = stepNamed(list, link.method);
			if (!step) {
				seenMethods.add(link.method);
				result.push(undeclaredStep(link, rel));
				continue;
			}
			seenMethods.add(step.method);
			result.push({
				...stepLink(step, link, label, link.summary ?? step.description, step.kaname === true, link.invoke),
				rel,
				...(link.primary === undefined ? {} : { primary: link.primary }),
			});
		}
	}

	const matchesLabel = (domain: string): { matches: boolean; isRef: boolean } => {
		if (list.domains[domain]?.persistedAs === label) return { matches: true, isRef: false };
		if (list.concerns.persisted[domain]?.label === label) return { matches: true, isRef: false };
		const ref = list.concerns.references[domain];
		if (ref?.targetPersistedAs === label) return { matches: true, isRef: true };
		if (ref?.targetDomain && list.domains[ref.targetDomain]?.persistedAs === label) return { matches: true, isRef: true };
		return { matches: false, isRef: false };
	};

	for (const step of list.steps) {
		if (seenMethods.has(step.method)) continue;
		// The view that shows the record read it through this step.
		if (step.stepName === RECORD_READ) continue;

		const paramEntries = Object.entries(step.paramDomains);
		const bound: Record<string, unknown> = {};

		const hasLabelParam = paramEntries.some(([name, domain]) => name === "label" && (domain === DOMAIN_PERSISTED_TYPE || domain === DOMAIN_STRING));
		const hasIdParam = paramEntries.some(([name, domain]) => name === "id" && (domain === DOMAIN_RECORD_ID || domain === DOMAIN_STRING));

		// A step that takes any record by its type and id, such as a note, isn't a kaname step of this type, whatever it states.
		const anyRecord = hasLabelParam && hasIdParam;
		if (anyRecord) {
			bound.label = label;
			bound.id = id;
		} else {
			for (const [name, domain] of paramEntries) {
				const check = matchesLabel(domain);
				if (check.matches) {
					bound[name] = { id };
				}
			}
		}

		if (Object.keys(bound).length === 0 || !list.mayCall(step)) continue;

		seenMethods.add(step.method);
		result.push(stepLink(step, { params: bound }, label, step.description, step.kaname === true && !anyRecord, undefined));
	}

	// A type's kaname steps lead, as the kaname contract states, then the steps the record's own links offer, then the rest.
	const rank = (s: TRecordStep): number => {
		if (s.kaname) return s.asks === STEP_ASKS.act ? 0 : 1;
		if (s.rel !== undefined) return s.asks === STEP_ASKS.act ? 2 : 3;
		return s.asks === STEP_ASKS.act ? 4 : 5;
	};

	// A call a type states first leads the steps of its rank.
	return result.sort((a, b) => {
		const rDiff = rank(a) - rank(b);
		if (rDiff !== 0) return rDiff;
		const pDiff = Number(b.primary === true) - Number(a.primary === true);
		if (pDiff !== 0) return pDiff;
		const uDiff = a.unboundCount - b.unboundCount;
		if (uDiff !== 0) return uDiff;
		return a.verb.localeCompare(b.verb);
	});
}
