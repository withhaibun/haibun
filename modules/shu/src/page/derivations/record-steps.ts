/**
 * Derives the steps offered on a record, as a viewport shows them: the record type's kaname steps first, then the steps
 * the record's own `_links` offer, then its other acts and reads.
 */
import { invokeOf, STEP_ASKS, type TCallLink, type TRecordStep } from "@haibun/core/lib/domains/hypermedia.js";
import { CALL_INVOKE } from "@haibun/core/lib/domains/resources.js";
import type { TStepList } from "../machines/registry.js";
import { stepNamed } from "./steps.js";
import { isRead } from "@haibun/core/lib/domains/actions.js";

/** Returns the verb phrase of a step: its pattern with the parameter that takes the record removed, and any remaining
 *  placeholders replaced with an ellipsis. Redundant leading type nouns matching `typeLabel` are removed. */
export function stepVerb(step: { pattern: string; gwta?: string } | string, takenParameter: string | ReadonlySet<string> | readonly string[], typeLabel?: string): string {
	const raw = typeof step === "string" ? step : (step.gwta ?? step.pattern);
	const taken = typeof takenParameter === "string" ? new Set([takenParameter]) : new Set(takenParameter);
	const labelLower = typeLabel?.toLowerCase();

	const placeholderRegex = /\{([a-zA-Z0-9_-]+)(?::[^{}]+)?\}/g;
	let result = raw.replace(placeholderRegex, (_match, name: string) => {
		if (taken.has(name)) return `__TAKEN_${name}__`;
		return "…";
	});

	for (const name of taken) {
		const nameLower = name.toLowerCase();
		const marker = `__TAKEN_${name}__`;
		const regex = new RegExp(`(?:\\b(\\w+)\\s+)?${marker}`, "g");
		result = result.replace(regex, (_m, word) => {
			if (word) {
				const wLower = word.toLowerCase();
				if (wLower === labelLower || wLower === nameLower || (labelLower !== undefined && wLower.includes(labelLower))) {
					return "";
				}
				return word;
			}
			return "";
		});
	}

	result = result.replace(/\s+/g, " ").trim();
	result = result.replace(/\s+(?:for|of|on|in|at|by|from)$/i, "").trim();
	return result;
}

/** What an offer states where the page doesn't hold the declaration of the step a record's link names. */
export const UNDECLARED_STEP = "the page doesn't hold this step's declaration";

/** Returns the inputs of `step` that `bound` doesn't fill. */
export const openParamsOf = (step: { paramDomains: Readonly<Record<string, string>> }, bound: Readonly<Record<string, unknown>>): string[] =>
	Object.keys(step.paramDomains).filter((param) => !(param in bound));

/** Returns the one input of `step` that `bound` leaves open, as a call filled in place fills it. Throws, naming `call`, where `bound`
 *  leaves another number of inputs open. */
export function oneOpenParam(step: { paramDomains: Readonly<Record<string, string>> }, bound: Readonly<Record<string, unknown>>, call: string): string {
	const open = openParamsOf(step, bound);
	const [input, ...others] = open;
	if (input === undefined || others.length > 0) throw new Error(`${call} leaves ${open.length} inputs open where one is filled in place`);
	return input;
}

/** Returns the link to `step` with the params `bound` fills, as a record of `label` offers it. */
function stepLink(step: TStepList["steps"][number], bound: Record<string, unknown>, label: string, summary: string, kaname: boolean, invoke: TCallLink["invoke"]): TRecordStep {
	const asks = isRead(step) ? STEP_ASKS.read : STEP_ASKS.act;
	const unboundCount = openParamsOf(step, bound).length;
	return {
		method: step.method,
		params: bound,
		verb: stepVerb(step, Object.keys(bound), label),
		summary,
		asks,
		capability: step.capability,
		...(kaname ? { kaname: true as const } : {}),
		unboundCount,
		invoke: invokeOf({ method: step.method, asks, unboundCount }, invoke),
	};
}

/** Returns the step a record's link names where actuality doesn't declare it. Its summary states that the page doesn't hold the
 *  step's declaration; it is offered locked, by the authority its method names, and a press makes the call as the link states it,
 *  for the site to state its refusal. */
function undeclaredStep(link: TCallLink & { method: string }, rel: string): TRecordStep {
	const summary = `${link.summary ?? link.method} (${UNDECLARED_STEP})`;
	return {
		method: link.method,
		params: link.params === undefined ? {} : link.params,
		verb: summary,
		summary,
		asks: STEP_ASKS.act,
		capability: link.method,
		unboundCount: 0,
		invoke: CALL_INVOKE.direct,
		rel,
		...(link.primary === undefined ? {} : { primary: link.primary }),
	};
}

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
			if (rel === "self" || rel === "collection" || rel === "describes") continue;
			if (!link.method) continue;
			// A step the caller may not call is offered from its declaration, locked by the action it requires.
			const step = stepNamed(list, link.method) ?? list.declared.find((declared) => declared.method === link.method);
			if (!step) {
				seenMethods.add(link.method);
				result.push(undeclaredStep(link, rel));
				continue;
			}
			seenMethods.add(step.method);
			const bound = link.params === undefined ? {} : link.params;
			result.push({
				...stepLink(step, bound, label, link.summary ?? step.description, step.kaname === true, link.invoke),
				rel,
				...(link.primary === undefined ? {} : { primary: link.primary }),
			});
		}
	}

	const matchesLabel = (domain: string): { matches: boolean; isRef: boolean } => {
		if (list.domains[domain]?.persistedAs === label) return { matches: true, isRef: false };
		if (list.concerns?.persisted?.[domain]?.label === label) return { matches: true, isRef: false };
		const ref = list.concerns?.references?.[domain];
		if (ref?.targetPersistedAs === label) return { matches: true, isRef: true };
		if (ref?.targetDomain && list.domains[ref.targetDomain]?.persistedAs === label) return { matches: true, isRef: true };
		return { matches: false, isRef: false };
	};

	for (const step of list.steps) {
		if (seenMethods.has(step.method)) continue;
		if (step.method === "GraphStepper-getIndividual" || step.method === "GraphStepper-getIndividualWithEdges") continue;

		const paramEntries = Object.entries(step.paramDomains);
		const bound: Record<string, unknown> = {};

		const hasLabelParam = paramEntries.some(([name, domain]) => name === "label" && (domain === "persisted-type" || domain === "string"));
		const hasIdParam = paramEntries.some(([name, domain]) => name === "id" && (domain === "record-id" || domain === "string"));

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

		if (Object.keys(bound).length === 0) continue;

		seenMethods.add(step.method);
		result.push(stepLink(step, bound, label, step.description, step.kaname === true && !anyRecord, undefined));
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
