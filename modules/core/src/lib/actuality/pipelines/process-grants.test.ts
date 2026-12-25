import { READS_NOTHING_ITSELF } from "../../domains/actions.js";
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, PROCESS_GRANT, type CStepper } from "../../steps/domains/stepper.js";
import { actionOK } from "../../domains/util.js";
import { createSteppers, setStepperWorldsAndDomains } from "../../domains/util.js";
import { getDefaultWorld } from "../../test/lib.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { FEATURE_HEADING } from "../../domains/feature-headings.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import WayfareStepper from "../../../steps/wayfare-stepper.js";
import { Resolver } from "./resolver.js";
import { reachedGrants, runGrants } from "./process-grants.js";

/** Steps that start a process and read whether it responds, each declaring the child process it starts, and a step that starts none. */
class Processes extends AStepper {
	description = "Starts a process, reads whether it responds, and reads a clock";
	steps = declareSteps({
		startProcess: { gwta: "start a process", description: "Starts a process", processGrants: [PROCESS_GRANT.childProcess], action: () => actionOK() },
		processResponds: {
			gwta: "process responds",
			description: "Reads whether the process responds",
			processGrants: [PROCESS_GRANT.childProcess],
			contract: {},
			action: () => actionOK(),
		},
		readClock: { capability: READS_NOTHING_ITSELF, gwta: "read the clock", description: "Reads the clock", contract: {}, action: () => actionOK() },
	});
}

/** A stepper whose every run loads an addon, and which serves step calls. */
class Serving extends AStepper {
	description = "Serves calls to steps a caller names";
	processGrants = [PROCESS_GRANT.addons];
	servesStepCalls = true;
	steps = declareSteps({});
}

const LIBRARY = "/backgrounds/library.feature";
const LIBRARY_LINES = [`${FEATURE_HEADING.wayfare}: Start`, "start a process", "waypoint Started with process responds"];

/** The grants a run of the feature `lines` states needs, beside the library's waypoint, with `steppers` loaded beside the core's. */
async function grantsOf(lines: readonly string[], extra: readonly CStepper[] = []) {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, WayfareStepper, Processes, ...extra]);
	await setStepperWorldsAndDomains(steppers, world);
	const resolver = new Resolver(steppers, []);
	const [library] = asExpandedFeatures([{ path: LIBRARY, content: LIBRARY_LINES.join("\n") }]);
	const [feature] = asExpandedFeatures([{ path: "/features/run.feature", content: lines.join("\n") }]);
	if (library === undefined || feature === undefined) throw new Error("the test states a library and a feature");
	resolver.resolveStepsFromFeatures([library]);
	const [resolved] = resolver.resolveStepsFromFeatures([feature]);
	if (resolved === undefined) throw new Error("the Resolver didn't return the feature");
	return runGrants(steppers, [reachedGrants(steppers, resolved.featureSteps)]);
}

describe("the process grants of a run", () => {
	it("holds none where its features state no step that declares one", async () => {
		expect(await grantsOf(["read the clock"])).toEqual([]);
	});

	it("holds the grant of a step its features state, and only that", async () => {
		expect(await grantsOf(["read the clock", "start a process"])).toEqual([PROCESS_GRANT.childProcess]);
	});

	it("holds the grant of a step a waypoint's proof or wayfare reaches, where a line applies the waypoint", async () => {
		expect(await grantsOf(["ensure Started"])).toEqual([PROCESS_GRANT.childProcess]);
	});

	it("holds the grant of a step a statement holds, though the statement runs on another host", async () => {
		expect(await grantsOf(["on host 2, start a process"])).toEqual([PROCESS_GRANT.childProcess]);
	});

	it("holds its steppers' grants, and every step's where a stepper serves step calls a caller names", async () => {
		expect((await grantsOf(["read the clock"], [Serving])).sort()).toEqual([PROCESS_GRANT.addons, PROCESS_GRANT.childProcess].sort());
	});
});
