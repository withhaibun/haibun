/**
 * The facts of test requirements, which `src/rules/earl.n3` reads, and the verdicts its query's quads state. Each requirement, target and
 * test case is named by its record's IRI and stated in EARL, Dublin Core and schema.org terms: a requirement a member of its class, which
 * is a subclass of earl:TestRequirement, with the target it conforms to and the requirement it is part of; a test case a member of
 * earl:TestCase, with the file that defines it and its latest assertion's result and outcome.
 */
import type { Quad, Term } from "@rdfjs/types";
import { DCTERMS, EARL, NAMESPACE, RDF, RDFS, SCHEMA } from "@haibun/core/lib/domains/vocabularies.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { belnapVerdict, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import type { TCriteriaEdge, TCriteriaRead } from "@haibun/core/lib/records/domains/task-state.js";
import { REASONER_NAMESPACE } from "../domains/reasoning.js";
import { literalOf, pattern, patternText, termIn, type TN3Pattern, type TRecordTerms } from "./n3.js";

const h = termIn(REASONER_NAMESPACE);
/** The terms of a requirement's derivation, as `src/rules/earl.n3` names them: a criterion, the truth values it is told, its staleness, a
 *  gap, and a part. */
export const EARL_TERM = { criterion: h("criterion"), hasTrue: h("hasTrue"), hasFalse: h("hasFalse"), stale: h("stale"), gap: h("gap"), partOf: h("partOf") };
const yes = literalOf(true);

/** The terms the facts read: each record's individual and each type's class. */
export type TEarlTerms = Pick<TRecordTerms, "individualAt" | "classIri" | "recordAt">;

/** The individual of the record at `address`. */
export const individualOf = (terms: TEarlTerms, { persistedAs, id }: TIndividualAddress) => terms.individualAt(curieOf({ label: persistedAs, id }));

/** Returns the facts of `read` as N3, with each type of `types`, the requirement types, a subclass of earl:TestRequirement. */
export function earlFacts(read: TCriteriaRead, types: readonly string[], terms: TEarlTerms): string {
	const at = (address: TIndividualAddress) => individualOf(terms, address);
	const edges = (stated: readonly TCriteriaEdge[], predicate: string): TN3Pattern[] => stated.map(({ subject, object }) => pattern(at(subject), predicate, at(object)));
	const tests = read.tests.flatMap((test): TN3Pattern[] => {
		const latest = test.latest;
		if (latest === undefined) return [pattern(at(test), RDF.type, EARL.TestCase)];
		const assertion = at({ persistedAs: EARL_LABEL.assertion, id: latest.assertion });
		const result = at({ persistedAs: EARL_LABEL.testResult, id: latest.result });
		return [
			pattern(at(test), RDF.type, EARL.TestCase),
			pattern(assertion, EARL.test, at(test)),
			pattern(assertion, EARL.result, result),
			pattern(result, EARL.outcome, `${NAMESPACE.earl}${latest.outcome}`),
			...(latest.invalidation !== null ? [pattern(assertion, EARL_TERM.stale, yes)] : []),
		];
	});
	return [
		...types.map((type) => pattern(terms.classIri(type), RDFS.subClassOf, EARL.TestRequirement)),
		...read.requirements.map((requirement) => pattern(at(requirement), RDF.type, terms.classIri(requirement.persistedAs))),
		...read.requirements.flatMap((requirement) => (requirement.outdated === undefined ? [] : [pattern(at(requirement), EARL_TERM.stale, yes)])),
		...edges(read.conformsTo, DCTERMS.conformsTo),
		...edges(read.partOf, SCHEMA.isPartOf),
		...edges(read.definedBy, RDFS.isDefinedBy),
		...tests,
	]
		.map(patternText)
		.join("\n");
}

/** A record's verdict as the query states it: its verdict, from the truth values it is told, and whether it is stale. */
export type TEarlVerdict = { readonly verdict: TVerdict; readonly stale: boolean };

/** Returns the verdict of each record the query's quads state, by the record's CURIE, and the CURIEs of the criteria among them. */
export function earlVerdictsOf(quads: readonly Quad[], terms: TEarlTerms): { verdicts: ReadonlyMap<string, TEarlVerdict>; criteria: ReadonlySet<string> } {
	const told = new Map<string, Set<string>>();
	const keyOf = (term: Term): string => {
		const record = terms.recordAt(term);
		if (record === undefined) throw new Error(`the requirements' query states ${term.value}, which isn't a record's IRI. Check the query of src/rules/earl-query.n3.`);
		return curieOf({ label: record.persistedAs, id: record.id });
	};
	for (const { subject, predicate } of quads) {
		const key = keyOf(subject);
		told.set(key, new Set([...(told.get(key) ?? []), predicate.value]));
	}
	const verdicts = new Map(
		[...told].map(
			([key, held]) => [key, { verdict: belnapVerdict(held.has(EARL_TERM.hasTrue.value), held.has(EARL_TERM.hasFalse.value)), stale: held.has(EARL_TERM.stale.value) }] as const,
		),
	);
	return { verdicts, criteria: new Set([...told].flatMap(([key, held]) => (held.has(EARL_TERM.criterion.value) ? [key] : []))) };
}
