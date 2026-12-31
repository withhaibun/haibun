import { MAKER } from "../../domains/domain-topology.js";
import { describe, expect, it } from "vitest";
import { withRecordProperties } from "../../domains/domains.js";
import { isPersisted, LinkRelations, PRINCIPAL_LABEL, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { itemAt } from "../../domains/item-at.js";
import { DECLARED, EARLIER, NOTED, PARCEL, parcel } from "../../test/updated-parcels.js";
import { otherIdFieldRefusal, otherRecordRefusal, type THeldShape, type TStoredDeclaration } from "../domains/record-updates.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { curieOf, referencedNames, referenceTo, type TNode } from "../domains/unit.js";
import { UpdatePlan } from "./update-plan.js";

const registered = ({ schema, topology }: TStoredDeclaration): TStoredDeclaration => ({ schema, topology: withRecordProperties(topology) });
const held = (declaration: TStoredDeclaration): THeldShape => ({ label: PARCEL, digest: storedShapes([registered(declaration)])[PARCEL], holds: true, run: undefined });

describe("the update a store needs", () => {
	it("is refused where it leads from a shape that names its records by another field", () => {
		const { topology } = EARLIER;
		if (topology === undefined || !("persistedAs" in topology)) throw new Error("the earlier parcel isn't stored");
		const byWeight = { ...EARLIER, topology: { ...topology, id: "weight" } };
		const plan = new UpdatePlan([registered(DECLARED)], [{ outcome: "a parcel is named by its id", from: byWeight, next: (parcel) => parcel }]);
		expect(() => plan.updatesOf([held(byWeight)])).toThrow(otherIdFieldRefusal(PARCEL, "weight", "id"));
	});

	const { AUDIENCE, WAS_GENERATED_BY, WAS_REVISED_BY, WAS_STATED_BY, WAS_RESHAPED_BY } = LinkRelations;
	/** The declaration with an edge of its own name through which its records state the activity whose outcome they hold, and one that states to whom they are posted. */
	const linking = (declaration: TStoredDeclaration, stated: string, posted: string): TStoredDeclaration => {
		const { topology } = declaration;
		if (!isPersisted(topology)) throw new Error("a parcel is stored");
		const edges = {
			...topology.edges,
			[stated]: { rel: WAS_STATED_BY.rel, range: SEQ_PATH_LABEL, reference: true },
			[posted]: { rel: AUDIENCE.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.source },
		};
		return registered({ ...declaration, topology: { ...topology, edges } });
	};
	const [from, to] = [linking(EARLIER, "readBy", "postedTo"), linking(NOTED, "statedBy", "audience")];
	const step = (at: number) => referenceTo(SEQ_PATH_LABEL, `1-1.${at}`);
	const read: TNode = { ...parcel(4), wasGeneratedBy: step(1), wasRevisedBy: step(2), readBy: step(3), wasReshapedBy: [step(4), step(5)] };
	const rewritten = (next: (parcel: TNode) => TNode): TNode =>
		itemAt(new UpdatePlan([to], [{ outcome: "a parcel may state a note", from, next }]).updatesOf([held(from)]), 0).rewrite(
			read,
			{},
			() => false,
			() => undefined,
		);

	it("keeps what a record states of the activities that wrote it, under the names its new shape gives them", () => {
		const renamed = ({ readBy: stated, ...parcel }: TNode): TNode => ({ ...parcel, statedBy: stated }) as TNode;
		expect(rewritten(renamed)).toMatchObject({ wasGeneratedBy: step(1), wasRevisedBy: step(2), statedBy: step(3), wasReshapedBy: [step(4), step(5)] });
		const stated = { wasGeneratedBy: WAS_GENERATED_BY, wasRevisedBy: WAS_REVISED_BY, statedBy: WAS_STATED_BY, wasReshapedBy: WAS_RESHAPED_BY };
		for (const [edge, { rel }] of Object.entries(stated)) {
			const was = referencedNames(renamed(read)[edge]).map(curieOf).join(", ");
			expect(() => rewritten((parcel) => ({ ...renamed(parcel), [edge]: step(9) }))).toThrow(otherRecordRefusal(rel, was, step(9)["@id"]));
			expect(() => rewritten((parcel) => ({ ...renamed(parcel), [edge]: undefined }))).toThrow(otherRecordRefusal(rel, was, undefined));
		}
	});

	it("keeps to whom a record is posted, since that decides who reads it", () => {
		const posted = referenceTo(PRINCIPAL_LABEL, "did:example:group");
		const rewrittenPost = (next: (parcel: TNode) => TNode): TNode =>
			itemAt(new UpdatePlan([to], [{ outcome: "a parcel may state a note", from, next }]).updatesOf([held(from)]), 0).rewrite(
				{ ...parcel(5), postedTo: posted },
				{},
				() => false,
				() => undefined,
			);
		const renamed = ({ postedTo, ...parcel }: TNode): TNode => ({ ...parcel, audience: postedTo }) as TNode;
		expect(rewrittenPost(renamed)).toMatchObject({ audience: posted });
		expect(() => rewrittenPost(({ postedTo: _, ...parcel }) => parcel as TNode)).toThrow(otherRecordRefusal(AUDIENCE.rel, posted["@id"], undefined));
		const other = referenceTo(PRINCIPAL_LABEL, "did:example:other");
		expect(() => rewrittenPost((parcel) => ({ ...renamed(parcel), audience: other }))).toThrow(otherRecordRefusal(AUDIENCE.rel, posted["@id"], other["@id"]));
	});
});
