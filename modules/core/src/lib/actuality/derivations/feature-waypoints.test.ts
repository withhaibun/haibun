/**
 * A feature's waypoints, read from its resolved steps before it runs: what it uses through an `ensure`, a head alone, a background's
 * waypoint and the waypoints a proof names, closed over the proofs and ending where a head repeats; what it defines; and what it
 * establishes, a waypoint whose rule it states without a wayfare. A line whose waypoint is built at run time is stated as unreached.
 */
import { describe, expect, it } from "vitest";
import { Resolver } from "../pipelines/resolver.js";
import { findFeatureStepsFromStatement } from "../pipelines/resolver.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { getDefaultWorld } from "../../test/lib.js";
import { createSteppers, setStepperWorldsAndDomains } from "../../domains/util.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import { WAYPOINT_TERMS } from "../../domains/vocabularies.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { FEATURE_WAYPOINTS_GRAPH, featureWaypointQuads, featureWaypoints, unreachedWaypoints } from "./feature-waypoints.js";
import { LINT_FINDING } from "../../domains/goal-resolution.js";

const LIBRARY = "/backgrounds/library.feature";
const FEATURE = "/features/reaches.feature";

/** The waypoints of the feature `content` states, beside the library's rules. */
async function reached(content: string) {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
	await setStepperWorldsAndDomains(steppers, world);
	const library = [
		`${FEATURE_HEADING.wayfare}: Library`,
		'set opened to "yes"',
		'waypoint The door is open with variable opened is "yes"',
		"waypoint The room is lit with variable lit is set",
		"waypoint The house is ready with The door is open",
		"waypoint Ring with Ring",
	].join("\n");
	const [, feature] = await new Resolver(steppers, []).resolveStepsFromFeatures(
		asExpandedFeatures([
			{ path: LIBRARY, content: library },
			{ path: FEATURE, content },
		]),
	);
	const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
	const resolve = (statement: string, path?: string) => findFeatureStepsFromStatement(statement, steppers, world, path, [0]);
	return featureWaypoints(`${feature?.base}${feature?.path}`, feature?.featureSteps ?? [], wayfare.waypointRules(), resolve);
}

describe("a feature's waypoints", () => {
	it("uses what it ensures and what a head alone applies, closed over the proofs they name, and ends where a head repeats", async () => {
		const found = await reached(["ensure The house is ready", "Ring"].join("\n"));
		expect(found.uses.sort()).toEqual(["Ring", "The door is open", "The house is ready"]);
		expect(found.unreached).toEqual([]);
	});

	it("defines each waypoint it states, and establishes one it states without a wayfare", async () => {
		const found = await reached(
			[`${FEATURE_HEADING.wayfare}: Own`, "waypoint Proved here with variable here is set", 'set there to "yes"', 'waypoint Made here with variable there is "yes"'].join("\n"),
		);
		expect(found.defines.sort()).toEqual(["Made here", "Proved here"]);
		expect(found.establishes).toEqual(["Proved here"]);
	});

	it("states a line whose waypoint is built at run time as unreached", async () => {
		const found = await reached(['set goal to "The room is lit"', "ensure {goal}"].join("\n"));
		expect(found.unreached).toEqual(["ensure {goal}"]);
		expect(unreachedWaypoints(FEATURE, found)).toEqual([{ kind: LINT_FINDING.UNREACHED_WAYPOINT, feature: FEATURE, line: "ensure {goal}" }]);
	});

	it("states its relations as quads of the waypoint terms", () => {
		expect(featureWaypointQuads(FEATURE, { uses: ["A"], defines: ["B"], establishes: [], unreached: [] }, 1)).toEqual([
			{ subject: FEATURE, predicate: WAYPOINT_TERMS.uses, object: "A", namedGraph: FEATURE_WAYPOINTS_GRAPH, timestamp: 1 },
			{ subject: FEATURE, predicate: WAYPOINT_TERMS.defines, object: "B", namedGraph: FEATURE_WAYPOINTS_GRAPH, timestamp: 1 },
		]);
	});
});
