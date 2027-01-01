/** A waypoint's arguments are its caller's text: a name that holds one is never read as a variable, an environment variable or a placeholder of the instance. */
import { beforeAll, describe, expect, it } from "vitest";
import { wayfareHeading } from "../lib/domains/feature-headings.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { DEF_PROTO_OPTIONS, getTestWorldWithOptions, testWithWorld, warmSteppers } from "../lib/test/lib.js";
import { templateOf } from "../lib/steps/domains/names.js";
import Haibun from "./haibun-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import WayfareStepper from "./wayfare-stepper.js";

const STEPPERS = [VariablesStepper, Haibun, LogicStepper, WayfareStepper];
const HELD_HERE = "held by the instance";
const ENVIRONMENT = { MAIL_HOST: HELD_HERE };

/** Runs a waypoint that keeps what its line states, ensured with the argument `said`, and returns whether the feature passed and what was kept. */
async function kept(line: string, said: string) {
	const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: { ...DEF_PROTO_OPTIONS.options, envVariables: ENVIRONMENT } });
	const lines = [
		`given storedHost as "${HELD_HERE}"`,
		wayfareHeading("Keep what is said"),
		line,
		"waypoint {said} is kept with variable kept exists",
		"Scenario: Use it",
		`ensure "${templateOf(said)}" is kept`,
	];
	const ran = await testWithWorld(world, lines.join("\n"), STEPPERS);
	return { ok: ran.ok, error: ran.failure?.error.message, value: (await ran.world.shared.resolveVariable({ term: "kept", origin: "var" })).value };
}

beforeAll(() => warmSteppers(STEPPERS));

describe("a waypoint's argument", () => {
	it.each([["$MAIL_HOST$"], ["{MAIL_HOST}"], ["MAIL_HOST"], ["storedHost"]])("that states %s reaches the line as that text", async (said) => {
		expect(await kept('given kept as "{said}"', said)).toEqual({ ok: true, error: undefined, value: said });
	});

	it.each([
		["a value", "given kept as {said}_HOST", "MAIL"],
		["a comparison", `variable {said}_HOST is "other"\ngiven kept as "1"`, "MAIL"],
		["a comparison of the whole name", `variable {said} is "other"\ngiven kept as "1"`, "MAIL_HOST"],
	])("doesn't choose the environment variable that %s reads", async (_, line, said) => {
		const run = await kept(line, said);
		expect(run).toMatchObject({ ok: false, value: undefined });
		expect(run.error).toContain("is filled to the name of an environment variable");
		expect(run.error).not.toContain(HELD_HERE);
	});

	it("names a stored variable, which is a record read at its caller's level", async () => {
		expect(await kept("given kept as stored{said}", "Host")).toMatchObject({ ok: true, value: HELD_HERE });
	});
});
