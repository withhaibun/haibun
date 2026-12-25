/**
 * The proof a step's record holds as typed N3, in EARL 1.0's terms. The step's record and each premise its verdict is judged by give an `earl:Assertion` that the
 * record's activity generated, whose `earl:test` is the step's statement and whose `earl:result` states the EARL outcome of its verdict. A statement is an
 * `earl:TestCase` that relates, by its functor's predicate, to the list of its arguments in its pattern's order, as a contract statement's triple relates its
 * arguments. An assertion states each binding its statement was proved under, which the records from it up state. A rule states a proved node's outcome from its premises by the node's reading, so a
 * reasoner derives it, and every other record's outcome is a fact.
 *
 * A reader reads the records it may read. A record states how many premises it has, so the outcome of a node with a premise the reader doesn't read is a fact without a rule, and neither the
 * record the reader reads nor the export names the premise.
 */
import { DataFactory, type NamedNode, type Quad } from "n3";
import * as z from "zod";
import { compareSeqPath, parseRecordName, SEQ_PATH_EDGE, SEQ_PATH_FIELD, SeqPathSchema } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { EARL_OUTCOME, OUTCOME_OF_VERDICT } from "@haibun/core/lib/domains/earl.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { COMPARISON_NAMESPACE, EARL, LOG, MATH, NAMESPACE, PREDICATE_NAMESPACE, PROOF_TERMS, PROV, RDF, RDFS, XHV } from "@haibun/core/lib/domains/vocabularies.js";
import { EXPR, type TExpr, type TStatementAst } from "@haibun/core/lib/steps/domains/statement-ast.js";
import { referencedIds } from "@haibun/core/lib/records/domains/unit.js";
import { READING, type TReading } from "@haibun/core/lib/steps/domains/stepper.js";
import { literalOf, pattern, patternText, quadsText, ruleText, type TN3List, type TN3Part, type TN3Pattern } from "./n3.js";

const { namedNode, literal, blankNode, quad } = DataFactory;

/** The predicate a statement's functor names. */
const predicateOf = (functor: string): NamedNode => namedNode(`${PREDICATE_NAMESPACE}${encodeURIComponent(functor)}`);
/** The IRI of an EARL outcome. */
const outcomeIri = (outcome: string): NamedNode => namedNode(`${NAMESPACE.earl}${outcome}`);
/** A variable that a rule binds to nothing, so a builtin reads the facts of the whole document. */
const DOCUMENT = "?scope";

// U-DECISION: a term and a literal argument both state their text, since a term's value is read as its node opens and the assertion's
// bindings state the values it read.
/** An argument as N3: a literal or a term as its text, a nested statement as the list of its predicate and its arguments, a list of
 *  statements as the list of each, a comparison as the list of its operator and its value, an arithmetic term as the list of its N3
 *  math builtin and its operands, and the value after a term as the list of the `next` link relation and the term. */
function exprPart(expr: TExpr): TN3Part {
	if (expr.kind === EXPR.literal || expr.kind === EXPR.term) return literal(expr.text);
	if (expr.kind === EXPR.statement) return { list: [predicateOf(expr.statement.functor), argumentsOf(expr.statement)] };
	if (expr.kind === EXPR.statements) return { list: expr.statements.map((one) => ({ list: [predicateOf(one.functor), argumentsOf(one)] })) };
	if (expr.kind === EXPR.arithmetic) return { list: [namedNode(MATH[expr.operator]), exprPart(expr.left), exprPart(expr.right)] };
	if (expr.kind === EXPR.next) return { list: [namedNode(XHV.next), exprPart(expr.value)] };
	return { list: [namedNode(`${COMPARISON_NAMESPACE}${expr.operator}`), exprPart(expr.value)] };
}

const argumentsOf = ({ args }: TStatementAst): TN3List => ({ list: args.map(({ expr }) => exprPart(expr)) });

const BindingsSchema = z.record(z.string(), z.union([z.string(), z.number()]));

/** Returns the path of the step whose record is `id`. */
function pathOf(id: string): readonly number[] {
	const name = parseRecordName(id);
	if (name === undefined) throw new Error(`${id} is a premise or a holder of a step's record, and its id doesn't state its place in an actuality`);
	return name.path;
}

/** A step's record as its proof reads it, with the ids of the records its verdict is judged by that its reader reads, in their order. */
export const ProofRecordSchema = SeqPathSchema.extend({
	[SEQ_PATH_EDGE.premises]: z
		.unknown()
		.optional()
		.transform((stated) => referencedIds(stated).sort((one, other) => compareSeqPath([...pathOf(one)], [...pathOf(other)]))),
});
export type TProofRecord = z.infer<typeof ProofRecordSchema>;

/** What the proof of a record reads: the records its reader reads, by id, the address of a record, the reading of the step a record states it called, and the statement
 *  of a recorded line, or why this process doesn't parse it. */
export type TProofRecords = {
	records: ReadonlyMap<string, TProofRecord>;
	address: (id: string) => string;
	readingOf: (called: string | undefined) => TReading | undefined;
	statement: (line: string) => TStatementAst | { unparsed: string };
};

/** The address of the individual `part` of the proof of the record at `address`. */
export const proofPartAddress = (address: string, part: "assertion" | "statement" | "result"): string => `${address}#${part}`;

export class ProofN3 {
	constructor(private readonly read: TProofRecords) {}

	/** The proof of the step whose record is `id`, as N3: the facts of its record and of each premise under it, then the typed statements, then the rules. */
	text(id: string): string {
		const records = this.reached(id);
		const statements = records.map((record) => ({ record, stated: this.read.statement(record[SEQ_PATH_FIELD.stepText]) }));
		const typed = statements.flatMap(({ record, stated }) =>
			"unparsed" in stated ? [] : [patternText(pattern(this.named(record, "statement"), predicateOf(stated.functor), argumentsOf(stated)))],
		);
		const rules = records.flatMap((record) => {
			const body = this.ruleBody(record);
			return body === undefined ? [] : [ruleText(body, [this.passed(record)])];
		});
		return [quadsText(statements.flatMap(({ record, stated }) => this.facts(record, "unparsed" in stated ? stated.unparsed : undefined))), ...typed, ...rules].join("\n");
	}

	/** The record `id` and each record under it that a verdict is judged by, each once, as its reader reads them. */
	private reached(id: string): TProofRecord[] {
		const record = this.read.records.get(id);
		return record === undefined ? [] : [record, ...record.premises.flatMap((premise) => this.reached(premise))];
	}

	/** The individual of a record's proof that `part` names, at the record's address. */
	private named(record: TProofRecord, part: Parameters<typeof proofPartAddress>[1]): NamedNode {
		return namedNode(proofPartAddress(this.read.address(record[SEQ_PATH_FIELD.id]), part));
	}

	/** The values a record's statement was proved under: those its record states, and those the records above it state, each as far up as its reader reads them. A value bound nearer the record
	 *  takes the place of one of the same name above it. */
	private boundIn({ bindings, isPartOf }: TProofRecord): Record<string, string | number> {
		const above = isPartOf === undefined ? undefined : this.read.records.get(isPartOf);
		return { ...(above === undefined ? {} : this.boundIn(above)), ...(bindings === undefined ? {} : BindingsSchema.parse(JSON.parse(bindings))) };
	}

	/** The pattern that states the statement of a record passed. */
	private passed(record: TProofRecord): TN3Pattern {
		return pattern(this.named(record, "result"), EARL.outcome, outcomeIri(EARL_OUTCOME.passed));
	}

	/** The facts of a record: its assertion with the values it was proved under, its statement's line, and its result, with the outcome where no rule states it. */
	private facts(record: TProofRecord, unparsed: string | undefined): Quad[] {
		const [assertion, statement, result] = [this.named(record, "assertion"), this.named(record, "statement"), this.named(record, "result")];
		const { verdict } = record;
		return [
			quad(assertion, namedNode(RDF.type), namedNode(EARL.Assertion)),
			quad(assertion, namedNode(PROV.wasGeneratedBy), namedNode(this.read.address(record[SEQ_PATH_FIELD.id]))),
			quad(assertion, namedNode(EARL.test), statement),
			quad(assertion, namedNode(EARL.result), result),
			...Object.entries(this.boundIn(record)).flatMap(([name, value]) => {
				const bound = blankNode();
				return [
					quad(assertion, namedNode(PROOF_TERMS.binding), bound),
					quad(bound, namedNode(PROOF_TERMS.argument), literal(name)),
					quad(bound, namedNode(RDF.value), literalOf(value)),
				];
			}),
			quad(statement, namedNode(RDF.type), namedNode(EARL.TestCase)),
			quad(statement, namedNode(RDFS.label), literal(record[SEQ_PATH_FIELD.stepText])),
			...(unparsed === undefined ? [] : [quad(statement, namedNode(RDFS.comment), literal(unparsed))]),
			quad(result, namedNode(RDF.type), namedNode(EARL.TestResult)),
			...(verdict === undefined || this.ruleBody(record) !== undefined ? [] : [quad(result, namedNode(EARL.outcome), outcomeIri(OUTCOME_OF_VERDICT[verdict]))]),
		];
	}

	/** The conditions from which a proved node's reading derives its outcome, or undefined where its outcome is a fact: a call, a verdict other than proved, a node whose
	 *  premise its reader doesn't read, and a reading of an unknown or of a refusal, which N3's builtins don't state. */
	private ruleBody(record: TProofRecord): TN3Pattern[] | undefined {
		const reading = this.read.readingOf(record[SEQ_PATH_FIELD.called]);
		const premises = record.premises.flatMap((id) => this.read.records.get(id) ?? []);
		if (reading === undefined || record.verdict !== VERDICT.proved || premises.length === 0 || premises.length !== record.premiseCount) return undefined;
		const all = premises.map((premise) => this.passed(premise));
		const notAll = [pattern(DOCUMENT, LOG.notIncludes, { formula: all })];
		const lastUnproved = premises.findLastIndex(({ verdict }) => verdict !== VERDICT.proved);
		switch (reading) {
			case READING.unknownWhether:
			case READING.refused:
				return undefined;
			case READING.notThat:
				return notAll;
			// An implication holds by its action where its condition holds, and its proof ends at the part that refuted its condition otherwise.
			case READING.ifThen:
				return lastUnproved === premises.length - 1 ? notAll : all;
			// The proof of an alternative ends the search, so the parts after the last one that isn't proved prove the node.
			case READING.anyOf:
			case READING.some:
				return all.slice(lastUnproved + 1);
			default:
				return all;
		}
	}
}
