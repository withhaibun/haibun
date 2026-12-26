import { describe, expect, it } from "vitest";
import { waypointTestCase, watchedTestCase } from "@haibun/core/lib/domains/earl.js";
import { refIdentifier, refLabel } from "./markdown.js";
import { recordSaid, stepSaid } from "./record-said.js";
import { formatInstant, readerZone } from "./time-format.js";

const DIGEST = "ni:///sha-256;pJAYT7kYlH7pQAVGmlW3ab01ih-i6pFg5quETUUbDTY";

describe("what a reference to a record reads as", () => {
	it("reads an id a person wrote as it is, and a digest or a URN as the record's type and what tells it apart", () => {
		expect(recordSaid({ persistedAs: "Action", id: "hang-the-door" })).toBe("hang-the-door");
		expect(recordSaid({ persistedAs: "StandingQuery", id: DIGEST })).toBe("StandingQuery pJAYT7kY");
		expect(recordSaid(waypointTestCase("The row is held"))).toBe("TestCase waypoint:The row is held");
		expect(recordSaid(watchedTestCase(DIGEST))).toBe("TestCase watched:pJAYT7kY");
	});

	it("reads as it is written an id of any party that has the form of a URN or of a step and holds no text or no instant", () => {
		expect(recordSaid({ persistedAs: "Note", id: "urn:x:50%" })).toBe("Note 50%");
		expect(recordSaid({ persistedAs: "Note", id: "99999999999999999999-1.0" })).toBe("99999999999999999999-1.0");
	});

	it("reads a step's record as the step and when its actuality began, with the field a fact's id names", () => {
		const began = 1798238453539;
		const at = formatInstant(new Date(began).toISOString(), new Date(), readerZone());
		expect(recordSaid({ persistedAs: "SeqPath", id: `${began}-1.0.1.0` })).toBe(`step 0.1.0 of ${at}`);
		expect(stepSaid(`${began}-1.0.1.0#issuer`)).toBe(`step 0.1.0 of ${at}, issuer`);
		expect(stepSaid("hang-the-door")).toBeUndefined();
	});

	it("keeps the whole id as the reference's identifier, which its title states", () => {
		const ref = { kind: "entity", target: { persistedAs: "StandingQuery", id: DIGEST } } as const;
		expect([refLabel(ref), refIdentifier(ref)]).toEqual(["StandingQuery pJAYT7kY", DIGEST]);
	});
});
