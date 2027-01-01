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
import { isTestCase } from "@haibun/core/lib/domains/earl.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import {
	PARTIAL_READ_SAID,
	type TCriteriaRead,
	type TCriteriaVerdicts,
	type TRequirement,
	type TTaskReadRefusal,
	type TUnjudged,
} from "@haibun/core/lib/records/domains/task-state.js";
import { toldVerdict } from "@haibun/core/lib/records/derivations/task-state.js";
import { readCriteria, readTaskStates, type TTaskStatesPorts } from "@haibun/core/lib/records/pipelines/task-states.js";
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

/** The test requirements as one session reads them: the types whose records are requirements, the criteria read, and the records' terms. */
export type TRequirementsRead = { readonly types: readonly string[]; readonly read: TCriteriaRead; readonly terms: TEarlTerms; readonly facts: string };

const keyOf = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });

/** The test requirements of a store: the types whose records are requirements, and each requirement that is a criterion with its task
 *  states and verdict, each test case its targets name, with its verdict, and how many requirements conform to no test. */
export type TRequirementVerdicts = TCriteriaVerdicts & { readonly types: readonly string[]; readonly unjudged: readonly TUnjudged[] };

/** Why the derivation of `requirement` can't be stated: it isn't a record of a requirement type, or it conforms to no target. */
export const notRequirementSaid = (requirement: string, types: readonly string[]): string =>
	`${requirement} isn't a test requirement: only records of ${types.length === 0 ? "a type whose class is a subclass of earl:TestRequirement" : types.join(", ")} are. Open a record of one of them.`;
export const notCriterionSaid = (requirement: string): string =>
	`${requirement} conforms to no test, directly or through a requirement that is part of it, so no verdict is derived for it. State the test it conforms to with conformsTo.`;

/** Why a requirement is stale: its evidence stopped being valid at `outdated`, or what shows it, or a part of it, isn't current. */
const staleSaid = (outdated: string | undefined): string =>
	outdated === undefined ? "the assertion of a test beneath it isn't current" : `its latest evidence was valid until ${outdated}, and nothing has shown it since`;

/** The test requirements of a store, as `reasoner` derives them, with the derivations `held` for it. */
export class TestRequirements {
	constructor(
		private readonly reasoner: TReasoner,
		private readonly held?: THeldDerivations,
	) {}

	/** Returns the persisted types of `domains` whose records are test requirements, as the reasoner derives them from the ontology. */
	async requirementClasses(domains: Record<string, TRegisteredDomain>): Promise<string[]> {
		const basis = queryBasis(domains);
		const labels = Object.values(domains).flatMap(({ topology }) => (isPersisted(topology) ? [topology.persistedAs] : []));
		const members = labels.map((label) => patternText(pattern(memberOf(label), RDF.type, basis.iris.classIri(label))));
		const derived = await derivedOf(
			this.reasoner,
			[RULE_SET.owlRl],
			RULE_SET.requirementClassesQuery,
			[basis.axioms, basis.closure, ...members].join("\n"),
			"the requirement classes",
			this.held,
		);
		const requirements = new Set(derived.map(({ subject }) => subject.value));
		return labels.filter((label) => requirements.has(memberOf(label).value));
	}

	/** Reads the test requirements of the store `ports` reads, or the refusal of the read. */
	private async requirementsRead(ports: TTaskStatesPorts, records: TRecordNamespace): Promise<TRequirementsRead | TTaskReadRefusal> {
		const types = await this.requirementClasses(ports.domains);
		const read = await readCriteria(ports, types);
		if ("refused" in read) return read;
		const terms = await recordTermsOf(ports.domains, records);
		return { types, read, terms, facts: earlFacts(read, types, terms) };
	}

	/** Returns the test requirements of the store `ports` reads, each requirement that is a criterion with its relations, its task states where
	 *  its type states an actionStatus, and its verdict, or the refusal of either read. */
	async requirementVerdicts(ports: TTaskStatesPorts, records: TRecordNamespace): Promise<TRequirementVerdicts | TTaskReadRefusal> {
		const stated = await this.requirementsRead(ports, records);
		if ("refused" in stated) return stated;
		const { requirements, tests, unjudged } = await this.verdictsOf(stated);
		const states = await readTaskStates(
			ports,
			requirements.map(({ persistedAs, id }) => ({ persistedAs, id })),
		);
		if ("refused" in states) return states;
		const statesOf = new Map(states.tasks.map((task) => [keyOf(task), task]));
		const stateOf = (requirement: TRequirement): TRequirement => {
			const task = statesOf.get(keyOf(requirement));
			if (task === undefined) return requirement;
			const holds = [...new Set([...(task.inRead?.holds ?? []), ...(requirement.inRead?.holds ?? [])])];
			return { ...requirement, taskStates: task.states, ...(holds.length === 0 ? {} : { inRead: { holds } }) };
		};
		return { types: stated.types, requirements: requirements.map(stateOf), tests, unjudged };
	}

	/** Returns each requirement of `stated` that is a criterion, with its relations and its verdict, and each test case its targets name,
	 *  with its verdict, as the reasoner derives them under `src/rules/earl.n3`: the tests its targets name, the targets it conforms to, and
	 *  the criteria that are part of it and that it is part of. A requirement part of it that isn't a criterion is a gap its derivation names, and each that isn't one is counted. */
	async verdictsOf({ read, terms, facts }: Omit<TRequirementsRead, "types">): Promise<TCriteriaVerdicts & Pick<TRequirementVerdicts, "unjudged">> {
		const { verdicts, criteria } = earlVerdictsOf(await derivedOf(this.reasoner, REQUIREMENT_RULE_SETS, RULE_SET.earlQuery, facts, "the requirements' verdicts", this.held), terms);
		// A record the query states nothing of is told neither true nor false, and isn't stale.
		const verdictOf = (address: TIndividualAddress) => toldVerdict(verdicts.get(keyOf(address)) ?? { verdict: VERDICT.unknown, stale: false }, read.partial);
		const definedBy = Map.groupBy(read.definedBy, ({ object }) => keyOf(object));
		const held = new Set(read.tests.map(keyOf));
		// A test case the caller doesn't read, or the store doesn't hold, is stated by the target that names it alone.
		const testsOf = (target: TIndividualAddress): TIndividualAddress[] =>
			(isTestCase(target) ? [target] : (definedBy.get(keyOf(target)) ?? []).map(({ subject }) => subject)).filter((test) => held.has(keyOf(test)));
		const conforming = Map.groupBy(read.conformsTo, ({ subject }) => keyOf(subject));
		const isCriterion = (address: TIndividualAddress) => criteria.has(keyOf(address));
		const criterionEdges = read.partOf.filter(({ subject, object }) => isCriterion(subject) && isCriterion(object));
		const [parts, wholes] = [Map.groupBy(criterionEdges, ({ object }) => keyOf(object)), Map.groupBy(criterionEdges, ({ subject }) => keyOf(subject))];
		const once = (addresses: readonly TIndividualAddress[]) => [...new Map(addresses.map((address) => [keyOf(address), address])).values()];
		const requirements = read.requirements.filter(isCriterion).map((requirement): TRequirement => {
			const targets = (conforming.get(keyOf(requirement)) ?? []).map(({ object }) => object);
			return {
				...requirement,
				tests: once(targets.flatMap(testsOf)),
				targets: once(targets),
				parts: once((parts.get(keyOf(requirement)) ?? []).map(({ subject }) => subject)),
				wholes: once((wholes.get(keyOf(requirement)) ?? []).map(({ object }) => object)),
				...verdictOf(requirement),
			};
		});
		const named = new Set(requirements.flatMap(({ tests }) => tests.map(keyOf)));
		const tests = read.tests
			.filter((test) => named.has(keyOf(test)))
			.map(({ persistedAs, id, name, kind, latest }) => ({
				persistedAs,
				id,
				name,
				kind,
				...verdictOf({ persistedAs, id }),
				...(latest === undefined ? {} : { latest: { generatedBy: latest.generatedBy, invalidation: latest.invalidation } }),
			}));
		const beside = Map.groupBy(
			read.requirements.filter((requirement) => !isCriterion(requirement)),
			({ persistedAs, actionStatus = "" }) => `${persistedAs} ${actionStatus}`,
		);
		const unjudged = [...beside.values()].map((held): TUnjudged => {
			const { persistedAs, actionStatus } = itemAt(held, 0);
			return { persistedAs, ...(actionStatus === undefined ? {} : { actionStatus }), count: held.length };
		});
		return { requirements, tests, unjudged };
	}

	/** Returns the derivation of the verdict of `requirement`, as the reasoner's proof of it states it: its verdict, the facts its proof read,
	 *  the statements it derived, and the gaps beneath it where it isn't proved; or the refusal of the read. Throws where it isn't a requirement
	 *  or a criterion. */
	async requirementDerivation(ports: TTaskStatesPorts, records: TRecordNamespace, requirement: TIndividualAddress): Promise<TDerivation | TTaskReadRefusal> {
		const stated = await this.requirementsRead(ports, records);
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
		const sources = [...REQUIREMENT_RULE_SETS.map(this.reasoner.rules), facts].join("\n");
		const text = await derive(this.reasoner, sources, [...told, gaps].join("\n"), true, {}, "a requirement's derivation reads only its own facts");
		const proof = proofOf(text);
		const given = (term: { value: string }) => proof.gives.some(({ subject, predicate }) => subject.equals(individual) && predicate.value === term.value);
		if (!given(EARL_TERM.criterion)) throw new Error(notCriterionSaid(key));
		const derivedVerdict = valueAt(
			earlVerdictsOf(
				proof.gives.filter(({ subject }) => subject.equals(individual)),
				terms,
			).verdicts,
			key,
			"the verdict of a criterion its proof states",
		);
		const { verdict, stale, inRead } = toldVerdict(derivedVerdict, read.partial);
		const gapsOf = proof.gives.filter(({ predicate }) => predicate.equals(EARL_TERM.gap)).map(({ subject }) => terms.recordAt(subject));
		const named = [...new Set(gapsOf.flatMap((record) => (record === undefined ? [] : [curieOf({ label: record.persistedAs, id: record.id })])))];
		const { assumptions, derived } = proofFrames([{ proof, terms }], { persistedAs: requirement.persistedAs, id: requirement.id });
		const frames = [...assumptions, ...derived];
		const causes = [
			...(verdict === VERDICT.proved || named.length === 0 ? [] : [`${named.join(", ")}, part of ${key}, ${named.length === 1 ? "isn't" : "aren't"} told true`]),
			...(inRead === undefined ? [] : [PARTIAL_READ_SAID]),
			...(stale ? [staleSaid(read.requirements.find((one) => keyOf(one) === key)?.outdated)] : []),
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
}
