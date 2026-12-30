/** Which of the addresses its feature's calls stated a report opens at. */
import { describe, expect, it } from "vitest";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { OPENS_AT, ReportOpening } from "./report-opening.js";

const [BAKERS, MILLERS] = ["https://example.org/groups/bakers", "https://example.org/groups/millers"];
/** Runs `within` as a caller that reads at `level`, and, where it is stated, only the private records of `audience`. */
const reading = <T>(level: AccessLevel, audience: string | undefined, within: () => T): T =>
	runInCall(callerAt({ held: [readAction(level)], principal: undefined, ...(audience === undefined ? {} : { audience }) }), within);

describe.each(Object.values(OPENS_AT))("the %s a report opens at", (kind) => {
	const opening = new ReportOpening();
	const said: [string, AccessLevel, string | undefined][] = [
		[Access.public, Access.public, undefined],
		["millers", Access.private, MILLERS],
		["bakers' first", Access.private, BAKERS],
		["bakers", Access.private, BAKERS],
		[Access.opened, Access.opened, undefined],
	];
	for (const [value, level, audience] of said) reading(level, audience, () => opening.state(kind, value, level));

	it.each([
		["a reader of public records", Access.public, undefined, "public"],
		["a reader of opened records", Access.opened, undefined, "opened"],
		["the instance", undefined, undefined, "opened"],
	] as const)("is the last one %s reads", (_name, level, audience, value) => {
		const last = () => opening.last(kind);
		expect(level === undefined ? last() : reading(level, audience, last)).toBe(value);
	});

	it("is the last one stated in a reader's own audience, or by a call that no audience confines", () => {
		const confined = new ReportOpening();
		for (const [value, level, audience] of said.slice(0, 4)) reading(level, audience, () => confined.state(kind, value, level));
		const last = () => confined.last(kind);
		expect([
			reading(Access.private, BAKERS, last),
			reading(Access.private, MILLERS, last),
			reading(Access.private, undefined, last),
			reading(Access.public, undefined, last),
		]).toEqual(["bakers", "millers", "bakers", "public"]);
	});
});
