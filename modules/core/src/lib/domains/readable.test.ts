/**
 * Tests the one rule of which stored records a read returns, over every limit, stated level, audience and set of types.
 */
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import {
	ACCESS_BROADEST_FIRST,
	Access,
	AccessQuery,
	AccessQueryLevelSchema,
	STORED_RECORD_WITHOUT_LEVEL,
	ceilingFor,
	levelsWithin,
	narrowerCeiling,
	type AccessCeiling,
	type AccessQueryLevel,
	VISIBILITIES,
	visibilityOf,
} from "./access-levels.js";
import { isReadable, limitOfBoth, readableBy, readsEveryRecord } from "./readable.js";

const LABEL = "Bulletin";
const CEILINGS = [undefined, ...VISIBILITIES];
const AUDIENCES = [undefined, "urn:group:a"];
const TYPES = [undefined, [], [LABEL], ["Notice"]];
const RECORDS = [[], [{ label: LABEL, id: "b1" }]];

describe("which stored records a read returns", () => {
	it("is the records within the caller's limit, stored at exactly the level the read states, with an audience and a delegation's types confining the confidential ones", () => {
		for (const ceiling of CEILINGS)
			for (const stated of AccessQueryLevelSchema.options)
				for (const audience of AUDIENCES)
					for (const reads of TYPES)
						for (const level of ACCESS_BROADEST_FIRST)
							for (const member of [true, false]) {
								const bound = { ceiling, ...(audience === undefined ? {} : { audience }), ...(reads === undefined ? {} : { reads }) };
								const selected = (ceiling === undefined || levelsWithin(ceiling).includes(level)) && (stated === AccessQuery.all || stated === level);
								const ofTypes = level !== Access.confidential || reads === undefined || reads.includes(LABEL);
								const inAudience = level !== Access.confidential || audience === undefined || member;
								const posted = vi.fn(() => member);
								const states = JSON.stringify({ ...bound, stated, level, member });
								expect(isReadable(readableBy(bound, stated), { level, label: LABEL }, posted), states).toBe(selected && ofTypes && inAudience);
								expect(posted, `the audience is read for a confidential record the rest of the rule returns, and for no other: ${states}`).toHaveBeenCalledTimes(
									selected && ofTypes && level === Access.confidential && audience !== undefined ? 1 : 0,
								);
							}
	});

	it("is, for a bound that names records, the confidential records it names and those they own, within whatever else confines it, and no confidential record where nothing states which it names", () => {
		for (const ceiling of CEILINGS)
			for (const stated of AccessQueryLevelSchema.options)
				for (const audience of AUDIENCES)
					for (const reads of TYPES)
						for (const records of RECORDS)
							for (const level of ACCESS_BROADEST_FIRST)
								for (const [member, isNamed] of [true, false].flatMap((one) => [true, false].map((other) => [one, other] as const))) {
									const bound = { ceiling, records, ...(audience === undefined ? {} : { audience }), ...(reads === undefined ? {} : { reads }) };
									const without = { ceiling, ...(audience === undefined ? {} : { audience }), ...(reads === undefined ? {} : { reads }) };
									const states = JSON.stringify({ ...bound, stated, level, member, isNamed });
									const record = { level, label: LABEL };
									const unconfined = isReadable(readableBy(without, stated), record, () => member);
									const read = isReadable(
										readableBy(bound, stated),
										record,
										() => member,
										() => isNamed,
									);
									expect(read, states).toBe(unconfined && (level !== Access.confidential || (records.length > 0 && isNamed)));
									expect(read && !unconfined, `a bound that names records reads no record that the same bound without them doesn't: ${states}`).toBe(false);
									expect(isReadable(readableBy(bound, stated), record, () => member) && level === Access.confidential, `nothing states which records are named: ${states}`).toBe(
										false,
									);
								}
	});

	it("is every record, whatever it states, for a read of every level that nothing confines, and a record without a level throws for every other read", () => {
		const unbounded = readableBy({ ceiling: undefined }, AccessQuery.all);
		expect(readsEveryRecord(unbounded)).toBe(true);
		expect(isReadable(unbounded, { level: undefined }, () => false)).toBe(true);
		const everyone = readableBy({ ceiling: Access.unrestricted }, AccessQuery.all);
		expect(readsEveryRecord(everyone)).toBe(false);
		expect(() => isReadable(everyone, { level: undefined }, () => false)).toThrow(STORED_RECORD_WITHOUT_LEVEL);
	});

	it("is a disclosed record for a caller limited to unrestricted, as a receiver outside the instance receives it, and isn't a confidential one", () => {
		const everyone = readableBy<never>({ ceiling: Access.unrestricted }, AccessQuery.all);
		expect(isReadable(everyone, { level: Access.disclosed })).toBe(true);
		expect(isReadable(everyone, { level: Access.confidential })).toBe(false);
		expect(
			isReadable(readableBy<never>({ ceiling: Access.unrestricted }, AccessQuery.disclosed), { level: Access.unrestricted }),
			"a read that states opened selects the records that were confidential",
		).toBe(false);
	});

	it("isn't a confidential record that doesn't state its type, for a read confined to types", () => {
		expect(isReadable(readableBy({ ceiling: Access.confidential, reads: [LABEL] }, AccessQuery.all), { level: Access.confidential }, () => true)).toBe(false);
	});
});

describe("a read whose store doesn't state which audience holds a record", () => {
	it("isn't a read an audience confines, and returns no confidential record of one where a caller states it anyway", () => {
		const unposted = { level: Access.confidential, label: LABEL };
		expect(isReadable(readableBy<never>({ ceiling: undefined }, AccessQuery.confidential), unposted)).toBe(true);
		// @ts-expect-error A read an audience confines states how a record is found to be posted in it.
		expect(isReadable(readableBy({ ceiling: Access.confidential, audience: "urn:group:a" }, AccessQuery.all), unposted)).toBe(false);
	});
});

describe("the limit of a requested level", () => {
	it("reaches every level where every level is requested, and is the narrower of two limits where the caller has one", () => {
		expect(levelsWithin(ceilingFor(AccessQuery.all))).toEqual(ACCESS_BROADEST_FIRST);
		for (const level of ACCESS_BROADEST_FIRST) expect(ceilingFor(level), "a requested level's limit is its visibility").toBe(visibilityOf(level));
		expect(narrowerCeiling(Access.unrestricted, Access.confidential)).toBe(Access.unrestricted);
		expect(narrowerCeiling(Access.confidential, Access.unrestricted)).toBe(Access.unrestricted);
		expect(narrowerCeiling(undefined, Access.confidential), "a caller without a limit").toBe(Access.confidential);
	});

	it("isn't accepted as the level a read states, where a level a record is stored at is", () => {
		expectTypeOf<AccessCeiling>().not.toExtend<AccessQueryLevel>();
		expectTypeOf<typeof Access.confidential>().toExtend<AccessQueryLevel>();
		// @ts-expect-error a read limited to confidential reads every level, and one that states confidential reads the confidential records alone
		readableBy({ ceiling: undefined }, ceilingFor(AccessQuery.all));
	});
});

describe("the limit of what holds the records of two readers", () => {
	const whole = { ceiling: Access.confidential };
	const [ofA, ofB] = [
		{ ...whole, audience: "urn:group:a" },
		{ ...whole, audience: "urn:group:b" },
	];

	it("is the broader of the two, in either order, and names an audience only where both state it", () => {
		const everyone = { ceiling: Access.unrestricted };
		for (const [one, other, both] of [
			[ofA, ofA, ofA],
			[ofA, ofB, whole],
			[ofA, whole, whole],
			[ofA, everyone, ofA],
			[whole, everyone, whole],
		] as const) {
			expect(limitOfBoth(one, other)).toEqual(both);
			expect(limitOfBoth(other, one)).toEqual(both);
		}
	});
});
