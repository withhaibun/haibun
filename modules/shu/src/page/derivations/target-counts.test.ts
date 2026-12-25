import { describe, expect, it } from "vitest";
import { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { awaitingOf, countAt, statusExpression, targetStatuses } from "./target-counts.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

const [DELIVERY, NOTE] = ["Delivery", "Note"];
const STATUSES = ["schema:PotentialActionStatus", "schema:CompletedActionStatus", "schema:LostActionStatus"];
/** A catalog whose Delivery states its status values as an enum, and whose Note doesn't state a status. */
const CATALOG = new ConcernCatalogModel(
	catalogOf({ types: [DELIVERY, NOTE], rels: { [DELIVERY]: { actionStatus: LinkRelations.ACTION_STATUS.rel } }, enums: { [DELIVERY]: { actionStatus: STATUSES } } }),
);

describe("the statuses a ticker's record counts its records by", () => {
	it("are the values each type states for the field it maps to actionStatus, and a type without one isn't counted", () => {
		expect(targetStatuses(CATALOG.types)).toEqual([{ type: DELIVERY, statusField: "actionStatus", statuses: STATUSES }]);
	});

	it("filter a pane by an expression in Manchester syntax", () => {
		expect(statusExpression("actionStatus", "schema:CompletedActionStatus")).toBe('actionStatus value "schema:CompletedActionStatus"');
	});

	it("count no record at a status the counts don't state, and state no count before the counts are read", () => {
		const counts = { [ACTION_STATUS.completed]: 9 };
		expect([ACTION_STATUS.completed, ACTION_STATUS.potential].map((status) => countAt({ counts }, status))).toEqual([9, 0]);
		expect(countAt({ counts: undefined }, ACTION_STATUS.completed)).toBeUndefined();
	});
});

describe("what awaits a decision", () => {
	const counted = (type: string, potential: number) => ({ type, counts: { [ACTION_STATUS.potential]: potential, [ACTION_STATUS.completed]: 9 } });

	it("counts the records whose status is potential in any type that states one, and leads to the first type that holds some", () => {
		expect(awaitingOf([counted("Done", 0), counted("Proposal", 2), counted("Action", 3)])).toEqual({ count: 5, ref: { kind: REF_DENOTES.type, target: { domain: "Proposal" } } });
	});

	it("marks nothing where no record is potential or a type's counts weren't read", () => {
		expect(awaitingOf([{ type: "Proposal", counts: undefined }, counted("Action", 0)])).toEqual({ count: 0, ref: null });
		expect(awaitingOf([])).toEqual({ count: 0, ref: null });
	});
});
