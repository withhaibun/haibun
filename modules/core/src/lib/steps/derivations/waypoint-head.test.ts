import { describe, expect, it } from "vitest";
import { waypointCallLine } from "./waypoint-head.js";
import { waypointPattern } from "../domains/waypoint-pattern.js";
import { phraseValues } from "./named-vars.js";

const HEAD = "react to {label} {id} with {reaction}";
/** Returns the values the line that calls HEAD with `params` reads back as. */
const readBack = (params: Record<string, string>): Record<string, unknown> => {
	const line = waypointCallLine(HEAD, params);
	if (typeof line !== "string") throw new Error(line.refused);
	const read = phraseValues(waypointPattern(HEAD), line);
	return Object.fromEntries(Object.entries(read === undefined ? {} : read).map(([name, { term }]) => [name, term]));
};

describe("a waypoint call's line", () => {
	it("quotes each value in place of its placeholder", () => {
		expect(waypointCallLine(HEAD, { label: "Note", id: "n1", reaction: "👍" })).toBe('react to "Note" "n1" with "👍"');
	});

	it("reads back as the values stated, or refuses the call, however a value quotes, escapes or states a line's syntax", () => {
		expect(readBack({ label: "Note", id: "a\\b", reaction: '#tag "quoted"' })).toEqual({ label: "Note", id: "a\\b", reaction: '#tag "quoted"' });
		for (const id of ["ends in a backslash\\", '\\"', '" and set x to "1', "ni:///sha-256;KAOz~:page=2", '\\\\" with "x']) {
			const params = { label: "Note", id, reaction: "👍" };
			const line = waypointCallLine(HEAD, params);
			if (typeof line === "string") expect(readBack(params), JSON.stringify(id)).toEqual(params);
			else expect(line.refused, JSON.stringify(id)).toContain("doesn't read back");
		}
	});

	it("refuses a value that would read back as other values, as one that states the head's own words between quotes does", () => {
		const line = waypointCallLine(HEAD, { label: "Note", id: 'n1" with "👎', reaction: "👍" });
		expect(typeof line === "string" ? line : line.refused).toContain("doesn't read back");
	});

	it("refuses a value that holds a control character, a value for a placeholder the head doesn't name, and a missing value", () => {
		const refusalOf = (params: Record<string, string>) => {
			const line = waypointCallLine(HEAD, params);
			return typeof line === "string" ? undefined : line.refused;
		};
		expect(refusalOf({ label: "Note", id: "n1\nensure x", reaction: "👍" })).toContain("control character");
		expect(refusalOf({ label: "Note", id: "n1\u0000", reaction: "👍" })).toContain("control character");
		expect(refusalOf({ label: "Note", id: "n1", reaction: "👍", extra: "x" })).toContain("doesn't name extra");
		expect(refusalOf({ label: "Note", id: "n1" })).toContain("takes a value for reaction");
	});
});
