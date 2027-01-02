/**
 * An agent finds a waypoint as it finds a step. `WAYS` is each way a caller finds a step in what an instance declares, and each way
 * runs over a step and over a waypoint, so a way that finds one kind and not the other fails.
 */
import { describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { WayfareStepper } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";
import { ENTRY_KIND, waypointMethod } from "../lib/steps/domains/waypoint-call.js";
import { runRegistry } from "../lib/steps/pipelines/step-registry.js";
import { waypointsNamedAlikeRefusal } from "../lib/steps/pipelines/waypoint-tools.js";
import { StepCalls } from "../lib/steps/pipelines/call-step.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "../lib/domains/capability-context.js";
import { DeclaredSteps } from "../lib/steps/pipelines/discover-steps.js";
import { MATCHING_METHOD, SHOW_STEP_DEFINITIONS_LINE, readStepDefinitions, toolDefinition } from "../lib/steps/domains/step-discovery.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { lackedAction } from "../lib/domains/actions.js";
import { stepMethodName } from "../lib/steps/domains/step-method.js";
import { DOMAIN_TEXT } from "../lib/domains/domains.js";
import { OK, VERDICT, verdictOf } from "../lib/domains/protocol.js";
import type { TWorld } from "../lib/actuality/domains/world.js";

/** The name MCP's specification states for a tool: letters, digits, underscores, hyphens and dots, up to 128 of them. */
const MCP_TOOL_NAME = /^[A-Za-z0-9_.-]{1,128}$/;

const WAVE = `wave a hand to {who: ${DOMAIN_TEXT}}`;
class Greeter extends AStepper {
	description = "Greets people";
	steps = declareSteps({
		wave: { gwta: WAVE, description: "Raises a hand in salute", action: () => OK },
		nod: { exact: "nod to the room", description: "Lowers the head once", action: () => OK },
	});
}

const OUTCOME = "Greeted {who}";
const TITLE = "Welcome a visitor";
const content = [wayfareHeading(TITLE), "given greeted as {who}", `waypoint ${OUTCOME} with variable greeted is {who}`].join("\n");

/** An entry a caller looks for: its kind, its method, the line it is stated by, a word of its description, and its parameter. */
type TSought = { kind: (typeof ENTRY_KIND)[keyof typeof ENTRY_KIND]; method: string; pattern: string; word: string; param: string };
const SOUGHT: TSought[] = [
	{ kind: ENTRY_KIND.step, method: stepMethodName("Greeter", "wave"), pattern: WAVE, word: "salute", param: "who" },
	{ kind: ENTRY_KIND.waypoint, method: waypointMethod(OUTCOME), pattern: OUTCOME, word: "visitor", param: "who" },
];

type TActuality = { world: TWorld; calls: StepCalls };
async function actuality(): Promise<TActuality> {
	const result = await passWithDefaults([{ path: "/features/greet.feature", content }], [Haibun, VariablesStepper, WayfareStepper, LogicStepper, Greeter]);
	expect(result.ok).toBe(true);
	const { world } = result;
	return { world, calls: StepCalls.of(world, world.runtime.steppers ?? []) };
}

const definitionOf = ({ world }: TActuality, { method }: TSought, held: string[] = RUN_AUTHORITY) =>
	new DeclaredSteps(world, runRegistry(world)).definitions(held).steps.find((step) => step.method === method);

/** Each way a caller finds a step, which finds a waypoint in the same form. */
const WAYS: Record<string, (within: TActuality, sought: TSought) => Promise<void> | void> = {
	"the whole list states it, with its kind": ({ world }, { method, kind, pattern }) => {
		expect(new DeclaredSteps(world, runRegistry(world)).summaries(RUN_AUTHORITY).steps.find((step) => step.method === method)).toMatchObject({ kind, pattern, callable: true });
	},
	"a read by a word of its description returns its definition": async ({ calls }, { method, word }) => {
		const { result } = await runAuthorizedWith(RUN_AUTHORITY, () => calls.stated(MATCHING_METHOD, { text: word, statement: SHOW_STEP_DEFINITIONS_LINE }));
		expect(readStepDefinitions(result.products).steps.map((step) => step.method)).toEqual([method]);
	},
	"its definition states its parameters, each with its domain and its schema": (within, sought) => {
		const definition = definitionOf(within, sought);
		expect(Object.keys(definition?.paramDomains ?? {})).toEqual([sought.param]);
		expect(definition?.inputSchema).toMatchObject({ required: [sought.param], properties: { [sought.param]: {} } });
	},
	"its definition states whether the caller may call it, and the action a caller lacks": (within, sought) => {
		expect(definitionOf(within, sought)?.callable).toBe(true);
		const refused = definitionOf(within, sought, []);
		expect(refused?.callable).toBe(false);
		expect(refused === undefined ? undefined : lackedAction([], refused)).toBe(refused?.capability);
	},
	"its definition links its call, which a caller makes with its parameters and reads the verdict of": async (within, sought) => {
		const call = definitionOf(within, sought)?._links.call;
		expect(call).toEqual({ method: sought.method });
		const { result } = await runAuthorizedWith(RUN_AUTHORITY, () => within.calls.stated(sought.method, { [sought.param]: "Ada" }));
		expect(result.ok, result.ok ? undefined : result.errorMessage).toBe(true);
		expect(verdictOf(result)).toBe(VERDICT.proved);
	},
	"the caller holds it as a tool, named in MCP's name form": ({ world }, { method, pattern, word }) => {
		const tool = runRegistry(world)
			.heldBy(RUN_AUTHORITY)
			.map(toolDefinition)
			.find(({ name }) => name === method);
		expect(tool?.name).toMatch(MCP_TOOL_NAME);
		expect(tool?.description).toContain(pattern);
		expect(tool?.description).toContain(word);
	},
};

describe.each(SOUGHT)("finding a $kind", (sought) => {
	it.each(Object.keys(WAYS))("%s", async (way) => {
		await WAYS[way]?.(await actuality(), sought);
	});
});

describe("a waypoint's method", () => {
	it("is its outcome's words in camel case, each placeholder by its name, in the grammar of a step's method", () => {
		expect(waypointMethod("generated image {name} from {prompt: text}")).toBe("Waypoint-generatedImageNameFromPrompt");
		expect(waypointMethod('The café "{name}" is open')).toBe("Waypoint-theCafue9NameIsOpen");
		expect(() => waypointMethod("…")).toThrow();
	});

	it("is one outcome's alone: a registry refuses two outcomes in scope whose words are the same", async () => {
		const alike = `${content}\nwaypoint greeted: {who} with variable greeted is {who}`;
		const result = await failWithDefaults([{ path: "/features/greet.feature", content: alike }], [Haibun, VariablesStepper, WayfareStepper, LogicStepper]);
		expect(result.failure?.error.message).toContain(waypointsNamedAlikeRefusal(waypointMethod(OUTCOME), [OUTCOME, "greeted: {who}"]));
	});
});

describe("a waypoint among the steps", () => {
	const waypoint = SOUGHT[1] as TSought;

	it("is listed under the name every waypoint is listed under, with the library that states its rule", async () => {
		const definition = definitionOf(await actuality(), waypoint);
		expect(definition).toMatchObject({ kind: ENTRY_KIND.waypoint, description: TITLE, library: expect.any(String) });
	});

	it("runs its wayfare with the call's value", async () => {
		const within = await actuality();
		await runAuthorizedWith(RUN_AUTHORITY, () => within.calls.stated(waypoint.method, { who: "Ada" }));
		expect(await within.world.shared.get("greeted")).toBe("Ada");
	});

	it("is listed as one a caller may not call where the caller lacks an action a step of its wayfare requires, with that action", async () => {
		const within = await actuality();
		const ensure = definitionOf(within, { ...waypoint, method: "WayfareStepper-ensure" });
		const held = ensure === undefined ? [] : [ensure.capability];
		const listed = definitionOf(within, waypoint, held);
		expect(listed?.callable).toBe(false);
		expect(listed === undefined ? undefined : lackedAction(held, listed)).toMatch(/^(WayfareStepper|VariablesStepper):/);
	});
});
