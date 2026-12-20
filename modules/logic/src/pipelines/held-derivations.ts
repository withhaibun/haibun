/**
 * What the reasoner derived for a registry: a session's result held by the text it read, for the registry's version, so a session over
 * the same facts and rules returns its result again until the registry's steps change.
 */
import type { Quad } from "@rdfjs/types";
import type { StepRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { TRuleSet } from "../domains/reasoning.js";
import { quadsOf } from "../derivations/n3.js";
import type { TReasoner } from "../ports.js";
import { derive } from "./reason.js";

/** The most sessions a registry's version holds the results of, the oldest dropped first. */
const MAX_HELD_DERIVATIONS = 64;
/** What the sessions of a registry derived, by the text each read, for the registry's version: the declarations are fixed between
 *  changes of its steps, which STEPS_CHANGED marks, so a session over the same facts derives the same again. */
export type THeldDerivations = Map<string, Promise<Quad[]>>;
const heldByRegistry = new WeakMap<Pick<StepRegistry, "version">, { version: number; derived: THeldDerivations }>();

/** The derivations a registry holds for its current version, emptied as its version changes. */
export function heldDerivations(registry: Pick<StepRegistry, "version">): THeldDerivations {
	const held = heldByRegistry.get(registry);
	if (held !== undefined && held.version === registry.version) return held.derived;
	const derived: THeldDerivations = new Map();
	heldByRegistry.set(registry, { version: registry.version, derived });
	return derived;
}

/** Returns what a session of the reasoner derives of `facts` under the rule sets `rules` and the query `query`, as quads, where it reads
 *  only its own facts; a registry's held derivations return a session's result again for the same text. */
export function derivedOf(reasoner: TReasoner, rules: readonly TRuleSet[], query: TRuleSet, facts: string, what: string, held?: THeldDerivations): Promise<Quad[]> {
	const key = `${rules.join(" ")} ${query}\n${facts}`;
	const found = held?.get(key);
	if (found !== undefined) return found;
	const deriving = derive(reasoner, [...rules.map(reasoner.rules), facts].join("\n"), reasoner.rules(query), false, {}, `${what} reads only its own facts`).then(quadsOf);
	if (held === undefined) return deriving;
	held.set(key, deriving);
	deriving.catch(() => held.delete(key));
	const [oldest] = held.keys();
	if (held.size > MAX_HELD_DERIVATIONS && oldest !== undefined) held.delete(oldest);
	return deriving;
}
