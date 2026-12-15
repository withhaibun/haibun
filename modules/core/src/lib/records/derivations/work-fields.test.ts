import { describe, expect, it } from "vitest";
import { LinkRelations } from "../../domains/link-relations.js";
import { ACTION_STATUS } from "../../domains/action-status.js";
import { workFieldsOf } from "./work-fields.js";

const HOUR = 3_600_000;
const AT = "2026-12-14T09:00:00.000Z";
const LATER = "2026-12-14T12:00:00.000Z";

describe("the work a record states", () => {
	it("reads each field through its relation and the relations declared under it", () => {
		const work = workFieldsOf([
			[LinkRelations.ACTION_STATUS.rel, ACTION_STATUS.active],
			[LinkRelations.START_TIME.rel, AT],
			[LinkRelations.END_TIME.rel, LATER],
			[LinkRelations.ESTIMATED_DURATION.rel, "PT3H"],
			[LinkRelations.AGENT.rel, "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK"],
			[LinkRelations.REQUIRES.rel, "first"],
			[LinkRelations.DEPENDS_ON.rel, "second"],
			[LinkRelations.FORECAST_START.rel, AT],
			[LinkRelations.FORECAST_END.rel, LATER],
		]);
		expect(work).toEqual({
			status: ACTION_STATUS.active,
			starts: [Date.parse(AT)],
			ends: [Date.parse(LATER)],
			estimatedDuration: "PT3H",
			effortMs: 3 * HOUR,
			agent: "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
			requires: ["first", "second"],
			forecast: { start: Date.parse(AT), end: Date.parse(LATER) },
		});
	});

	it("reads a record that states no estimate as estimating no work, and leaves out a time that isn't one", () => {
		expect(workFieldsOf([[LinkRelations.START_TIME.rel, "not a time"]])).toEqual({ starts: [], ends: [], effortMs: 0, requires: [] });
	});
});
