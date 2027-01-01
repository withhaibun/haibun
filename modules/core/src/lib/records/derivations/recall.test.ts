import { MAKER } from "../../domains/domain-topology.js";
import { describe, expect, it } from "vitest";
import {
	ATTRIBUTION_ISSUE,
	attributedAssertion,
	attributedNode,
	attributingRelsOf,
	reattributionRefusal,
	recallRefusal,
	unattributedRefusal,
	writerOf,
	writesManually,
} from "./recall.js";
import { CALLER_KIND, type TCallAttribution } from "../../domains/capability-context.js";
import { referencedIds, referenceTo, WRITE_VERB } from "../domains/unit.js";
import { PRINCIPAL_LABEL } from "../../domains/record-labels.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_MODE } from "../../domains/earl.js";
import { ACTUALITY_PRINCIPAL } from "../../steps/domains/contract.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { PROVE_KEY, REMEDY } from "../../transport/domains/rpc-wire.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { Access } from "../../domains/access-levels.js";

const TAG = { label: "Tagging", id: "t1" };
const READER = "did:example:reader";
/** The field a recall states, which a refused removal's remedy names. */
const INVALIDATED_AT = LinkRelations.INVALIDATED_AT_TIME.rel;
/** The refusal `write` throws. */
const refusalOf = (write: () => unknown): unknown => {
	try {
		write();
	} catch (error) {
		return error;
	}
	throw new Error("the write isn't refused");
};

describe("who may remove an attributed record", () => {
	it("lets whoever made it and the instance acting as itself remove it, and refuses another caller", () => {
		expect(recallRefusal(TAG, [READER], { root: false, controller: READER })).toBeUndefined();
		expect(recallRefusal(TAG, [READER], { root: true })).toBeUndefined();
		const held = { refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: TAG.label, id: TAG.id }, holder: READER }, remedy: { do: REMEDY.edit, field: INVALIDATED_AT } };
		expect(recallRefusal(TAG, [READER], { root: false, controller: "did:example:other" })).toMatchObject(held);
		expect(recallRefusal(TAG, [READER], undefined)).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
	});

	it("removes a record without an attribution as any record is removed", () => {
		expect(recallRefusal(TAG, [], { root: false, controller: "did:example:other" })).toBeUndefined();
	});
});

describe("who a write is attributed to", () => {
	const REL = "attributedTo";
	/** An edge to any record, whose declaration's ranges are empty. */
	const EDGES = { [REL]: { ranges: [], maker: MAKER.writer, removedByMaker: true } };
	const DECLARED = { id: "id", edges: EDGES };
	/** An edge that names an actor of another server, which a principal isn't. */
	const ACTOR_DECLARED = { id: "id", edges: { [REL]: { ranges: ["PersonActor"], maker: MAKER.writer, removedByMaker: true } } };
	/** A node of a record its write creates, whose id the store derives. */
	const node = { "@type": TAG.label, accessLevel: Access.confidential };
	const reader = writerOf({ root: false, controller: READER }, () => undefined);
	const instance = writerOf({ root: true }, () => "did:example:instance");

	it("states the writer where a create or a merge leaves the attribution out, and leaves an update's as the record holds it", () => {
		expect(referencedIds(attributedNode(node, WRITE_VERB.create, DECLARED, reader)[REL])).toEqual([READER]);
		expect(referencedIds(attributedNode(node, WRITE_VERB.merge, DECLARED, instance)[REL]), "the instance acting as itself is its own principal").toEqual(["did:example:instance"]);
		expect(attributedNode(node, WRITE_VERB.update, DECLARED, reader)).toEqual(node);
		const named = { ...node, id: TAG.id };
		expect(attributedNode(named, WRITE_VERB.merge, DECLARED, reader), "a node that names its record by its id writes the record the store may hold").toEqual(named);
	});

	it("refuses a new record that doesn't name its maker where its edge reaches a principal, apart from the instance acting as itself", () => {
		expect(unattributedRefusal(TAG, EDGES, [], reader)).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: REL, issue: ATTRIBUTION_ISSUE.unstated },
			remedy: { do: REMEDY.edit, field: REL },
		});
		expect(unattributedRefusal(TAG, EDGES, [REL], reader)).toBeUndefined();
		expect(unattributedRefusal(TAG, EDGES, [], instance)).toBeUndefined();
		expect(unattributedRefusal(TAG, ACTOR_DECLARED.edges, [], reader), "the instance's federation names another server's actor").toBeUndefined();
	});

	it("refuses a write that states another principal, apart from the instance acting as itself, and a caller that didn't prove a key", () => {
		const other = { ...node, [REL]: referenceTo(PRINCIPAL_LABEL, "did:example:other") };
		const mismatch = { refused: { cause: REFUSAL_CAUSE.mismatch, field: REL, expected: READER, stated: "did:example:other" }, remedy: { do: REMEDY.edit, field: REL } };
		expect(refusalOf(() => attributedNode(other, WRITE_VERB.create, DECLARED, reader))).toMatchObject(mismatch);
		expect(attributedNode(other, WRITE_VERB.create, DECLARED, instance)).toEqual(other);
		const unproven = refusalOf(() =>
			attributedNode(
				other,
				WRITE_VERB.create,
				DECLARED,
				writerOf(undefined, () => undefined),
			),
		);
		expect(unproven).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		const unstated = { refused: { cause: REFUSAL_CAUSE.invalid, field: REL, issue: ATTRIBUTION_ISSUE.unstated }, remedy: { do: REMEDY.edit, field: REL } };
		expect(
			refusalOf(() =>
				attributedNode(
					node,
					WRITE_VERB.create,
					DECLARED,
					writerOf(undefined, () => undefined),
				),
			),
			"it doesn't state a maker",
		).toMatchObject(unstated);
		expect(
			attributedNode(
				node,
				WRITE_VERB.create,
				DECLARED,
				writerOf({ root: true }, () => undefined),
			),
			"an instance without a principal writes it unattributed",
		).toEqual(node);
	});

	it("leaves out an edge that reaches another server's actor, which the instance writes as stated and another caller states itself", () => {
		expect(attributedNode(node, WRITE_VERB.create, ACTOR_DECLARED, instance)).toEqual(node);
		const unstated = { refused: { cause: REFUSAL_CAUSE.invalid, field: REL, issue: ATTRIBUTION_ISSUE.unstated }, remedy: { do: REMEDY.edit, field: REL } };
		expect(refusalOf(() => attributedNode(node, WRITE_VERB.create, ACTOR_DECLARED, reader))).toMatchObject(unstated);
	});

	it("states the writer of a create through an edge any type declares to name its writer, and writes a record whose writer it can't state", () => {
		const WRITER_EDGES = { [REL]: { ranges: [], maker: MAKER.writer, removedByMaker: false } };
		const declared = { id: "id", edges: WRITER_EDGES };
		const named = { ...node, id: TAG.id };
		expect(attributingRelsOf(WRITER_EDGES)).toEqual([REL]);
		expect(referencedIds(attributedNode(named, WRITE_VERB.create, declared, reader)[REL]), "a create of a record it names by its id").toEqual([READER]);
		expect(attributedNode(named, WRITE_VERB.merge, declared, reader), "a merge of a record the store may hold keeps its maker").toEqual(named);
		const unproven = writerOf(undefined, () => undefined);
		expect(attributedNode(node, WRITE_VERB.create, declared, unproven), "a caller that didn't prove a key").toEqual(node);
		expect(unattributedRefusal(TAG, WRITER_EDGES, [], unproven)).toBeUndefined();
		const other = { ...node, [REL]: referenceTo(PRINCIPAL_LABEL, "did:example:other") };
		expect(refusalOf(() => attributedNode(other, WRITE_VERB.create, declared, reader))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.mismatch, field: REL } });
	});

	it("refuses a change of who made a held record to a caller the recall's rule refuses", () => {
		expect(reattributionRefusal(TAG, [READER], [READER], { root: false, controller: READER })).toBeUndefined();
		const refused = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: TAG.label, id: TAG.id }, holder: READER };
		expect(reattributionRefusal(TAG, [READER], ["did:example:other"], { root: false, controller: "did:example:other" })).toMatchObject({
			refused,
			remedy: { do: REMEDY.edit, field: INVALIDATED_AT },
		});
		expect(reattributionRefusal(TAG, [READER], ["did:example:other"], { root: true })).toBeUndefined();
	});
});

describe("who an EARL assertion is attributed to", () => {
	const MODEL = "did:example:model";
	const assertion = { "@type": EARL_LABEL.assertion, id: "a1", accessLevel: Access.confidential };
	const byInstance = { ...assertion, [EARL_ASSERTION_EDGE.assertedBy]: referenceTo(EARL_LABEL.assertor, ACTUALITY_PRINCIPAL) };
	const byReader = referenceTo(PRINCIPAL_LABEL, READER);
	const reader = writerOf({ root: false, controller: READER }, () => undefined);
	const instance = writerOf({ root: true }, () => undefined);
	/** A person's call, which the request-verification boundary states `direct`; a model's call; the instance's own; and a call another host
	 *  forwarded, which no agent is attributed to here and which no key signed directly. */
	const PERSON: TCallAttribution = { callerKind: CALLER_KIND.direct, agent: undefined };
	const BY_MODEL: TCallAttribution = { callerKind: CALLER_KIND.agent, agent: MODEL };
	const ITSELF: TCallAttribution = { callerKind: CALLER_KIND.instance, agent: undefined };
	const FORWARDED: TCallAttribution = { callerKind: CALLER_KIND.agent, agent: undefined };

	it("lets the instance acting as itself name its declared assertor with the mode automatic alone", () => {
		expect(attributedAssertion(byInstance, WRITE_VERB.create, instance, ITSELF)).toEqual({ ...byInstance, mode: EARL_MODE.automatic });
		expect(refusalOf(() => attributedAssertion({ ...byInstance, mode: EARL_MODE.manual }, WRITE_VERB.create, instance, ITSELF))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "mode", expected: EARL_MODE.automatic, stated: EARL_MODE.manual },
			remedy: { do: REMEDY.edit, field: "mode" },
		});
	});

	it("names the principal of a delegated call, manual for a person and automatic for a call attributed to a model", () => {
		expect(attributedAssertion(assertion, WRITE_VERB.create, reader, PERSON)).toEqual({ ...assertion, mode: EARL_MODE.manual, [EARL_ASSERTION_EDGE.assertedBy]: byReader });
		expect(attributedAssertion(assertion, WRITE_VERB.create, reader, BY_MODEL)).toEqual({ ...assertion, mode: EARL_MODE.automatic, [EARL_ASSERTION_EDGE.assertedBy]: byReader });
		const stated = { ...assertion, mode: EARL_MODE.manual, [EARL_ASSERTION_EDGE.assertedBy]: byReader };
		expect(attributedAssertion(stated, WRITE_VERB.create, reader, PERSON), "a node that states its attribution as the call does is written as stated").toEqual(stated);
	});

	it("is manual for a call its caller's own key signed directly alone, and automatic for every other call", () => {
		expect(writesManually(reader, PERSON)).toBe(true);
		expect(writesManually(reader, BY_MODEL), "a model's call").toBe(false);
		expect(writesManually(reader, FORWARDED), "a call no key signed directly, such as one another host forwarded").toBe(false);
		expect(writesManually(reader, { callerKind: CALLER_KIND.direct, agent: MODEL }), "a direct call an agent is attributed to").toBe(false);
		expect(writesManually(reader, ITSELF), "the instance's call that acts for a key").toBe(false);
		expect(writesManually(instance, PERSON), "the instance acting as itself").toBe(false);
		expect(attributedAssertion(assertion, WRITE_VERB.create, reader, FORWARDED)).toEqual({ ...assertion, mode: EARL_MODE.automatic, [EARL_ASSERTION_EDGE.assertedBy]: byReader });
	});

	it("refuses a delegated call that names the instance's assertor or another principal, or states a mode its call doesn't", () => {
		const assertedBy = EARL_ASSERTION_EDGE.assertedBy;
		expect(refusalOf(() => attributedAssertion(byInstance, WRITE_VERB.create, reader, PERSON))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: assertedBy, expected: `${PRINCIPAL_LABEL}:${READER}`, stated: `${EARL_LABEL.assertor}:${ACTUALITY_PRINCIPAL}` },
			remedy: { do: REMEDY.edit, field: assertedBy },
		});
		const other = { ...assertion, [assertedBy]: referenceTo(PRINCIPAL_LABEL, "did:example:other") };
		expect(refusalOf(() => attributedAssertion(other, WRITE_VERB.create, reader, BY_MODEL))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.mismatch, field: assertedBy } });
		expect(
			refusalOf(() => attributedAssertion({ ...assertion, mode: EARL_MODE.manual }, WRITE_VERB.create, reader, BY_MODEL)),
			"a model's call is automatic",
		).toMatchObject({ refused: { cause: REFUSAL_CAUSE.mismatch, field: "mode", expected: EARL_MODE.automatic } });
		expect(
			refusalOf(() => attributedAssertion({ ...assertion, mode: EARL_MODE.automatic }, WRITE_VERB.create, reader, PERSON)),
			"a person's call is manual",
		).toMatchObject({ refused: { cause: REFUSAL_CAUSE.mismatch, field: "mode", expected: EARL_MODE.manual } });
	});

	it("refuses a caller that didn't prove a key, and the instance without a principal that doesn't name its assertor", () => {
		expect(
			refusalOf(() =>
				attributedAssertion(
					assertion,
					WRITE_VERB.create,
					writerOf(undefined, () => undefined),
					FORWARDED,
				),
			),
		).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		expect(refusalOf(() => attributedAssertion(assertion, WRITE_VERB.create, instance, ITSELF))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: EARL_ASSERTION_EDGE.assertedBy },
			remedy: { do: REMEDY.edit, field: EARL_ASSERTION_EDGE.assertedBy },
		});
	});

	it("leaves an update's maker and mode as the store holds them", () => {
		const update = { "@type": EARL_LABEL.assertion, id: "a1", accessLevel: Access.confidential, generatedAtTime: "2026-12-06T00:00:00.000Z" };
		expect(attributedAssertion(update, WRITE_VERB.update, reader, PERSON)).toEqual(update);
	});
});
