import { describe, expect, it } from "vitest";
import { waypointCallStatement } from "./waypoint-call-statement.js";
import { waypointDeclared } from "../pipelines/statement-asts.js";
import { waypointPattern } from "../domains/waypoint-pattern.js";
import { phraseValues } from "./named-vars.js";

const OUTCOME = "react to {label} {id} with {reaction}";
/** The line a call of OUTCOME with `params` renders as, or why the call is refused. */
const waypointCallLine = (outcome: string, params: Record<string, string>): string | { refused: string } => {
	const called = waypointCallStatement(outcome, params, {});
	return "refused" in called ? called : called.line;
};
/** Returns the values the line that calls OUTCOME with `params` reads back as. */
const readBack = (params: Record<string, string>): Record<string, unknown> => {
	const line = waypointCallLine(OUTCOME, params);
	if (typeof line !== "string") throw new Error(line.refused);
	const read = phraseValues(waypointPattern(OUTCOME), line);
	return Object.fromEntries(Object.entries(read === undefined ? {} : read).map(([name, { term }]) => [name, term]));
};

describe("a waypoint call's line", () => {
	it("renders the call's statement, each value a literal of its placeholder", () => {
		const called = waypointCallStatement(OUTCOME, { label: "Note", id: "n1", reaction: "👍" }, {});
		expect("refused" in called ? called.refused : called.statement.args.map(({ expr }) => expr)).toEqual(["Note", "n1", "👍"].map((text) => ({ kind: "literal", text })));
	});

	it("quotes each value in place of its placeholder", () => {
		expect(waypointCallLine(OUTCOME, { label: "Note", id: "n1", reaction: "👍" })).toBe('react to "Note" "n1" with "👍"');
	});

	it("reads back as the values stated, or refuses the call, however a value quotes, escapes or states a line's syntax", () => {
		expect(readBack({ label: "Note", id: "a\\b", reaction: '#tag "quoted"' })).toEqual({ label: "Note", id: "a\\b", reaction: '#tag "quoted"' });
		for (const id of ["ends in a backslash\\", '\\"', '" and set x to "1', "ni:///sha-256;KAOz~:page=2", '\\\\" with "x']) {
			const params = { label: "Note", id, reaction: "👍" };
			const line = waypointCallLine(OUTCOME, params);
			if (typeof line === "string") expect(readBack(params), JSON.stringify(id)).toEqual(params);
			else expect(line.refused, JSON.stringify(id)).toContain("doesn't read back");
		}
	});

	it("refuses a value that would read back as other values, as one that states the outcome's own words between quotes does", () => {
		const line = waypointCallLine(OUTCOME, { label: "Note", id: 'n1" with "👎', reaction: "👍" });
		expect(typeof line === "string" ? line : line.refused).toContain("doesn't read back");
	});

	it("refuses a value that holds a control character, a value for a placeholder the outcome doesn't name, and a missing value", () => {
		const refusalOf = (params: Record<string, string>) => {
			const line = waypointCallLine(OUTCOME, params);
			return typeof line === "string" ? undefined : line.refused;
		};
		expect(refusalOf({ label: "Note", id: "n1\nensure x", reaction: "👍" })).toContain("control character");
		expect(refusalOf({ label: "Note", id: "n1\u0000", reaction: "👍" })).toContain("control character");
		expect(refusalOf({ label: "Note", id: "n1", reaction: "👍", extra: "x" })).toContain("doesn't name extra");
		expect(refusalOf({ label: "Note", id: "n1" })).toContain("takes a value for reaction");
	});
});

describe("a waypoint line", () => {
	it("states its outcome and its proof through the waypoint step's pattern, a proof that states `with` or quotes its terms as written", () => {
		expect(waypointDeclared('waypoint Hosts match with matches host with "*.org"')).toEqual({ outcome: "Hosts match", proof: 'matches host with "*.org"' });
		expect(waypointDeclared('waypoint Said with "Le Artiste" is past negotiating on "signed"')).toEqual({ outcome: "Said", proof: '"Le Artiste" is past negotiating on "signed"' });
		expect(waypointDeclared("waypoint Logged in")).toEqual({ outcome: "Logged in" });
		expect(waypointDeclared("set x to 1")).toBeUndefined();
	});
});
