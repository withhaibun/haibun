import { describe, expect, it } from "vitest";
import { withRecordProperties } from "../../domains/domains.js";
import { DECLARED, EARLIER, PARCEL } from "../../test/updated-parcels.js";
import { otherIdFieldRefusal, type THeldShape, type TStoredDeclaration } from "../domains/record-updates.js";
import { storedShapes } from "../domains/stored-shapes.js";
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
});
