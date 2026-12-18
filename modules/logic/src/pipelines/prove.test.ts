/**
 * A proof that stops on an exception fails its line with the line and the cause, ends each record it opened, and leaves the
 * features after it to run. The engine below yields until's wait for the line that applies a waypoint once the line's node
 * opens, as an engine that reads the line as until yields it: the record of AGENTS.md's scoping example, which once ended
 * actuality with a duration it couldn't read. The step program and the prover then come from different builds.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { DEF_PROTO_OPTIONS, failWithDefaults, respondingPrompter, testWithWorld, warmSteppers, worldPrompted } from "@haibun/core/lib/test/lib.js";
import DebuggerStepper from "@haibun/core/steps/debugger-stepper.js";
import { LogicStepper } from "@haibun/core/lib/test/logic-stepper.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { AStepper, READING, type IHasCycles, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { CONTINUE_AFTER_ERROR, RECORDED_STATUS } from "@haibun/core/lib/domains/protocol.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { DIFFERENT_BUILDS, EFFECT } from "../domains/logic.js";
import type { TLogicEngine } from "../ports.js";
import { logicEngine, reasoner } from "../root.js";
import { proverOf } from "./prove.js";

const OUTCOME = "Variable changed by waypoint";
/** The line that opens its node and then requests the waypoint's outcome. */
const LINE = `not that ${OUTCOME}`;
const SCOPING = `set v to 1\n${FEATURE_HEADING.wayfare}: Demonstrate scoping\nset v to 2\nwaypoint ${OUTCOME} with variable v is 2\n${LINE}\nvariable v is 2`;

/** The engine of the process, which yields until's wait at the line's position once the line that reads as a negation opens its node. */
function waitingAt(engine: TLogicEngine): TLogicEngine {
	const applying = new Set<string>();
	return {
		...engine,
		prove: (top, term) => {
			if (term.startsWith(`${READING.notThat}(`)) applying.add(top);
			return engine.prove(top, term);
		},
		resume: (top, outcome) => {
			if (!applying.delete(top)) return engine.resume(top, outcome);
			return { need: EFFECT.wait, path: [], request: { node: "n1", attempt: 1 } };
		},
	};
}

/** Proves each feature's lines through the engine that yields a wait for the waypoint's line. */
class WaitingEngine extends AStepper implements IHasCycles {
	description = "Proves through an engine that yields until's wait for the line that applies a waypoint";
	cycles = {
		startFeature: async () => {
			this.getWorld().runtime.prover = proverOf(waitingAt(await logicEngine()), reasoner(), []);
		},
	};
	steps = declareSteps({});
}

beforeAll(() => warmSteppers([Haibun, TestSteps, VariablesStepper, WayfareStepper, WaitingEngine, LogicStepper]));

describe("a proof that stops on an exception", () => {
	it("fails its line with the line and the cause, ends the line's record, and the next feature runs", async () => {
		const features = [
			{ path: "/features/scoping", content: SCOPING },
			{ path: "/features/after", content: "passes" },
		];
		const options = { ...DEF_PROTO_OPTIONS, options: { ...DEF_PROTO_OPTIONS.options, [CONTINUE_AFTER_ERROR]: true } };
		const result = await failWithDefaults(features, [Haibun, TestSteps, VariablesStepper, WayfareStepper, WaitingEngine, LogicStepper], options);
		expect(result.failure?.error.message).toContain(`The proof of \`${LINE}\` tries again a step that doesn't read as until. ${DIFFERENT_BUILDS}`);
		const ran = result.featureResults.map(({ ok }) => ok);
		expect(ran, "the features after it run").toEqual([false, true]);
		const steps = await readUpTo(result.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		const line = steps.find((step) => step[SEQ_PATH_FIELD.stepText] === LINE);
		expect(line?.[SEQ_PATH_FIELD.actionStatus], "the line's record ends").toBe(RECORDED_STATUS.failed);
	});
});

describe("a debugger's command under a line", () => {
	it("takes a path apart from each record of the line's proof, so each keeps its own record", async () => {
		// The debugger's first prompt responds with a command, and each prompt after it with `continue`.
		const world = worldPrompted(respondingPrompter((at) => (at === 0 ? "passes" : "continue")));
		const result = await testWithWorld(world, [{ path: "/features/debugged", content: "debug step by step\nnot that fails" }], [Haibun, TestSteps, DebuggerStepper, LogicStepper]);
		expect(result.ok).toBe(true);
		const steps = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		const pathOf = (text: string) => steps.filter((step) => step[SEQ_PATH_FIELD.stepText] === text).map((step) => step.id);
		const [command, node] = [pathOf("passes"), pathOf("fails")];
		expect(command, "the debugger's command keeps its record").toHaveLength(1);
		expect(node, "the proof's node keeps its record").toHaveLength(1);
		expect(command).not.toEqual(node);
	});
});
