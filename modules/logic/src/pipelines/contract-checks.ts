/**
 * The check of a call against statements of its step's contract, over one rule set generated from the relations of every contract
 * as the steps load. The rule set and its query are translated into the engine's clauses once, on the first check. A check reads
 * from the store each record a call's value refers to, and each record an edge the contract states complete reaches from one it
 * read, and selects the relation triples the clauses derive over the call's facts and those records. A statement holds where its
 * triple is derived. A negated statement holds where its triple isn't derived and the contract states complete each field its
 * relation's rules read and each record it names is held: the records read hold those fields in full, so the scope of the negation is
 * complete, and an id that names no record leaves it unknown. A statement that
 * doesn't hold is refuted where its negation's triple is derived, and unknown otherwise. A check returns the facts it read, which the
 * step's record holds, and EYE proves what the query selects over them when a why view requests the check's proof.
 */
import type { TProver } from "@haibun/core/lib/actuality/ports.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { DataFactory } from "n3";
import { RECORD_PREFIX, type TRecordNamespace, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { CHECK_READ, CHECK_RECORDS, CLAIM_CHECK_IRIS, type TRelation, type TStatement, type TStatementVerdict } from "@haibun/core/lib/steps/domains/contract.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { namesStoredRecord } from "@haibun/core/lib/steps/pipelines/named-records.js";
import { statementSentence } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import {
	callFacts,
	callTriple,
	fieldPredicate,
	referencedRecords,
	relationPredicate,
	relationReads,
	relationsQuery,
	statedRecords,
	tripleKey,
} from "../derivations/contract-terms.js";
import { patternText, quadsOf, quadsText } from "../derivations/n3.js";
import { recordTermsOf } from "./record-terms.js";
import { proofOf } from "../derivations/proof.js";
import { proofFrames, type TProofFrames } from "../derivations/proof-frames.js";
import type { TProof } from "../domains/reasoning.js";
import type { TLogicEngine, TReasoner } from "../ports.js";
import { derive } from "./reason.js";
import { translatedChecks } from "./translated.js";
import { LogicStore } from "./reads.js";

/** What a check states the call's facts derive, or don't. */
export const DERIVE = "the call's facts derive";
const DONT_DERIVE = "the call's facts don't derive";

/** Why a check leaves a statement about `name` unknown where the instance doesn't hold the record for the caller. */
export const unheldSaid = ({ label, id }: TRecordName): string => `the instance doesn't hold the ${label} "${id}" for the caller`;

/** The rules of every relation of `relations`, as one N3 rule set. */
const rulesOf = (relations: readonly TRelation[]): string => relations.map((relation) => relation.rules).join("\n");

/** Returns the check of a call's statements over the rules of `relations`, which every contract's statements name. */
export function contractChecks(relations: readonly TRelation[], reasoner: TReasoner, engine: TLogicEngine): TProver["checkContract"] {
	const rules = rulesOf(relations);
	const query = relationsQuery(relations);
	const check = translatedChecks(reasoner, engine);
	const predicates = new Set(relations.map((relation) => relationPredicate(relation).value));
	const reads = relationReads(relations);
	return async (world, { statements, complete }, call) => {
		const terms = await recordTermsOf(world.domains, world.runtime.records);
		const triples = statements.map((statement) => ({ statement, triple: callTriple(call, statement, terms) }));
		const held = new Set(complete.map((field) => fieldPredicate(world.domains, field)));
		const read = await new LogicStore(world.shared.getStore()).namedRecords(world.domains, referencedRecords(call, statements), complete);
		const facts = callFacts(call, read, terms);
		const derived = await check(rules, query, facts);
		// The quads of a list state its items through rdf:first and rdf:rest; a relation's triple is a quad of its predicate.
		const selected = new Set(derived.filter(({ predicate }) => predicates.has(predicate.value)).map(({ subject, predicate }) => tripleKey(subject, predicate, derived)));
		const heldRecords = new Set(read.map(({ name }) => curieOf(name)));
		const judged = (statement: TStatement, holds: boolean, text: string): Pick<TStatementVerdict, "verdict" | "decidedBy" | "unheld"> => {
			if (!statement.negated) return holds ? { verdict: VERDICT.proved, decidedBy: `${DERIVE} ${text}` } : { verdict: VERDICT.unknown, decidedBy: `${DONT_DERIVE} ${text}` };
			if (holds) return { verdict: VERDICT.refuted, decidedBy: `${DERIVE} ${text}` };
			const readBy = reads.get(statement.relation.name);
			if (readBy === undefined) throw new Error(`a contract's statement uses the relation ${statement.relation.name}, which no stepper declares`);
			const unheld = statedRecords(call, statement).find((name) => namesStoredRecord(world.domains, name) && !heldRecords.has(curieOf(name)));
			if (unheld !== undefined) return { verdict: VERDICT.unknown, decidedBy: `${DONT_DERIVE} ${text}, and ${unheldSaid(unheld)}`, unheld };
			const open = [...readBy].filter((predicate) => !held.has(predicate));
			return open.length === 0
				? { verdict: VERDICT.proved, decidedBy: `${DONT_DERIVE} ${text}, over ${[...readBy].join(", ")}, which the contract states complete` }
				: { verdict: VERDICT.unknown, decidedBy: `${DONT_DERIVE} ${text}, and the contract doesn't state ${open.join(", ")} complete` };
		};
		const verdicts = triples.map(
			({ statement, triple }): TStatementVerdict => ({
				statement,
				sentence: statementSentence(statement),
				...judged(statement, selected.has(tripleKey(triple.subject, triple.predicate, derived)), patternText(triple)),
			}),
		);
		return { verdicts, facts };
	};
}

/** EYE's proof of a check a step's record holds, with the namespace its terms name the instance's records under. */
export type TCheckProof = { readonly proof: TProof; readonly records: TRecordNamespace };

/** Returns the frames of the proofs of the checks of the step whose record `step` names, each proof's records named under the namespace its
 *  check states, so a step's record reads the same after the instance's origin changes. */
export const checkFrames = async (
	domains: Readonly<Record<string, TRegisteredDomain>>,
	proofs: readonly TCheckProof[],
	step: Parameters<typeof proofFrames>[1],
): Promise<TProofFrames> => proofFrames(await Promise.all(proofs.map(async ({ proof, records }) => ({ proof, terms: await recordTermsOf(domains, records) }))), step);

/** Returns EYE's proof of each check whose facts `checks` states as N3, in the order it states them, over the rules of `relations`. */
export function contractProofs(relations: readonly TRelation[], reasoner: TReasoner, checks: string): Promise<TCheckProof[]> {
	const rules = rulesOf(relations);
	// A claim proved under the ontology is proved again under its rules (`claimProofs`), so a contract's proof reads the other checks.
	const read = checksIn(checks).filter(({ check }) => !CLAIM_CHECK_IRIS.has(check));
	return Promise.all(
		read.map(async ({ facts, records }) => ({
			proof: proofOf(await derive(reasoner, `${rules}\n${facts}`, relationsQuery(relations), true, {}, "a why view reads the facts a contract's check read")),
			records,
		})),
	);
}

/** The refusal of a check that doesn't state the namespace its facts name records under, so its facts can't be read as facts of records. */
export const checkRecordsRefusal = (check: string): string =>
	`the check ${check} of the step's record doesn't state the namespace its facts name records under, so the records its proof read can't be found. Call the step again, which records the check with its namespace.`;

/** Returns each check `checks` states as N3, by the IRI of its check, with the facts it read as N3 of their own and the namespace they
 *  name the instance's records under. */
export function checksIn(checks: string): { check: string; facts: string; records: TRecordNamespace }[] {
	const quads = quadsOf(checks);
	const stated = quads.filter(({ graph }) => graph.termType === "DefaultGraph");
	return stated.flatMap(({ subject, predicate, object }) => {
		if (predicate.value !== CHECK_READ) return [];
		const namespace = stated.find((quad) => quad.subject.equals(subject) && quad.predicate.value === CHECK_RECORDS)?.object.value;
		if (namespace === undefined) throw new Error(checkRecordsRefusal(subject.value));
		const facts = quadsText(quads.filter((quad) => quad.graph.equals(object)).map((quad) => DataFactory.quad(quad.subject, quad.predicate, quad.object)));
		return [{ check: subject.value, facts, records: { prefix: RECORD_PREFIX, namespace } }];
	});
}
