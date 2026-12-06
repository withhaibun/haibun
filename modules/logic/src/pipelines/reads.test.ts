/**
 * A logic read of the store states every level its caller holds, which the call's scope bounds; the ceiling is stated where a level is
 * written or compared, and a ceiling that isn't stated is refused when it runs, never read as a level in place of it.
 */
import { describe, expect, it } from "vitest";
import { AccessQuery, LinkRelations, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalOf } from "@haibun/core/lib/test/refusals.js";
import { readBackAt } from "./reads.js";

const field = LinkRelations.ACCESS_LEVEL.rel;
const unstated = { refused: { cause: REFUSAL_CAUSE.invalid, field, issue: "invalid_value" }, remedy: { do: REMEDY.edit, field } };

describe("a logic read's ceiling", () => {
	it("refuses a logic read back without a ceiling when it runs, naming accessLevel, with its edit as the remedy", () => {
		expect(refusalOf(() => readBackAt(undefined as unknown as AccessQueryLevel))).toEqual(unstated);
	});

	it("reads a reader of every level's writes back at private, and another reader's at its ceiling", () => {
		expect(readBackAt(AccessQuery.all)).toBe("private");
		expect(readBackAt("public")).toBe("public");
	});
});
