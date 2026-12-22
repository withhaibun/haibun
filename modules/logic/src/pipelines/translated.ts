/**
 * Checks on the engine that runs haibun.pl, over the clauses EYE's translation generated from N3 rule sets. A rule set and its query
 * are translated when a check first reads them on an engine, and their clauses load into that engine once, in a module named by the
 * digest of their text. A check asserts its facts in that module, reads the triples the query selects, and retracts the facts. Facts its
 * caller holds, such as an ontology's, pass as the engine's terms, and the module keeps them between checks.
 */
import type { Quad } from "@rdfjs/types";
import { LOG } from "@haibun/core/lib/domains/vocabularies.js";
import { sha256 } from "@haibun/core/lib/domains/digest.js";
import { quadsOf } from "../derivations/n3.js";
import { factTermOf } from "../domains/prolog-terms.js";
import type { TLogicEngine, TReasoner } from "../ports.js";

/** The length of the digest prefix that names a translation's module. */
const MODULE_DIGEST = 16;
/** The facts a module holds between the checks of a caller that holds none. */
const NONE_HELD: readonly string[] = [];
/** The clauses modules each engine holds, by the digest that names one. A digest names a module consulted into one runtime, so an
 *  engine that never loaded it reads nothing through it; each engine of the process translates and loads its own clauses. */
const loaded = new WeakMap<TLogicEngine, Map<string, Promise<string>>>();

/** Returns the modules `engine` holds its translated clauses in, making the map where the engine checks for the first time. */
const modulesOf = (engine: TLogicEngine): Map<string, Promise<string>> => {
	const held = loaded.get(engine);
	if (held !== undefined) return held;
	const made = new Map<string, Promise<string>>();
	loaded.set(engine, made);
	return made;
};

/** Returns the fact/3 terms of the ground triples of N3 text: each triple outside a formula, other than a rule. */
export const factsOf = (text: string): string[] =>
	quadsOf(text)
		.filter((quad) => quad.graph.termType === "DefaultGraph" && quad.predicate.value !== LOG.implies)
		.map((quad) => `fact(${factTermOf(quad.predicate)}, ${factTermOf(quad.subject)}, ${factTermOf(quad.object)})`);

/** A check over translated clauses: the rule set, its query, the facts it reads as N3, and the facts its caller holds already as the
 *  engine's terms, which the engine keeps while the caller's checks pass the same array. Returns the triples the query selects. */
export type TTranslatedCheck = (rules: string, query: string, facts: string, held?: readonly string[]) => Promise<Quad[]>;

/** Returns the checks over the clauses `reasoner` translates and `engine` loads. A rule set that doesn't translate rejects each of
 *  its checks with the rules the translation refused. */
export function translatedChecks(reasoner: Pick<TReasoner, "translate">, engine: TLogicEngine): TTranslatedCheck {
	const modules = modulesOf(engine);
	const moduleOf = (rules: string, query: string): Promise<string> => {
		const module = `n3_${sha256(`${rules}\n${query}`).slice(0, MODULE_DIGEST)}`;
		const held = modules.get(module);
		if (held !== undefined) return held;
		const loading = reasoner.translate(rules, query, module).then((translation) => {
			engine.load(translation);
			return module;
		});
		modules.set(module, loading);
		return loading;
	};
	return async (rules, query, facts, held = NONE_HELD) => quadsOf(engine.select(await moduleOf(rules, query), factsOf(facts), held));
}
