import { describe, it, expect } from "vitest";
import { QuadGraphModel } from "./quad-graph-model.js";
import { subjectKey, type TQuad } from "../steps/domains/quad-types.js";
import { LinkRelations, TEXT_QUOTE_SELECTOR_LABEL, SPECIFIC_RESOURCE_LABEL, Access } from "../domains/resources.js";
import { itemAt } from "../domains/item-at.js";
import { isPersisted } from "../domains/domain-topology.js";
import { titledByOf } from "../domains/title-sources.js";
import { INVALIDATION_DOMAINS, INVALIDATION_EDGE, INVALIDATION_LABEL } from "../records/domains/invalidation.js";

const q = (subject: string, predicate: string, object: unknown, namedGraph: string, timestamp = 1): TQuad => ({
	accessLevel: Access.confidential,
	subject,
	predicate,
	object,
	namedGraph,
	timestamp,
});
/** Builds an edge quad. Its objectType holds the target's range and distinguishes a typed reference from a scalar property. */
const qe = (subject: string, predicate: string, object: string, objectType: string, namedGraph: string, timestamp = 1): TQuad => ({
	accessLevel: Access.confidential,
	subject,
	predicate,
	object,
	objectType,
	namedGraph,
	timestamp,
});
const noRels = (): undefined => undefined;
const noTitles = (): undefined => undefined;
const noOwned = (): ReadonlySet<string> => new Set();

describe("a field that holds the address of one of the instance's records", () => {
	const TARGET = { conversation: "https://harbour.example/records/conversation/tides", elsewhere: "https://harbour.example/rpc" };
	const fields = { invocationTarget: LinkRelations.INVOCATION_TARGET.rel, note: LinkRelations.DESCRIPTION.rel };
	const recordAt = (address: string) => (address === TARGET.conversation ? { label: "Conversation", id: "tides" } : undefined);
	const model = () => new QuadGraphModel(10, () => fields, noTitles, noOwned, recordAt);
	const ends = (m: QuadGraphModel) => m.quads.map(({ subject, object, objectType }) => [subject, object, objectType]);
	const stated = [
		q("p1", "invocationTarget", TARGET.conversation, "Permit"),
		q("p2", "invocationTarget", TARGET.elsewhere, "Permit"),
		q("p3", "note", TARGET.conversation, "Permit"),
	];
	const linked = [
		["p1", "tides", "Conversation"],
		["p2", TARGET.elsewhere, undefined],
		["p3", TARGET.conversation, undefined],
	];

	it("is a link to that record, and another address or a text that holds the address is a field's value", () => {
		const merged = model();
		merged.merge(stated);
		expect(ends(merged)).toEqual(linked);
		const read = model();
		read.extend({ quads: stated, clusters: [] });
		expect(ends(read)).toEqual(linked);
	});

	it("is one link where it arrives again", () => {
		const m = model();
		m.merge(stated);
		m.merge(stated);
		expect(ends(m)).toEqual(linked);
	});
});

describe("QuadGraphModel", () => {
	it("admits subjects under the per-type limit and clusters them", () => {
		const m = new QuadGraphModel(2, noRels, noTitles, noOwned);
		m.merge([q("a", "name", "A", "Letter"), q("b", "name", "B", "Letter")]);
		const c = m.clusters.find((c) => c.type === "Letter");
		expect(c?.sampledCount).toBe(2);
		expect(c?.sampledSubjects).toEqual(["a", "b"]);
		expect(c?.omittedCount).toBe(0);
		expect(m.quads).toHaveLength(2);
	});

	it("omits a new subject once its type is at its limit, counts it and drops its quad", () => {
		const m = new QuadGraphModel(1, noRels, noTitles, noOwned);
		m.merge([q("a", "name", "A", "Letter"), q("b", "name", "B", "Letter")]);
		const c = m.clusters.find((c) => c.type === "Letter");
		expect(c?.sampledCount).toBe(1);
		expect(c?.totalCount).toBe(2);
		expect(c?.omittedCount).toBe(1);
		expect(m.quads).toHaveLength(1);
	});

	it("labels a subject in each type's cluster that samples it, where the subject holds quads in more than one type's graph", () => {
		const m = new QuadGraphModel(2, noRels, noTitles, noOwned);
		m.merge([q("s", "name", "the assertion", "Assertion"), q("s", "name", "the step", "SeqPath")]);
		for (const type of ["Assertion", "SeqPath"]) {
			const c = m.clusters.find((c) => c.type === type);
			expect(c?.sampledSubjects, type).toEqual(["s"]);
			expect(typeof c?.displayLabels["s"], type).toBe("string");
		}
	});

	it("keeps a pinned subject's quad as an extra even when its type is at its limit", () => {
		const m = new QuadGraphModel(1, noRels, noTitles, noOwned);
		m.pin([subjectKey({ namedGraph: "Letter", subject: "b" })]);
		m.merge([q("a", "name", "A", "Letter"), q("b", "name", "B", "Letter")]);
		const c = m.clusters.find((c) => c.type === "Letter");
		expect(m.quads).toHaveLength(2); // b kept despite limit 1 (not dropped)
		expect(m.quads.some((x) => x.subject === "b")).toBe(true);
		expect(c?.omittedCount).toBe(0); // pinned, not omitted
		expect(typeof c?.displayLabels["b"]).toBe("string"); // and labelled
		m.merge([q("a", "name", "A", "Envelope"), q("b", "name", "B", "Envelope")]);
		expect(
			m.quads.filter(({ namedGraph }) => namedGraph === "Envelope").map(({ subject }) => subject),
			"a record of another type with its id isn't pinned",
		).toEqual(["a"]);
	});

	it("keeps the title a seeded snapshot gave a subject, and titles only what the seed left untitled", () => {
		// The view refetches only the visible types when a reader hides a type. That merge doesn't carry the Body quads that
		// store a record's text. A title computed from the remaining quads would replace a note's text with its seqPath.
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.extend({
			quads: [q("cmt-1", "seqPath", "0.1.2", "Note")],
			clusters: [{ type: "Note", totalCount: 1, sampledCount: 1, omittedCount: 0, sampledSubjects: ["cmt-1"], displayLabels: { "cmt-1": "what the note states" } }],
			site: "did:site:0",
		});
		m.merge([q("cmt-1", "seqPath", "0.1.2", "Note"), q("cmt-2", "seqPath", "0.1.3", "Note")]);
		const c = m.clusters.find((c) => c.type === "Note");
		expect(c?.displayLabels["cmt-1"]).toBe("what the note states");
		expect(typeof c?.displayLabels["cmt-2"]).toBe("string"); // the merge titles a subject the seed doesn't contain
	});

	it("keeps the count of the edges a sample leaves out of each record as a later part joins it", () => {
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		const part = (subject: string, omittedEdges: Record<string, number>) => ({
			quads: [q(subject, "name", subject, "T")],
			clusters: [{ type: "T", totalCount: 2, sampledCount: 1, omittedCount: 1, sampledSubjects: [subject], displayLabels: {}, omittedEdges }],
			site: "did:site:0",
		});
		m.extend(part("a", { a: 5 }));
		m.extend(part("b", { b: 3 }));
		expect(m.clusters[0]?.omittedEdges).toEqual({ a: 5, b: 3 });
	});

	it("dedups a scalar property by (namedGraph|subject|predicate) and replaces it in place", () => {
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.merge([q("a", "name", "A", "Letter", 1)]);
		m.merge([q("a", "name", "A2", "Letter", 2)]);
		expect(m.quads).toHaveLength(1);
		expect(itemAt(m.quads, 0).object).toBe("A2");
	});

	it("keeps every distinct edge object for one (subject,predicate) for multi-valued attribution (§7-2)", () => {
		// A federated union attributes a shared record to three principals. The merge keeps all three edges.
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.merge([
			qe("rec", "wasAttributedTo", "did:alpha", "Principal", "FieldReport"),
			qe("rec", "wasAttributedTo", "did:beta", "Principal", "FieldReport"),
			qe("rec", "wasAttributedTo", "did:gamma", "Principal", "FieldReport"),
		]);
		const attributions = m.quads.filter((x) => x.subject === "rec" && x.predicate === "wasAttributedTo").map((x) => x.object);
		expect(attributions).toEqual(["did:alpha", "did:beta", "did:gamma"]);
	});

	it("dedups an edge that arrives again with the same object, as it dedups a property quad", () => {
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.merge([qe("rec", "wasAttributedTo", "did:alpha", "Principal", "FieldReport", 1)]);
		m.merge([qe("rec", "wasAttributedTo", "did:alpha", "Principal", "FieldReport", 2)]);
		expect(m.quads.filter((x) => x.predicate === "wasAttributedTo")).toHaveLength(1);
	});

	it("replaces totalCount with the store's total", () => {
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.merge([q("a", "name", "A", "Letter")], { totalCounts: new Map([["Letter", 500]]) });
		const c = m.clusters.find((c) => c.type === "Letter");
		expect(c?.totalCount).toBe(500);
		expect(c?.sampledCount).toBe(1);
		expect(c?.omittedCount).toBe(499);
	});

	it("sets a display label for each touched subject", () => {
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.merge([q("a", "name", "A", "Letter")]);
		const c = m.clusters.find((c) => c.type === "Letter");
		expect(typeof c?.displayLabels["a"]).toBe("string");
	});

	// QuadGraphModel titles a type whose topology.displayLabel names a literal-ranged property by that property's value.
	// The server applies the same rule. The title isn't the id the store generated.
	it("titles a declared-label type by its property value, not its id (literal rel)", () => {
		const rels = (type: string) => (type === TEXT_QUOTE_SELECTOR_LABEL ? { exact: LinkRelations.EXACT.rel } : undefined);
		const titledBy = (type: string) => (type === TEXT_QUOTE_SELECTOR_LABEL ? { key: "exact", through: false } : undefined);
		const m = new QuadGraphModel(10, rels, titledBy, noOwned);
		m.merge([q("sel-uuid", "exact", "12.1.1 the exact passage", TEXT_QUOTE_SELECTOR_LABEL)]);
		const c = m.clusters.find((c) => c.type === TEXT_QUOTE_SELECTOR_LABEL);
		expect(c?.displayLabels["sel-uuid"]).toBe("12.1.1 the exact passage");
	});

	// A proxy titled by an edge such as oa:hasSelector takes its target's title. relabel groups every held quad by subject,
	// so it resolves the target's quads even when a merge doesn't touch the target.
	it("titles a proxy through its declared edge by its target's title", () => {
		const rels = (type: string) => (type === TEXT_QUOTE_SELECTOR_LABEL ? { exact: LinkRelations.EXACT.rel } : undefined);
		const titledBy = (type: string) =>
			type === TEXT_QUOTE_SELECTOR_LABEL ? { key: "exact", through: false } : type === SPECIFIC_RESOURCE_LABEL ? { key: "hasSelector", through: true } : undefined;
		const m = new QuadGraphModel(10, rels, titledBy, noOwned);
		m.merge([
			q("sel-uuid", "exact", "the located passage", TEXT_QUOTE_SELECTOR_LABEL),
			qe("sr-uuid", "hasSelector", "sel-uuid", TEXT_QUOTE_SELECTOR_LABEL, SPECIFIC_RESOURCE_LABEL),
		]);
		const c = m.clusters.find((c) => c.type === SPECIFIC_RESOURCE_LABEL);
		expect(c?.displayLabels["sr-uuid"]).toBe("the located passage");
	});

	it("titles an invalidation by the record it ended as current, as its type declares", () => {
		const declared = INVALIDATION_DOMAINS.map(({ topology }) => topology)
			.filter(isPersisted)
			.find(({ persistedAs }) => persistedAs === INVALIDATION_LABEL);
		const titledBy = (type: string) =>
			type === INVALIDATION_LABEL && declared !== undefined ? titledByOf(declared) : type === "Note" ? { key: "name", through: false } : undefined;
		const m = new QuadGraphModel(10, noRels, titledBy, noOwned);
		m.merge([q("n1", "name", "Shopping list", "Note"), qe("inv-uuid", INVALIDATION_EDGE.invalidated, "n1", "Note", INVALIDATION_LABEL)]);
		expect(m.clusters.find((c) => c.type === INVALIDATION_LABEL)?.displayLabels["inv-uuid"]).toBe("Shopping list");
	});

	// A declaration names an edge by its key, not its rel. Several of a type's edges can share a rel, and the quads carry the key.
	it("titles through an edge named by its key, along a chain, and ends a cycle", () => {
		const [DOCUMENT, PRESENTATION, VERDICT] = ["Document", "Presentation", "Verdict"];
		const titledBy = (type: string) =>
			({ [DOCUMENT]: { key: "type", through: false }, [PRESENTATION]: { key: "presentedDocument", through: true }, [VERDICT]: { key: "verifiedPresentation", through: true } })[
				type
			];
		const m = new QuadGraphModel(10, () => ({}), titledBy, noOwned);
		m.merge([
			q("doc", "type", "EmployeeRecord", DOCUMENT),
			qe("vp", "presentedDocument", "doc", DOCUMENT, PRESENTATION),
			qe("pv", "verifiedPresentation", "vp", PRESENTATION, VERDICT),
			qe("loop-a", "verifiedPresentation", "loop-b", VERDICT, VERDICT),
			qe("loop-b", "verifiedPresentation", "loop-a", VERDICT, VERDICT),
		]);
		const labelOf = (type: string, id: string) => m.clusters.find((c) => c.type === type)?.displayLabels[id];
		expect(labelOf(PRESENTATION, "vp")).toBe("EmployeeRecord");
		expect(labelOf(VERDICT, "pv"), "through the presentation to its document").toBe("EmployeeRecord");
		expect(labelOf(VERDICT, "loop-a"), "a cycle ends at a record already visited").toBeTypeOf("string");
	});

	it.each([
		["hasBody", "Body"],
		["hasBody", "Text"],
		["quotes", "Text"],
	])("titles a record by the text of the part it owns through %s, whatever the part's type %s is named", (edge, partType) => {
		const m = new QuadGraphModel(10, noRels, noTitles, (type) => new Set(type === "Memo" ? [edge] : []));
		m.merge([qe("memo-1", edge, "part-1", partType, "Memo"), q("part-1", LinkRelations.CONTENT.rel, "Remember the milk", partType), q("memo-1", "kind", "errand", "Memo")]);
		expect(m.clusters.find((c) => c.type === "Memo")?.displayLabels["memo-1"]).toContain("Remember the milk");
	});

	it("doesn't title a record by the text of a part it doesn't own", () => {
		const m = new QuadGraphModel(10, noRels, noTitles, noOwned);
		m.merge([qe("memo-1", "quotes", "part-1", "Text", "Memo"), q("part-1", LinkRelations.CONTENT.rel, "Remember the milk", "Text"), q("memo-1", "kind", "errand", "Memo")]);
		expect(m.clusters.find((c) => c.type === "Memo")?.displayLabels["memo-1"]).not.toContain("Remember the milk");
	});
});
