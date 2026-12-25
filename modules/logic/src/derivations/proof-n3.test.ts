/** What the N3 of a proof states where its reader doesn't read a premise, where a recorded line doesn't parse, and where a statement holds a value term. */
import { describe, expect, it } from "vitest";
import { formatRecordName, SEQ_PATH_FIELD, SeqPathSchema, type TSeqPath } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { RECORDED_STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { EARL, LOG, MATH, NAMESPACE, RDF, RDFS, XHV } from "@haibun/core/lib/domains/vocabularies.js";
import { EXPR, type TStatementAst } from "@haibun/core/lib/steps/domains/statement-ast.js";
import { READING } from "@haibun/core/lib/steps/domains/stepper.js";
import { quadsOf } from "./n3.js";
import { ProofN3, type TProofRecords } from "./proof-n3.js";

const ACTUALITY = "1-1";
const idAt = (...path: number[]) => formatRecordName({ actuality: ACTUALITY, path });
const ROOT = idAt(0, 1, 1);
const HIDDEN = idAt(0, 1, 1, 2);
const CONJUNCTION = "Test-and";

const record = (id: string, called: string, stated: Partial<TSeqPath> = {}): TSeqPath =>
	SeqPathSchema.parse({
		id,
		stepText: `line of ${id}`,
		called,
		verdict: VERDICT.proved,
		actionStatus: RECORDED_STATUS.completed,
		level: "info",
		actualityLevel: "step",
		actuality: ACTUALITY,
		generatedAtTime: "2026-12-25T00:00:00Z",
		recordedAtTime: "2026-12-25T00:00:00Z",
		performedBy: "did:example:a",
		accessLevel: "private",
		...stated,
	});
const NODE = record(ROOT, CONJUNCTION, { [SEQ_PATH_FIELD.premises]: "[1,2]" });
const PREMISES = [record(idAt(0, 1, 1, 1), "Test-call"), record(HIDDEN, "Test-call")];

const SAID: TStatementAst = { functor: "Test-call", args: [], options: [] };
const proofOf = (records: readonly TSeqPath[], statement: TProofRecords["statement"] = () => SAID): string =>
	new ProofN3({
		records: new Map(records.map((one) => [one.id, one])),
		address: (id) => `https://a.example/records/seqpath/${id}`,
		readingOf: (called) => (called === CONJUNCTION ? READING.allOf : undefined),
		statement,
	}).text(ROOT);
const rules = (n3: string) => quadsOf(n3).filter(({ predicate }) => predicate.value === LOG.implies);
const outcomes = (n3: string) =>
	quadsOf(n3).flatMap(({ graph, subject, predicate, object }) => (graph.termType === "DefaultGraph" && predicate.value === EARL.outcome ? [[subject.value, object.value]] : []));

describe("a proof as N3", () => {
	it("states the outcome of a node as a rule over the premises its reader reads", () => {
		const n3 = proofOf([NODE, ...PREMISES]);
		expect(rules(n3)).toHaveLength(1);
		expect(outcomes(n3).map(([result]) => result)).toEqual(PREMISES.map(({ id }) => `https://a.example/records/seqpath/${id}#result`));
	});

	it("states the outcome as a fact without naming a premise its reader doesn't read", () => {
		const n3 = proofOf([NODE, ...PREMISES.slice(0, 1)]);
		expect(n3).not.toContain(HIDDEN);
		expect(rules(n3)).toEqual([]);
		expect(outcomes(n3)).toContainEqual([`https://a.example/records/seqpath/${ROOT}#result`, `${NAMESPACE.earl}${EARL_OUTCOME.passed}`]);
	});

	it("states why a line's statement isn't typed where this process doesn't parse it", () => {
		const unparsed = "no step matches the line";
		const comments = quadsOf(proofOf([record(ROOT, "Test-call")], () => ({ unparsed }))).filter(({ predicate }) => predicate.value === RDFS.comment);
		expect(comments.map(({ object }) => object.value)).toEqual([unparsed]);
	});

	it("states a value term as the list of its N3 math builtin or the next link relation and its operands", () => {
		const args: TStatementAst["args"] = [
			{ name: "sum", expr: { kind: EXPR.arithmetic, operator: "sum", left: { kind: EXPR.term, text: "bound" }, right: { kind: EXPR.literal, text: "2" } } },
			{ name: "after", expr: { kind: EXPR.next, value: { kind: EXPR.term, text: "phase" } } },
		];
		const firsts = quadsOf(proofOf([record(ROOT, "Test-call")], () => ({ ...SAID, args }))).flatMap(({ predicate, object }) =>
			predicate.value === RDF.first ? [object.value] : [],
		);
		expect(firsts).toEqual(expect.arrayContaining([MATH.sum, XHV.next, "bound", "2", "phase"]));
	});
});
