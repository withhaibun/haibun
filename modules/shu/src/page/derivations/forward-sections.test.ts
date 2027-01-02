/** The forward direction's sections: why a domain is listed in one, in a sentence, and what a section states where the read lists the nearest alone. */
import { describe, expect, it } from "vitest";
import { LackingSchema, OUTCOME, outcomeAddress, REACHABLE, ReachableSchema, type TReachedOutcome } from "@haibun/core/lib/domains/holdings.js";
import { LACK } from "@haibun/core/lib/domains/lacks.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { UnificationSchema } from "@haibun/core/lib/domains/goal-resolution.js";
import { holdingsShown } from "../../test/holdings-fixture.js";
import { offeredSteps, unknownGoal } from "../../test/unification-fixture.js";
import { accessNeeded } from "./access-needed.js";
import { forwardSectionsOf, reachableSaid } from "./forward-sections.js";
import { FORWARD, goalDeclared, type TEntrySources, unificationGraphOf } from "./unification-entries.js";

const step = (stepName: string, from: string[] = [], supplies: string[] = []) => ({
	method: stepMethodName("Acts", stepName),
	stepperName: "Acts",
	stepName,
	from,
	lacks: supplies.map((domain) => ({ kind: LACK.domain, domain })),
});
const outcomeOf = (domain: string) => ({ kind: OUTCOME.domain, domain });
const reachable = (total: number, domains: { domain: string; round: number; by: ReturnType<typeof step>[]; path?: ReturnType<typeof step>[] }[]) =>
	ReachableSchema.parse({
		total,
		saturated: false,
		outcomes: domains.map(({ domain, ...reached }) => ({ outcome: outcomeOf(domain), path: reached.by.slice(0, 1), ...reached, label: REACHABLE })),
	});
const lacking = (steps: { stepName: string; requires: string; domains: string[] }[], total = steps.length) =>
	LackingSchema.parse({
		total,
		saturated: false,
		steps: steps.map(({ stepName, requires, domains }) => {
			const last = { ...step(stepName), lacks: [{ kind: LACK.action, action: requires }] };
			return { ...last, round: 1, outcomes: domains.map(outcomeOf), path: [last] };
		}),
	});
const asDomain = (domain: string): string => domain;
const sources: TEntrySources = { typeOf: asDomain, declaredOf: () => undefined, steps: [] };
const { entries } = unificationGraphOf(UnificationSchema.parse(offeredSteps("1790000000000-1", { goals: ["report", "letter", "stamp"].map(unknownGoal) })), sources);
const entryOf = (outcome: TReachedOutcome) => {
	const listed = entries.find(({ address }) => address === outcomeAddress(outcome));
	return listed ?? (outcome.kind === OUTCOME.domain ? goalDeclared(outcome.domain, entries, sources) : undefined);
};

describe("why a domain is reachable", () => {
	it.each([
		["a step that takes nothing", { round: 1, by: [step("write")] }, "1 step away: run write"],
		[
			"what a step takes, and what its caller supplies",
			{ round: 1, by: [step("post", ["letter", "stamp"], ["address"])] },
			"1 step away: run post (uses letter and stamp; you enter address)",
		],
		[
			"each step of the path, and what its caller supplies along it once",
			{ round: 2, by: [step("post", ["letter"], ["address"])], path: [step("write", ["paper"], ["words", "address"]), step("post", ["letter"], ["address"])] },
			"2 steps away: run write, then post (uses letter; you enter words and address)",
		],
		["one other step that returns it", { round: 1, by: [step("write"), step("print")] }, "1 step away: run write. 1 other step produces it too"],
		["the count of the other steps", { round: 1, by: [step("write"), step("print"), step("copy")] }, "1 step away: run write. 2 other steps produce it too"],
	])("states %s", (_what, stated, said) => {
		expect(reachableSaid(itemAt(reachable(1, [{ domain: "report", ...stated }]).outcomes, 0), asDomain)).toBe(said);
	});
});

describe("the sections of the forward direction", () => {
	it("hold each goal's own entry, with why it is listed in place of why it holds its verdict", () => {
		const held = holdingsShown({}, { reachable: reachable(1, [{ domain: "report", round: 1, by: [step("write")] }]) });
		const [section, ...others] = forwardSectionsOf(held, entryOf, asDomain);
		expect(others, "a direction that finds nothing one action away has no section for it").toEqual([]);
		const own = entries.find(({ address }) => address === "report");
		expect(section?.entries).toEqual([{ ...own, section: FORWARD.reachable, why: "1 step away: run write" }]);
	});

	it("list a domain that two steps would reach once, with the nearer one's action", () => {
		const held = holdingsShown(
			{},
			{
				lacking: lacking([
					{ stepName: "sign", requires: "Acts:sign", domains: ["letter"] },
					{ stepName: "seal", requires: "Acts:seal", domains: ["letter", "stamp"] },
				]),
			},
		);
		expect(forwardSectionsOf(held, entryOf, asDomain).map(({ key, entries: listed }) => [key, listed.map(({ why }) => why)])).toEqual([
			[FORWARD.lacking, ["needs the permission Acts:sign; then run sign", "needs the permission Acts:seal; then run seal"]],
		]);
	});

	it("say of a step whose call a quorum decides that it needs a granted change request", () => {
		expect(accessNeeded([{ kind: LACK.attestations, invokedBy: stepMethodName("Autonomic", "invokeGranted") }])).toBe("needs a change request that is granted");
	});

	it("state how many more there are where the read lists the nearest alone", () => {
		const held = holdingsShown({}, { reachable: reachable(240, [{ domain: "report", round: 1, by: [step("write")] }]) });
		expect(forwardSectionsOf(held, entryOf, asDomain)[0]?.holds).toContain("These are the nearest 1 of 240 results.");
	});

	it("list a goal that the unification was last read before, by what its declaration states", () => {
		const held = holdingsShown({}, { reachable: reachable(1, [{ domain: "later", round: 1, by: [step("write")] }]) });
		const listed = forwardSectionsOf(held, entryOf, asDomain)[0]?.entries;
		expect(listed).toEqual([expect.objectContaining({ address: "later", name: "later", state: VERDICT.unknown, why: "1 step away: run write" })]);
	});

	it("list the criterion of a waypoint by its own entry, and leave out one the unification was last read before", () => {
		const [entry] = entries;
		const reached = (criterion: string) => ({ outcome: { kind: OUTCOME.criterion, criterion }, label: REACHABLE, round: 1, by: [step("air")], path: [step("air")] });
		const held = holdingsShown({}, { reachable: ReachableSchema.parse({ total: 2, saturated: false, outcomes: [reached(String(entry?.address)), reached("TestCase:later")] }) });
		expect(forwardSectionsOf(held, entryOf, asDomain)[0]?.entries).toEqual([{ ...entry, section: FORWARD.reachable, why: "1 step away: run air" }]);
	});
});
