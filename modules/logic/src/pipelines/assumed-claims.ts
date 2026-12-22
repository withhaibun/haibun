/**
 * The claims about the records a step whose products are assumed wrote, checked against the ontology under the rules of OWL 2 RL
 * one type at a time, so a step that writes many records of a type reads the type once. Each check runs on the engine, over the
 * clauses translated once from those rules and its query, and asserts the ontology's facts as the basis holds them, so a call reads
 * the rules and the ontology once instead of again on every step. A record whose facts make it a member of two classes the
 * ontology states disjoint is refuted with the axioms of its contradiction, and each other record holds. A record that shares a
 * value of an inverse functional property with a record the store holds is that record, with the proof of the value they share.
 * What a check found is proved again through the reasoner, whose proof its check records.
 */
import { DataFactory } from "n3";
import type { Quad } from "@rdfjs/types";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { declaredFieldIri } from "@haibun/core/lib/domains/hypermedia.js";
import { EVIDENCE_EDGE, isPersisted, type THypermediaTopology } from "@haibun/core/lib/domains/resources.js";
import { OWL, RDF } from "@haibun/core/lib/domains/vocabularies.js";
import { registeredVocabularies } from "@haibun/core/lib/domains/vocabulary-registry.js";
import { ClaimProductsSchema, type TAssumedClaim } from "@haibun/core/lib/records/domains/claim.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { RULE_SET } from "../domains/reasoning.js";
import { quadsText } from "../derivations/n3.js";
import { instanceChecked, REFUTED_BY, type TClaimScope } from "./claims.js";
import { membershipRefuted, queryBasis } from "./members.js";
import { factsOfRecord, readerOf, recordsHoldingValues } from "./reads.js";
import { explain } from "./reason.js";
import type { TTranslatedCheck } from "./translated.js";
import { ASSUMED_CHECK, CLAIM_CHECK, CLAIM_CHECK_IRIS, checkN3, type TClaimCheck, type TField, type TStatementVerdict } from "@haibun/core/lib/steps/domains/contract.js";
import { checksIn, type TCheckProof } from "./contract-checks.js";
import type { TAssumedClaims } from "@haibun/core/lib/actuality/ports.js";
import type { TProof } from "../domains/reasoning.js";
import { recordPremisesOf } from "../derivations/proof.js";

/** The query that selects each pair of individuals the rules entail are one individual. */
const SAME_AS_QUERY = `{ ?x <${OWL.sameAs}> ?y } => { ?x <${OWL.sameAs}> ?y } .`;

/** Returns the reasoner's proof of `query` over the ontology and `facts`, which the check of what a claim found records. */
const proofOf = (scope: TClaimScope, facts: string, query: string): Promise<TProof> =>
	explain(scope.reasoner, scope.store, scope.domains, scope.records, { ruleSets: [RULE_SET.owlRl], rules: facts, query, closedOver: [] }).then(({ proof }) => proof);

/** Returns what an instance check of `expression` concludes of the record `subject` names, as an assumed claim of `test`. */
async function claimOf(scope: TClaimScope, subject: TRecordName, expression: string, test: string): Promise<TAssumedClaim> {
	const { verdict, proof } = ClaimProductsSchema.parse((await instanceChecked(scope, { persistedAs: subject.label, id: subject.id }, expression)).products).claim;
	return { subject, test, verdict, proof };
}

/** Returns the facts of the records of each of `labels`, as the records' terms state them, and the types whose reads stopped at the
 *  reasoning's ceiling. */
async function factsOf(scope: TClaimScope, labels: readonly string[]): Promise<{ facts: string[]; truncated: string[] }> {
	const terms = await queryBasis(scope.domains).termsOf(scope.records);
	const reads = await Promise.all(labels.map(async (label) => ({ label, ...(await readerOf(scope.store).records(label)) })));
	return { facts: reads.map(({ label, facts }) => quadsText(terms.statements(label, facts))), truncated: reads.flatMap(({ label, truncated }) => (truncated ? [label] : [])) };
}

/** Returns the records of `written` the query selects as subjects, by their curies. */
async function selected(scope: TClaimScope, derived: readonly Quad[], written: readonly TRecordName[]): Promise<Set<string>> {
	const terms = await queryBasis(scope.domains).termsOf(scope.records);
	const held = new Set(written.map(curieOf));
	return new Set(
		derived.flatMap(({ subject }) => {
			const record = terms.recordAt(subject);
			const curie = record === undefined ? undefined : curieOf({ label: record.persistedAs, id: record.id });
			return curie !== undefined && held.has(curie) ? [curie] : [];
		}),
	);
}

/** Returns the claim that each record of `written`, all of the type `label`, is consistent with the ontology: refuted where the
 *  rules entail it a member of two disjoint classes, unknown where the read of its type stopped at the reasoning's ceiling, and
 *  holds otherwise. */
async function consistency(scope: TClaimScope, label: string, written: readonly TRecordName[], claimChecks: TTranslatedCheck): Promise<TAssumedClaims> {
	const test = `the ${label} is consistent with the ontology`;
	const basis = queryBasis(scope.domains);
	const terms = await basis.termsOf(scope.records);
	const { facts, truncated } = await factsOf(scope, [label]);
	// Each record written is a member of its type, though it states a field of the type's only in its id.
	const members = written.map((subject) => DataFactory.quad(terms.individualAt(curieOf(subject)), DataFactory.namedNode(RDF.type), terms.classIri(label)));
	const records = [...facts, quadsText(members)].join("\n");
	const query = scope.reasoner.rules(RULE_SET.disjointnessQuery);
	const clashing = await selected(scope, await claimChecks(scope.reasoner.rules(RULE_SET.owlRl), query, records, basis.ontologyFacts), written);
	const claims = await Promise.all(
		written.map(async (subject): Promise<TAssumedClaim> => {
			if (clashing.has(curieOf(subject))) {
				const refuting = await membershipRefuted(scope.reasoner, scope.store, scope.domains, scope.records, { persistedAs: label, id: subject.id }, label);
				if (refuting === undefined)
					throw new Error(
						`the rules entail that the ${label} ${subject.id} is a member of two disjoint classes, but the disjointness query returned no disjointness for it. Check the disjointness query.`,
					);
				return { subject, test, verdict: VERDICT.refuted, proof: `${REFUTED_BY} ${refuting.axioms.join(", ")}` };
			}
			if (truncated.length > 0)
				return {
					subject,
					test,
					verdict: VERDICT.unknown,
					proof: `the reasoner read only as many ${label} records as its limit allows, so a contradiction among the records it didn't read can't be ruled out`,
				};
			return {
				subject,
				test,
				verdict: VERDICT.proved,
				proof: `from the ontology and the ${label} records read, the rules of OWL 2 RL don't derive that the ${label} is a member of two disjoint classes`,
			};
		}),
	);
	return {
		claims,
		// Only a clash reads the reasoner's proof of the query, since each other claim states that nothing of it was derived.
		checks:
			clashing.size === 0
				? []
				: [checkN3(CLAIM_CHECK.consistency, premisesText(terms, await proofOf(scope, [basis.axioms, basis.closure, records].join("\n"), query)), scope.records)],
	};
}

/** Returns the fields of `topology` whose declared IRI is one of `iris`. */
const fieldsWithIris = (topology: THypermediaTopology, iris: ReadonlySet<string>): string[] =>
	[...Object.keys(topology.properties), ...Object.keys(topology.edges === undefined ? {} : topology.edges)].filter((field) => iris.has(declaredFieldIri(topology, field)));

/** Returns the IRIs of the inverse functional properties: each field a type's key names as one its records don't share, and each
 *  property a registered vocabulary states inverse functional. */
function inverseFunctionalIris(scope: TClaimScope): Set<string> {
	const keyed = Object.values(scope.domains).flatMap(({ topology }) =>
		isPersisted(topology)
			? (topology.keys === undefined ? [] : topology.keys).flatMap((key) => ("inverseFunctional" in key ? [declaredFieldIri(topology, key.inverseFunctional)] : []))
			: [],
	);
	return new Set([...keyed, ...registeredVocabularies().flatMap(({ inverseFunctional }) => inverseFunctional)]);
}

/** Returns the claim that a record of `written`, all of the type `label`, is each record of the store the rules entail is the same
 *  individual through an inverse functional property. The records it is the same as are read by value: the claim reads the written
 *  records' own values of the type's inverse functional properties in one read keyed by the names the step wrote them under, and only
 *  the records of the types that state one of those values,
 *  read by the store's record query over the value where the type compares that field, so a type's other records never enter the proof.
 *  Returns an empty list for a type that doesn't declare such a property. */
async function identities(scope: TClaimScope, label: string, written: readonly TRecordName[], claimChecks: TTranslatedCheck): Promise<TAssumedClaims> {
	const inverseFunctional = inverseFunctionalIris(scope);
	const persisted = Object.values(scope.domains).flatMap(({ topology }) => (isPersisted(topology) ? [topology] : []));
	const own = persisted.find(({ persistedAs }) => persistedAs === label);
	const ownFields = own === undefined ? [] : fieldsWithIris(own, inverseFunctional);
	if (own === undefined || ownFields.length === 0) return { claims: [], checks: [] };
	const keys = new Set(ownFields.map((field) => declaredFieldIri(own, field)));
	// U-DECISION: a record of what actuality did, such as a step's record or a message it logged, isn't a feature's data, so the claim
	// doesn't read those types. Only a type with outside identities (`OutsideIdentityPart`) states `sameAs`, so the claim reads those types alone, and a type
	// without them is never read for an identity.
	const sharing = persisted.filter((topology) => topology.observesActuality !== true && fieldsWithIris(topology, keys).length > 0);
	const basis = queryBasis(scope.domains);
	const terms = await basis.termsOf(scope.records);
	const reader = readerOf(scope.store);
	// The written records are read once, keyed by the names the step wrote them under, and each own field's facts are those records'
	// facts under the field's name. A read per written record makes the store read the record and the type's edges again for
	// every record the step wrote, and the store runs them one at a time, so every other statement of the write waits behind them.
	// Each value is held under the IRI the type declares for the field that states it, then the records of each type that states one of
	// those properties: a type is read by the values of the property its own field states, by value through the store's record query
	// over the column that field holds, so its other records never enter the proof.
	const namedFacts = await reader.named(written);
	const ownValues = ownFields.map((field) => {
		const facts = namedFacts.filter(({ predicate }) => predicate === field);
		return { iri: declaredFieldIri(own, field), facts, values: [...new Set(facts.map(({ object }) => String(object)))] };
	});
	const writtenFacts = ownValues.flatMap(({ facts }) => facts);
	const declarations = readDeclarationsOf(scope.domains);
	const stated = (
		await Promise.all(
			sharing.map((topology) =>
				Promise.all(
					fieldsWithIris(topology, keys).map(async (field) => {
						const iri = declaredFieldIri(topology, field);
						const values = ownValues.find((held) => held.iri === iri)?.values ?? [];
						const records = await recordsHoldingValues(scope.store, declarations, topology.persistedAs, field, values);
						return records.map((record) => factsOfRecord(topology.persistedAs, record));
					}),
				),
			),
		)
	).flat(3);
	const writtenIds = new Set(written.map(({ id }) => id));
	const others = stated.filter(({ subject, namedGraph }) => !(writtenIds.has(subject) && namedGraph === label));
	const records = [...Map.groupBy([...writtenFacts, ...others], ({ namedGraph }) => namedGraph)].map(([graph, facts]) => quadsText(terms.statements(graph, facts))).join("\n");
	const held = new Set(written.map(curieOf));
	const pairs = (await claimChecks(scope.reasoner.rules(RULE_SET.owlRl), SAME_AS_QUERY, records, basis.ontologyFacts))
		.flatMap(({ subject, object }) => {
			const [one, other] = [terms.recordAt(subject), terms.recordAt(DataFactory.namedNode(object.value))];
			if (one === undefined || other === undefined || subject.equals(object)) return [];
			const record = { label: one.persistedAs, id: one.id };
			return held.has(curieOf(record)) ? [{ record, same: { label: other.persistedAs, id: other.id } }] : [];
		})
		// Each written record's identities by the individual it is the same as, so its claims don't depend on the order the clauses derived them.
		.sort((one, other) => `${one.same.label} ${one.same.id}`.localeCompare(`${other.same.label} ${other.same.id}`));
	const claims = await Promise.all(pairs.map(({ record, same }) => claimOf(scope, record, `{${curieOf(same)}}`, `the ${record.label} is the ${same.label} ${same.id}`)));
	return {
		claims,
		// Only an identity reads the reasoner's proof of the pairs, since each other record shares no value the rules read.
		checks:
			pairs.length === 0
				? []
				: [checkN3(CLAIM_CHECK.identity, premisesText(terms, await proofOf(scope, [basis.axioms, basis.closure, records].join("\n"), SAME_AS_QUERY)), scope.records)],
	};
}

/** The check of `anchor_current` over a stored record (`anchorCurrentCheck`), reading its passages through the edges `quoting`. */
export type TAnchorCheck = (record: TRecordName, quoting: readonly TField[]) => Promise<Pick<TStatementVerdict, "verdict" | "decidedBy"> & { readonly facts: string }>;

/** Returns the claim that each record of `written` that cites passages as evidence of its values quotes their Bodies as they read:
 *  the passages its writer anchored state the digest of the Bodies it read, so a Body edited while the step ran leaves the claim
 *  unproved. A record that doesn't cite a passage doesn't make the claim. The records are read once, one read of each type. */
async function passageClaims(scope: TClaimScope, check: TAnchorCheck, written: readonly TRecordName[]): Promise<TAssumedClaims> {
	const fields = await readerOf(scope.store).named(written);
	const cites = new Set(fields.flatMap(({ subject, predicate, namedGraph }) => (predicate === EVIDENCE_EDGE.rel ? [curieOf({ label: namedGraph, id: subject })] : [])));
	const checked = await Promise.all(
		written
			.filter((record) => cites.has(curieOf(record)))
			.map(async (subject) => {
				const { verdict, decidedBy, facts } = await check(subject, [{ persistedAs: subject.label, key: EVIDENCE_EDGE.rel }]);
				if (verdict === VERDICT.contradiction) throw new Error(`the check of the ${subject.label} ${subject.id}'s passages doesn't state a claim's verdict`);
				const claim: TAssumedClaim = { subject, test: `the ${subject.label}'s passages quote their Bodies as they read`, verdict, proof: decidedBy };
				return { claim, check: checkN3(ASSUMED_CHECK, facts, scope.records) };
			}),
	);
	return { claims: checked.map(({ claim }) => claim), checks: checked.map(({ check: read }) => read) };
}

/** Returns the claims about the records `written` names: each record's consistency with the ontology, each record of the store it
 *  is the same individual as, and, for a record that cites passages, that its passages quote their Bodies as they read. */
export async function assumedClaims(scope: TClaimScope, written: readonly TRecordName[], anchor: TAnchorCheck, claimChecks: TTranslatedCheck): Promise<TAssumedClaims> {
	const byType = Map.groupBy(written, ({ label }) => label);
	const [typed, passages] = await Promise.all([
		Promise.all([...byType].flatMap(([label, records]) => [consistency(scope, label, records, claimChecks), identities(scope, label, records, claimChecks)])),
		passageClaims(scope, anchor, written),
	]);
	const claimed = [...typed, passages];
	return { claims: claimed.flatMap(({ claims }) => claims), checks: claimed.flatMap(({ checks }) => checks) };
}

/** Returns the facts of records a claim's proof read, as N3, by the records `terms` names, which the claim's check holds. */
const premisesText = (terms: Awaited<ReturnType<ReturnType<typeof queryBasis>["termsOf"]>>, proof: TProof): string =>
	quadsText(recordPremisesOf(proof, (subject) => terms.recordAt(DataFactory.namedNode(subject.value)) !== undefined));

/** The query of each check of a claim proved under the ontology, which a why view runs again over the premises the check holds. */
const CLAIM_QUERIES: Record<TClaimCheck, (scope: TClaimScope) => string> = {
	[CLAIM_CHECK.identity]: () => SAME_AS_QUERY,
	[CLAIM_CHECK.consistency]: (scope) => scope.reasoner.rules(RULE_SET.disjointnessQuery),
};

/** Returns EYE's proof of each claim check of `checks`, the N3 an assumed step's record holds: the check's query proved again under
 *  the rules of OWL 2 RL from the ontology and the premises the check holds, so the why view frames what the claim's proof read. */
export function claimProofs(scope: TClaimScope, checks: string): Promise<TCheckProof[]> {
	const basis = queryBasis(scope.domains);
	return Promise.all(
		checksIn(checks).flatMap(({ check, facts, records }) => {
			const claim = CLAIM_CHECK_IRIS.get(check);
			if (claim === undefined) return [];
			const reasoning = { ruleSets: [RULE_SET.owlRl], rules: [basis.axioms, basis.closure, facts].join("\n"), query: CLAIM_QUERIES[claim](scope), closedOver: [] };
			return [explain(scope.reasoner, scope.store, scope.domains, records, reasoning).then(({ proof }) => ({ proof, records }))];
		}),
	);
}
