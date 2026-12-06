/**
 * A waypoint as a standing query: a waypoint whose one proof line the read rule accepts registers that line's statement, a waypoint whose
 * proof isn't a read states the read rule's typed cause, and so does a waypoint that takes arguments or states no proof. A
 * registration of the statement the store holds already writes nothing, and the entries read each waypoint's standing query by its name,
 * with the verdict of its last evaluation.
 */
import { describe, expect, it } from "vitest";
import { Resolver } from "./resolver.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { getDefaultWorld } from "../../test/lib.js";
import { createSteppers, setStepperWorldsAndDomains } from "../../domains/util.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { UNREAD_ISSUE } from "../../steps/derivations/read-statement.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { INVALIDATION_DOMAINS, STANDING_QUERY_LABEL } from "../../records/domains/invalidation.js";
import { readUpTo } from "../../records/pipelines/record-reads.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { itemAt } from "../../domains/item-at.js";
import { VERDICT } from "../../domains/protocol.js";
import { NODE_KEY } from "../../records/domains/unit.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { registerWaypointQuery, UNWATCHED_ISSUE, waypointQueries, waypointQuery } from "./waypoint-queries.js";

const AT = new Date("2026-12-06T00:00:00.000Z");
const LIBRARY = [
	`${FEATURE_HEADING.wayfare}: Library`,
	'set door to "open"',
	'waypoint The door is open with variable door is "open"',
	'waypoint The door is painted with set colour to "red"',
	"waypoint The {room} is lit with variable lit is set",
	"waypoint Nothing proves it",
].join("\n");

/** The world, the steppers and the rules of the library, resolved. */
async function library() {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
	await setStepperWorldsAndDomains(steppers, world);
	await new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "/backgrounds/library.feature", content: LIBRARY }]));
	const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
	const rule = (outcome: string) =>
		itemAt(
			wayfare.waypointRules().filter((one) => one.outcome === outcome),
			0,
		);
	return { world, steppers, rule };
}

describe("a waypoint as a standing query", () => {
	it("registers the statement of a proof that reads, and states the typed cause of one that writes, takes arguments or states no proof", async () => {
		const { world, steppers, rule } = await library();
		expect(waypointQuery(world, steppers, rule("The door is open"))).toMatchObject({ statement: { line: 'variable door is "open"' } });
		expect(waypointQuery(world, steppers, rule("The door is painted"))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, issue: UNREAD_ISSUE.notRead } });
		expect(waypointQuery(world, steppers, rule("The {room} is lit"))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNWATCHED_ISSUE.takesArguments } });
		expect(waypointQuery(world, steppers, rule("Nothing proves it"))).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field: "proof", issue: UNREAD_ISSUE.unproved } });
	});

	it("writes a registration once for one statement, and reads each waypoint's standing query by its name", async () => {
		const { world, steppers, rule } = await library();
		const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
		const query = waypointQuery(world, steppers, rule("The door is open"));
		if ("refused" in query) throw new Error("the door's proof reads");
		await registerWaypointQuery(store, "The door is open", query.statement, AT);
		const [held] = await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10);
		await registerWaypointQuery(store, "The door is open", query.statement, new Date(AT.getTime() + 1_000));
		expect(await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10), "the second registration writes nothing").toEqual([held]);
		const queries = await waypointQueries(store, ["The door is open", "The door is painted"]);
		expect([...queries.keys()]).toEqual(["The door is open"]);
		expect(queries.get("The door is open")).toEqual({ address: { persistedAs: STANDING_QUERY_LABEL, id: held?.id }, evaluatedBy: null, verdict: null });
		await store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, id: held?.id, verdict: VERDICT.refuted, readKeys: [] });
		const evaluated = (await waypointQueries(store, ["The door is open"])).get("The door is open");
		expect(evaluated?.verdict, "the verdict of its last evaluation, with its cause").toEqual({
			verdict: VERDICT.refuted,
			cause: 'the standing query\'s last evaluation of `variable door is "open"` states refuted',
		});
	});
});
