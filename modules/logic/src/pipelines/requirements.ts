/**
 * Test requirements as the reasoner derives them, in two sessions. The first reads the ontology as OWL 2 and the rules of OWL 2 RL, with a
 * member that stands for any record of each persisted type, and returns the types whose records are members of earl:TestRequirement:
 * each whose class is a subclass of it, directly or through other classes. It reads the declarations alone, so a registry holds its result
 * until its steps change. The second reads the records of those types, their edges and the latest assertions of their tests, which the
 * criteria read returns, under `src/rules/earl.n3`, and returns each criterion with its verdict. An explained session of the second
 * states the proof of one requirement's verdict.
 */
import { DataFactory } from "n3";
import { isPersisted, type TRecordNamespace, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { RDF } from "@haibun/core/lib/domains/vocabularies.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import type { TCriteriaRead, TCriteriaVerdicts, TRequirement, TTaskReadRefusal } from "@haibun/core/lib/records/domains/task-state.js";
import { readCriteria, type TTaskStatesPorts } from "@haibun/core/lib/records/pipelines/task-states.js";
import { QUERY_NAMESPACE, RULE_SET } from "../domains/reasoning.js";
import { DerivationSchema, type TDerivation } from "../domains/logic.js";
import { EARL_TERM, earlFacts, earlVerdictsOf, individualOf, type TEarlTerms } from "../derivations/earl-rules.js";
import { pattern, patternText, ruleText } from "../derivations/n3.js";
import { proofOf } from "../derivations/proof.js";
import { proofFrames } from "../derivations/proof-frames.js";
import { BETWEEN_FRAMES } from "@haibun/core/lib/records/derivations/axioms.js";
import type { TReasoner } from "../ports.js";
import { queryBasis } from "./members.js";
import { recordTermsOf } from "./record-terms.js";
import { derivedOf, type THeldDerivations } from "./held-derivations.js";
import { derive } from "./reason.js";

/** The rule sets the verdicts of test requirements read: the rules of OWL 2 RL, by which a requirement is a member of earl:TestRequirement,
 *  and the requirements' own. */
const REQUIREMENT_RULE_SETS = [RULE_SET.owlRl, RULE_SET.earl];

/** The member that stands for any record of the type `label` in the first session. */
const memberOf = (label: string) => DataFactory.namedNode(`${QUERY_NAMESPACE}type/${encodeURIComponent(label)}`);

/** Returns the persisted types of `domains` whose records are test requirements, as the reasoner derives them from the ontology. */
export async function requirementClasses(reasoner: TReasoner, domains: Record<string, TRegisteredDomain>, held?: THeldDerivations): Promise<string[]> {
	const basis = queryBasis(domains);
	const labels = Object.values(domains).flatMap(({ topology }) => (isPersisted(topology) ? [topology.persistedAs] : []));
	const members = labels.map((label) => patternText(pattern(memberOf(label), RDF.type, basis.iris.classIri(label))));
	const derived = await derivedOf(
		reasoner,
		[RULE_SET.owlRl],
		RULE_SET.requirementClassesQuery,
		[basis.axioms, basis.closure, ...members].join("\n"),
		"the requirement classes",
		held,
	);
	const requirements = new Set(derived.map(({ subject }) => subject.value));
	return labels.filter((label) => requirements.has(memberOf(label).value));
}

/** The test requirements as one session reads them: the types whose records are requirements, the criteria read, and the records' terms. */
export type TRequirementsRead = { readonly types: readonly string[]; readonly read: TCriteriaRead; readonly terms: TEarlTerms; readonly facts: string };

/** Reads the test requirements of the store `ports` reads, or the refusal of the read. */
async function requirementsRead(
	reasoner: TReasoner,
	ports: TTaskStatesPorts,
	records: TRecordNamespace,
	held: THeldDerivations | undefined,
): Promise<TRequirementsRead | TTaskReadRefusal> {
	const types = await requirementClasses(reasoner, ports.domains, held);
	const read = await readCriteria(ports, types);
	if ("refused" in read) return read;
	const terms = await recordTermsOf(ports.domains, records);
	return { types, read, terms, facts: earlFacts(read, types, terms) };
}

const keyOf = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });

/** Returns each requirement that is a criterion, with its parts and its verdict, and each test case that is a part of one, with its
 *  verdict, or the refusal of the read. */
export async function requirementVerdicts(
	reasoner: TReasoner,
	ports: TTaskStatesPorts,
	records: TRecordNamespace,
	held?: THeldDerivations,
): Promise<TCriteriaVerdicts | TTaskReadRefusal> {
	const stated = await requirementsRead(reasoner, ports, records, held);
	return "refused" in stated ? stated : await verdictsOf(reasoner, stated, held);
}

/** Returns each requirement of `stated` that is a criterion, with its parts and its verdict, and each test case that is a part of one,
 *  with its verdict, as the reasoner derives them under `src/rules/earl.n3`. A requirement's parts are the tests its targets name and
 *  each criterion that is part of it; a requirement part of it that isn't a criterion is a gap its derivation names. */
export async function verdictsOf(reasoner: TReasoner, { read, terms, facts }: Omit<TRequirementsRead, "types">, held?: THeldDerivations): Promise<TCriteriaVerdicts> {
	const { verdicts, criteria } = earlVerdictsOf(await derivedOf(reasoner, REQUIREMENT_RULE_SETS, RULE_SET.earlQuery, facts, "the requirements' verdicts", held), terms);
	// A record the query states nothing of is told neither true nor false, and isn't stale.
	const verdictOf = (address: TIndividualAddress) => verdicts.get(keyOf(address)) ?? { verdict: VERDICT.unknown, stale: false };
	const definedBy = Map.groupBy(read.definedBy, ({ object }) => keyOf(object));
	const testsOf = (target: TIndividualAddress): TIndividualAddress[] =>
		target.persistedAs === EARL_LABEL.testCase ? [target] : (definedBy.get(keyOf(target)) ?? []).map(({ subject }) => subject);
	const conforming = Map.groupBy(read.conformsTo, ({ subject }) => keyOf(subject));
	const parts = Map.groupBy(read.partOf, ({ object }) => keyOf(object));
	const requirements = read.requirements
		.filter((requirement) => criteria.has(keyOf(requirement)))
		.map((requirement): TRequirement => {
			const named = [
				...(conforming.get(keyOf(requirement)) ?? []).flatMap(({ object }) => testsOf(object)),
				...(parts.get(keyOf(requirement)) ?? []).flatMap(({ subject }) => (criteria.has(keyOf(subject)) ? [subject] : [])),
			];
			return { ...requirement, parts: [...new Map(named.map((part) => [keyOf(part), part])).values()], ...verdictOf(requirement) };
		});
	const partKeys = new Set(requirements.flatMap(({ parts: named }) => named.map(keyOf)));
	const tests = read.tests
		.filter((test) => partKeys.has(keyOf(test)))
		.map(({ persistedAs, id, name, kind }) => ({ persistedAs, id, name, kind, ...verdictOf({ persistedAs, id }) }));
	return { requirements, tests };
}

/** Why the derivation of `requirement` can't be stated: it isn't a record of a requirement type, or it conforms to no target. */
export const notRequirementSaid = (requirement: string, types: readonly string[]): string =>
	`${requirement} isn't a test requirement: only records of ${types.length === 0 ? "a type whose class is a subclass of earl:TestRequirement" : types.join(", ")} are. Open a record of one of them.`;
export const notCriterionSaid = (requirement: string): string =>
	`${requirement} conforms to no test, directly or through a requirement that is part of it, so no verdict is derived for it. State the test it conforms to with conformsTo.`;

/** Returns the derivation of the verdict of `requirement`, as the reasoner's proof of it states it: its verdict, the facts its proof read,
 *  the statements it derived, and the gaps beneath it where it isn't proved; or the refusal of the read. Throws where it isn't a requirement
 *  or a criterion. */
export async function requirementDerivation(
	reasoner: TReasoner,
	ports: TTaskStatesPorts,
	records: TRecordNamespace,
	requirement: TIndividualAddress,
	held?: THeldDerivations,
): Promise<TDerivation | TTaskReadRefusal> {
	const stated = await requirementsRead(reasoner, ports, records, held);
	if ("refused" in stated) return stated;
	const { types, read, terms, facts } = stated;
	const key = keyOf(requirement);
	if (!read.requirements.some((one) => keyOf(one) === key)) throw new Error(notRequirementSaid(key, types));
	const individual = individualOf(terms, requirement);
	const told = [EARL_TERM.criterion, EARL_TERM.hasTrue, EARL_TERM.hasFalse, EARL_TERM.stale].map((term) =>
		ruleText([pattern(individual, term, "?v")], [pattern(individual, term, "?v")]),
	);
	const gaps = ruleText(
		[pattern("?g", EARL_TERM.gap, "?v"), pattern("?g", EARL_TERM.partOf, individual)],
		[pattern("?g", EARL_TERM.gap, "?v"), pattern("?g", EARL_TERM.partOf, individual)],
	);
	const sources = [...REQUIREMENT_RULE_SETS.map(reasoner.rules), facts].join("\n");
	const text = await derive(reasoner, sources, [...told, gaps].join("\n"), true, {}, "a requirement's derivation reads only its own facts");
	const proof = proofOf(text);
	const given = (term: { value: string }) => proof.gives.some(({ subject, predicate }) => subject.equals(individual) && predicate.value === term.value);
	if (!given(EARL_TERM.criterion)) throw new Error(notCriterionSaid(key));
	const { verdict, stale } = valueAt(
		earlVerdictsOf(
			proof.gives.filter(({ subject }) => subject.equals(individual)),
			terms,
		).verdicts,
		key,
		"the verdict of a criterion its proof states",
	);
	const gapsOf = proof.gives.filter(({ predicate }) => predicate.equals(EARL_TERM.gap)).map(({ subject }) => terms.recordAt(subject));
	const named = [...new Set(gapsOf.flatMap((record) => (record === undefined ? [] : [curieOf({ label: record.persistedAs, id: record.id })])))];
	const { assumptions, derived } = proofFrames([proof], { persistedAs: requirement.persistedAs, id: requirement.id }, terms);
	const frames = [...assumptions, ...derived];
	const causes = [
		...(verdict === VERDICT.proved || named.length === 0 ? [] : [`${named.join(", ")}, part of ${key}, ${named.length === 1 ? "isn't" : "aren't"} told true`]),
		...(stale ? ["an invalidation flags the assertion of a test beneath it"] : []),
	];
	return DerivationSchema.parse({
		text: frames.map(({ manchester }) => manchester).join(BETWEEN_FRAMES),
		summary: { classes: 0, properties: 0, individuals: frames.length },
		frames,
		verdict,
		calls: [],
		...(causes.length === 0 ? {} : { reason: causes.join(", and ") }),
	});
}
