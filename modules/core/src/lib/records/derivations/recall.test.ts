import { describe, expect, it } from "vitest";
import { attributedNode, reattributionRefusal, recallRefusal, writerOf } from "./recall.js";
import { referencedIds, referenceTo, WRITE_VERB } from "../domains/unit.js";
import { PRINCIPAL_LABEL } from "../../domains/record-labels.js";

const TAG = { label: "Tagging", id: "t1" };
const READER = "did:example:reader";

describe("who may remove an attributed record", () => {
	it("lets whoever made it and the instance acting as itself remove it, and refuses another caller", () => {
		expect(recallRefusal(TAG, [READER], { root: false, controller: READER })).toBeUndefined();
		expect(recallRefusal(TAG, [READER], { root: true })).toBeUndefined();
		expect(recallRefusal(TAG, [READER], { root: false, controller: "did:example:other" })).toContain("Recall it by stating its invalidatedAtTime");
		expect(recallRefusal(TAG, [READER], undefined)).toContain("a caller that didn't prove a key");
	});

	it("removes a record without an attribution as any record is removed", () => {
		expect(recallRefusal(TAG, [], { root: false, controller: "did:example:other" })).toBeUndefined();
	});
});

describe("who a write is attributed to", () => {
	const REL = "attributedTo";
	/** An edge to any record, whose declaration's ranges are empty. */
	const EDGES = { [REL]: { ranges: [], recallBy: true } };
	/** An edge that names an actor of another server, which a principal isn't. */
	const ACTOR_EDGES = { [REL]: { ranges: ["PersonActor"], recallBy: true } };
	const node = { "@type": TAG.label, id: TAG.id };
	const reader = writerOf({ root: false, controller: READER }, () => undefined);
	const instance = writerOf({ root: true }, () => "did:example:instance");

	it("states the writer where a create or a merge leaves the attribution out, and leaves an update's as the record holds it", () => {
		expect(referencedIds(attributedNode(node, WRITE_VERB.create, EDGES, reader)[REL])).toEqual([READER]);
		expect(referencedIds(attributedNode(node, WRITE_VERB.merge, EDGES, instance)[REL]), "the instance acting as itself is its own principal").toEqual(["did:example:instance"]);
		expect(attributedNode(node, WRITE_VERB.update, EDGES, reader)).toEqual(node);
	});

	it("refuses a write that states another principal, apart from the instance acting as itself, and a caller that didn't prove a key", () => {
		const other = { ...node, [REL]: referenceTo(PRINCIPAL_LABEL, "did:example:other") };
		expect(() => attributedNode(other, WRITE_VERB.create, EDGES, reader)).toThrow("doesn't write it");
		expect(attributedNode(other, WRITE_VERB.create, EDGES, instance)).toEqual(other);
		expect(() =>
			attributedNode(
				node,
				WRITE_VERB.create,
				EDGES,
				writerOf(undefined, () => undefined),
			),
		).toThrow("proved its key");
		expect(
			attributedNode(
				node,
				WRITE_VERB.create,
				EDGES,
				writerOf({ root: true }, () => undefined),
			),
			"an instance without a principal writes it unattributed",
		).toEqual(node);
	});

	it("leaves out an edge that reaches another server's actor, which the instance writes as stated and another caller states itself", () => {
		expect(attributedNode(node, WRITE_VERB.create, ACTOR_EDGES, instance)).toEqual(node);
		expect(() => attributedNode(node, WRITE_VERB.create, ACTOR_EDGES, reader)).toThrow("write it as the actor the edge names");
	});

	it("refuses a change of who made a held record to a caller the recall's rule refuses", () => {
		expect(reattributionRefusal(TAG, [READER], [READER], { root: false, controller: READER })).toBeUndefined();
		expect(reattributionRefusal(TAG, [READER], ["did:example:other"], { root: false, controller: "did:example:other" })).toContain("only whoever made it does");
		expect(reattributionRefusal(TAG, [READER], ["did:example:other"], { root: true })).toBeUndefined();
	});
});
