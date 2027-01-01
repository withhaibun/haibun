/**
 * A feature's waypoints, read from its resolved steps before it runs: what it uses through an `ensure`, an outcome alone, a background's
 * waypoint and the waypoints a proof names, closed over the proofs and ending where an outcome repeats; what it defines; and what it
 * establishes, a waypoint whose rule it states without a wayfare. A line that ensures a statement that isn't a waypoint's outcome is stated as unreached.
 */
import { REMEDY } from "../../domains/refusal-terms.js";
import { VERDICT } from "../../domains/protocol.js";
import { describe, expect, it } from "vitest";
import { Resolver } from "../pipelines/resolver.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { getDefaultWorld } from "../../test/lib.js";
import { createSteppers, setStepperWorldsAndDomains } from "../../domains/util.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import { waypointTestCase } from "../../domains/earl.js";
import { FEATURE_WAYPOINTS_LEVEL, FeatureWaypointsSchema } from "../domains/feature-waypoints.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { featureWaypointsNode, featureWaypoints, holdsRelationsOf, statedSteps, waypointCycleRefusal, waypointCycles } from "./feature-waypoints.js";
import { OPEN_DECLARATION } from "../../transport/domains/rpc-wire.js";
import type { TDeclaredLine } from "../../domains/source-link.js";
import { itemAt } from "../../domains/item-at.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { unusedSteps } from "./chain-lint.js";
import { LINT_FINDING } from "../../domains/goal-resolution.js";

const LIBRARY = "/backgrounds/library.feature";
const FEATURE = "/features/reaches.feature";

const LIBRARY_LINES = [
	'given opened as "yes"',
	'waypoint The door is open with variable opened is "yes"',
	"waypoint The room is lit with variable lit is set",
	"waypoint The house is ready with The door is open",
	"waypoint Ring with Ring",
];

/** The library's rules and the feature `content` states, resolved. */
async function resolved(libraryLines: readonly string[], content: string) {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper]);
	await setStepperWorldsAndDomains(steppers, world);
	const library = [`${FEATURE_HEADING.wayfare}: Library`, ...libraryLines].join("\n");
	const [, feature] = new Resolver(steppers, []).resolveStepsFromFeatures(
		asExpandedFeatures([
			{ path: LIBRARY, content: library },
			{ path: FEATURE, content },
		]),
	);
	const wayfare = steppers.find((stepper) => stepper instanceof WayfareStepper) as WayfareStepper;
	return { world, wayfare, feature, rules: wayfare.waypointRules() };
}

/** The waypoints of the feature `content` states, beside the library's rules. */
async function reached(content: string) {
	const { feature, rules } = await resolved(LIBRARY_LINES, content);
	if (feature === undefined) throw new Error("the Resolver didn't return the feature the test states after its library");
	return featureWaypoints(`${feature.base}${feature.path}`, feature.featureSteps, rules);
}

/** The outcomes of each cycle among the rules the library's lines and a feature's lines state. */
async function cyclesOf(libraryLines: readonly string[], content = "") {
	const { rules } = await resolved(libraryLines, content);
	return waypointCycles(rules).map((cycle) => cycle.map(({ outcome }) => outcome));
}

describe("the steps a feature states", () => {
	it("holds the steps of its lines, of the statements they nest, and of the proofs and the wayfares of the waypoints they apply", async () => {
		const { feature } = await resolved(LIBRARY_LINES, "ensure The house is ready");
		if (feature === undefined) throw new Error("the Resolver didn't return the feature the test states after its library");
		const variables = new VariablesStepper();
		const stated = statedSteps(feature.featureSteps);
		expect(stated, "the proof of a waypoint the house's proof applies").toContain(stepMethodName(variables, "is"));
		expect(stated, "the wayfare of that waypoint").toContain(stepMethodName(variables, "given"));
		expect(unusedSteps([variables], stated)).toMatchObject([{ kind: LINT_FINDING.UNUSED_STEP, stepperName: VariablesStepper.name }]);
		expect(unusedSteps([variables], stated).flatMap((found) => (found.kind === LINT_FINDING.UNUSED_STEP ? found.steps.map(({ stepName }) => stepName) : []))).toEqual(
			Object.keys(variables.steps).filter((stepName) => !stated.has(stepMethodName(variables, stepName))),
		);
		expect(unusedSteps([variables], new Set(Object.keys(variables.steps).map((stepName) => stepMethodName(variables, stepName)))), "a stepper whose steps are all stated").toEqual(
			[],
		);
	});
});

describe("a feature's waypoints", () => {
	it("uses what it ensures and what an outcome alone applies, closed over the proofs they name, and ends where an outcome repeats", async () => {
		const found = await reached(["ensure The house is ready", "Ring"].join("\n"));
		expect(found.uses.sort()).toEqual(["Ring", "The door is open", "The house is ready"]);
		expect(found.outcomes.sort(), "the outcome of each waypoint it uses").toEqual(["Ring", "The door is open", "The house is ready"]);
		expect(found.unreached).toEqual([]);
	});

	it("defines each waypoint it states, and establishes one it states without a wayfare", async () => {
		const found = await reached(
			[`${FEATURE_HEADING.wayfare}: Own`, "waypoint Proved here with variable here is set", 'given there as "yes"', 'waypoint Made here with variable there is "yes"'].join("\n"),
		);
		expect(found.defines.sort()).toEqual(["Made here", "Proved here"]);
		expect(found.establishes).toEqual(["Proved here"]);
	});

	it("states a line that ensures a statement that isn't a waypoint's outcome as unreached", async () => {
		const line = "ensure variable lit is set";
		const found = await reached(line);
		expect(found.unreached).toEqual([line]);
	});

	it("has each unreached line of an actuality's features among the findings of its chain", async () => {
		const line = "ensure variable lit is set";
		const { wayfare, feature } = await resolved(["waypoint The room is lit with variable lit is set"], `ensure The room is lit\n${line}`);
		if (feature === undefined) throw new Error("the Resolver didn't return the feature the test states after its library");
		await wayfare.cycles.startActuality?.([feature]);
		expect(wayfare.chainFindings([]).filter(({ kind }) => kind === LINT_FINDING.UNREACHED_WAYPOINT)).toEqual([{ kind: LINT_FINDING.UNREACHED_WAYPOINT, feature: FEATURE, line }]);
	});

	it("states its relations as the record of the feature's waypoints, which changes where a relation changes", () => {
		const at = "2026-01-01T00:00:00.000Z";
		const relations = { uses: ["A"], outcomes: ["A"], defines: ["B"], establishes: [], unreached: [] };
		const record = FeatureWaypointsSchema.parse(featureWaypointsNode({ path: FEATURE, name: "reaches", sourcePath: `p${FEATURE}` }, relations, at));
		expect(record).toEqual({
			id: FEATURE,
			name: "reaches",
			sourcePath: `p${FEATURE}`,
			uses: [waypointTestCase("A").id],
			defines: [waypointTestCase("B").id],
			establishes: [],
			generatedAtTime: at,
			accessLevel: FEATURE_WAYPOINTS_LEVEL,
		});
		const later = FeatureWaypointsSchema.parse(featureWaypointsNode({ path: FEATURE, name: "reaches", sourcePath: `p${FEATURE}` }, relations, "2026-01-02T00:00:00.000Z"));
		expect(holdsRelationsOf(record, later)).toBe(true);
		const moved = FeatureWaypointsSchema.parse(featureWaypointsNode({ path: FEATURE, name: "reaches", sourcePath: `p${FEATURE}` }, { ...relations, establishes: ["B"] }, at));
		expect(holdsRelationsOf(record, moved)).toBe(false);
	});
});

describe("a cycle of waypoints", () => {
	it("is a waypoint whose proof applies itself, directly or through other waypoints", async () => {
		expect(await cyclesOf(["waypoint Ring with Ring"])).toEqual([["Ring"]]);
		expect(await cyclesOf(["waypoint The ring is closed with The link is made", "waypoint The link is made with The ring is closed"])).toEqual([
			["The ring is closed", "The link is made"],
		]);
	});

	it("is followed through a statement a line nests and through a wayfare's lines", async () => {
		expect(await cyclesOf(["waypoint Ring with ensure Ring"])).toEqual([["Ring"]]);
		const lines = ["Link", "waypoint Ring with variable ring is set", `${FEATURE_HEADING.wayfare}: Link`, "waypoint Link with Ring"];
		expect(await cyclesOf(lines), "Ring's wayfare runs Link, whose proof applies Ring").toEqual([["Ring", "Link"]]);
	});

	it("isn't a waypoint that two others apply, or a feature's line that applies a waypoint", async () => {
		expect(
			await cyclesOf(
				LIBRARY_LINES.filter((line) => !line.includes("Ring")),
				"ensure The house is ready",
			),
		).toEqual([]);
		expect(await cyclesOf(["waypoint Lit with variable lit is set", "waypoint Both with Lit", "waypoint Either with Lit"])).toEqual([]);
	});

	it("is refused, naming each waypoint and where it is stated, with a remedy that opens the first declaration whose line links", async () => {
		const { rules } = await resolved(["waypoint The ring is closed with The link is made", "waypoint The link is made with The ring is closed"], "");
		const cycles = waypointCycles(rules);
		const { path } = itemAt(rules, 0).source;
		const linkOf = ({ lineNumber }: TDeclaredLine) => ({
			package: "@haibun/example",
			path: "library.feature",
			line: lineNumber,
			href: `https://example.org/library.feature#L${lineNumber}`,
		});
		const refusal = waypointCycleRefusal(cycles, linkOf);
		expect(refusal.error).toContain(`"The ring is closed" (${path}:2) applies "The link is made" (${path}:3) applies "The ring is closed" (${path}:2)`);
		expect(refusal.remedy).toEqual({ do: OPEN_DECLARATION, source: linkOf({ path, lineNumber: 2 }) });
		const onlySecond = (line: TDeclaredLine) => (line.lineNumber === 3 ? linkOf(line) : undefined);
		expect(waypointCycleRefusal(cycles, onlySecond).remedy, "a line that doesn't link is passed over").toEqual({ do: OPEN_DECLARATION, source: linkOf({ path, lineNumber: 3 }) });
		expect(
			waypointCycleRefusal(cycles, () => undefined),
			"a feature a package doesn't hold doesn't link a declaration, so the remedy names where each rule is stated",
		).toMatchObject({ error: refusal.error, remedy: { do: REMEDY.instruct, instruction: expect.stringContaining(path) }, verdict: VERDICT.refuted });
	});
});
