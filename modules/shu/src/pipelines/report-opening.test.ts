/** Which of the addresses its feature's calls stated a report opens at. */
import { describe, expect, it } from "vitest";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { OPENS_AT, ReportOpening } from "./report-opening.js";

const [BAKERS, MILLERS] = ["https://example.org/groups/bakers", "https://example.org/groups/millers"];
/** Runs `within` as a caller that reads at `level`, and, where it is stated, only the confidential records of `audience`. */
const reading = <T>(level: Visibility, audience: string | undefined, within: () => T): T =>
	runInCall(callerAt({ held: [readAction(level)], principal: undefined, ...(audience === undefined ? {} : { audience }) }), within);

describe.each(Object.values(OPENS_AT))("the %s a report opens at", (kind) => {
	const opening = new ReportOpening();
	const said: [string, Visibility, string | undefined][] = [
		[Access.unrestricted, Access.unrestricted, undefined],
		["millers", Access.confidential, MILLERS],
		["bakers' first", Access.confidential, BAKERS],
		["bakers", Access.confidential, BAKERS],
	];
	for (const [value, level, audience] of said) reading(level, audience, () => opening.state(kind, value, level));

	it.each([
		["a reader of unrestricted records", Access.unrestricted, undefined, Access.unrestricted],
		["the instance", undefined, undefined, "bakers"],
	] as const)("is the last one %s reads", (_name, level, audience, value) => {
		const last = () => opening.last(kind);
		expect(level === undefined ? last() : reading(level, audience, last)).toBe(value);
	});

	it("is the last one stated in a reader's own audience, or by a call that no audience confines", () => {
		const confined = new ReportOpening();
		for (const [value, level, audience] of said) reading(level, audience, () => confined.state(kind, value, level));
		const last = () => confined.last(kind);
		expect([
			reading(Access.confidential, BAKERS, last),
			reading(Access.confidential, MILLERS, last),
			reading(Access.confidential, undefined, last),
			reading(Access.unrestricted, undefined, last),
		]).toEqual(["bakers", "millers", "bakers", Access.unrestricted]);
	});
});
