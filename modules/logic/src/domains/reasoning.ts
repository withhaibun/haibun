/**
 * The reasoner's declarations: the built-ins and terms of the haibun namespace that N3 rules name, what a reasoning session
 * returns, and a proof. EYE runs the rules on the same swipl-wasm runtime as the step program. Every graph is open
 * but a graph its type declares complete, which the rules read as one formula, so scoped negation (`log:notIncludes`) over
 * it is a closed check.
 */
import * as z from "zod";
import { CountedFields, MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import type { AccessLevel, TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { IndividualAddressSchema } from "@haibun/core/lib/domains/references.js";
import { ClaimProductsSchema } from "@haibun/core/lib/records/domains/claim.js";
import { ClaimWitnessSchema, DisjointnessWitnessSchema } from "@haibun/core/lib/records/domains/axioms.js";
import type { NamedNode, Quad, Term } from "@rdfjs/types";
import type { TFact } from "./logic.js";
import { HAIBUN_URN } from "@haibun/core/lib/domains/vocabularies.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The namespace of the built-ins and terms that haibun's N3 rules name. */
export const REASONER_NAMESPACE = HAIBUN_URN.namespace;
/** The built-ins a rule calls, by name: `(subject predicate) h:read object` reads the store through a read effect, and
 *  `(kind argument …) h:effect outcome` performs one of haibun's effects of a proof, whose request is the list. */
export const REASONER_BUILTIN = { read: `${REASONER_NAMESPACE}read`, effect: `${REASONER_NAMESPACE}effect` } as const;
/** The rule sets the logic module holds as N3 files, each read by its name: goals over producer rules and their query, what a
 *  caller reaches over the same rules and its query, the step graph's lint and its query, a permission's containment and its query, the rules of OWL 2 RL a query of members reads, the
 *  query of the disjoint classes an individual is entailed a member of, waypoints' proofs, the verdicts of test requirements and their
 *  query, the query of the types whose records are test requirements, and what the features reach of the concerns and its query. */
export const RULE_SET = {
	goals: "goals",
	goalsQuery: "goals-query",
	reachable: "reachable",
	reachableQuery: "reachable-query",
	lint: "lint",
	lintQuery: "lint-query",
	containment: "containment",
	containmentQuery: "containment-query",
	owlRl: "owl-rl",
	disjointnessQuery: "disjointness-query",
	waypoints: "waypoints",
	earl: "earl",
	earlQuery: "earl-query",
	requirementClassesQuery: "requirement-classes-query",
	wholeFeature: "whole-feature",
	wholeFeatureQuery: "whole-feature-query",
} as const;
export type TRuleSet = (typeof RULE_SET)[keyof typeof RULE_SET];
/** A rule set a reasoning reads: one of the logic module's by its name, or another module's N3 file by its URL. */
export type TRuleSource = TRuleSet | URL;
/** `<class> h:complete { … }` states a complete graph's contents as one formula. Only a graph its type declares complete is stated so. */
export const COMPLETE_GRAPH = `${REASONER_NAMESPACE}complete`;
/** A value a session passes to the host or the host returns: an IRI or a literal, a string, a number, or a list of values. */
export type TReasonerValue = Term | string | number | readonly TReasonerValue[];
/** The effect a session needs: a read of the facts of a subject and a predicate, each an IRI, or one of haibun's effects of a
 *  proof, whose request is a list that names its kind first. */
type TReasonerRead = { need: "read"; subject: NamedNode; predicate: NamedNode };
type TReasonerEffect = { need: "effect"; request: readonly TReasonerValue[] };
/** How a session step ended: the effect it needs, or the N3 text of what the query derived. */
export type TReasonerState = TReasonerRead | TReasonerEffect | { derived: string };
/** What a session needs, as a refusal names it: the predicate and the subject of a read, or the kind of an effect. */
export const neededBy = (state: TReasonerRead | TReasonerEffect): string =>
	state.need === "read" ? `a read of ${state.predicate.value} of ${state.subject.value}` : `the effect ${JSON.stringify(state.request[0])}`;
/** What a reasoning reads: the logic module's rule sets it reads, its own N3 rules and facts, the query that selects what it
 *  returns, and the types whose complete graphs its rules close over. */
export type TReasoning = { ruleSets: readonly TRuleSource[]; rules: string; query: string; closedOver: readonly string[] };
/** The records of a type a reasoning reads at most. A read stops there and states that it stopped, so a graph read in part
 *  stays open and a claim its records don't prove stays unknown. */
export const REASONING_READ_CEILING = MAX_PAGE_ROWS;
/** A type's records as a reasoning reads them: their facts, and whether the read stopped at `REASONING_READ_CEILING`. */
export type TTypeRead = { facts: TFact[]; truncated: boolean };
/** A graph the rules close over that is open to the reader: its type holds records at a level the reader doesn't read, or reads in part, or
 *  the read of them stopped at its ceiling. */
export type TOpenGraph = { graph: string; accessLevel: AccessLevel } | { graph: string; readCeiling: number };
/** A step of a proof: what it gives, as the triples of its formula, and how. An inference rests on the steps its evidence
 *  names and applies its rule; an extraction reads its formula from a source. A rule's formula isn't a triple, so a step
 *  that gives a rule gives an empty list of triples. */
export type TProofStep = { step: Term; kind: TProofKind; gives: Quad[]; evidence: Term[]; rule?: Term; source?: Term };
/** The kinds of a proof's steps. */
export const PROOF_KIND = { proof: "proof", inference: "inference", extraction: "extraction" } as const;
export type TProofKind = (typeof PROOF_KIND)[keyof typeof PROOF_KIND];
/** A proof: what it concludes, each of its steps, and the N3 EYE wrote of it in the N3 proof vocabulary, which a record keeps. */
export type TProof = { gives: Quad[]; steps: TProofStep[]; lists: Readonly<Record<string, Term[]>>; text: string };
/** An explained reasoning: the proof of what its query selects, and the graphs its rules close over that are open to the reader,
 *  so a claim the proof doesn't give is unknown because of them. */
export type TExplained = { proof: TProof; open: TOpenGraph[] };

/** The namespace of the classes a query's rules name for the parts of its class expression. */
export const QUERY_NAMESPACE = `${REASONER_NAMESPACE}query#`;
/** The domain of a class expression, which `individuals of` reads. */
export const DOMAIN_CLASS_EXPRESSION = "class-expression";
/** The domain of the members a query entails. */
export const DOMAIN_ENTAILED_MEMBERS = "entailed-members";
/** The domain of a claim's products: how it ended, and the witness of a subsumption the ontology doesn't entail. */
export const DOMAIN_CLAIM = "claim";
/** The members a class expression entails, each by its address, and how many there are. A member the records don't entail may exist. */
const EntailedMembersSchema = z.object({ members: z.array(IndividualAddressSchema), ...CountedFields });

/** A class expression's domain without the refusal its stepper adds, which reads the expression against the ontology. */
export const classExpressionDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [DOMAIN_CLASS_EXPRESSION],
	schema: z.string().min(1),
	written: true,
	description:
		"A class expression in Manchester syntax: a named class, and, or, {property} some {class}, {property} value {Type:id}, inverse {property}, and a nominal {Type:id, …}",
});
/** A background by its name, whose steps' contracts a feature's claim chains, and the claim: a statement of a declared relation
 *  over the variables the background's steps set. */
export const DOMAIN_CLAIMED_FEATURE = "claimed-feature";
export const DOMAIN_CONTRACT_CLAIM = "contract-claim";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_CLASS_EXPRESSION]: string;
		[DOMAIN_CLAIMED_FEATURE]: string;
		[DOMAIN_CONTRACT_CLAIM]: string;
	}
}
export const reasoningDomainDefinitions: TDomainDefinition[] = [
	declareDomain({ selectors: [DOMAIN_CLAIMED_FEATURE], schema: z.string().min(1), written: true, description: "A background by its name, whose steps' contracts a claim chains" }),
	declareDomain({
		selectors: [DOMAIN_CONTRACT_CLAIM],
		schema: z.string().min(1),
		written: true,
		description: "A statement of a declared relation over the variables a background's steps set, as relation(variable, …), with ¬ before a negation",
	}),
	declareDomain({
		selectors: [DOMAIN_CLAIM],
		schema: ClaimProductsSchema.extend({ witness: z.union([ClaimWitnessSchema, DisjointnessWitnessSchema]).optional() }),
		description:
			"The result of checking a claim: the kind of reasoning used, what was checked, the verdict, and the proof where the claim holds or the example that shows why it doesn't",
	}),
	declareDomain({
		selectors: [DOMAIN_ENTAILED_MEMBERS],
		schema: EntailedMembersSchema,
		list: listOf(EntailedMembersSchema, "members"),
		description: "The records a class expression entails as its members. Others may exist that the records don't entail.",
	}),
];

/** A rule set and its query as clauses of the engine that runs haibun.pl: the Prolog EYE's translation wrote, in a module of their own. */
export type TTranslation = { module: string; clauses: string };

/** The N3 built-ins that translated clauses call, which the package exports from its source folder. */
export const N3_BUILTINS_SOURCE = "@haibun/logic/n3-builtins.pl";
