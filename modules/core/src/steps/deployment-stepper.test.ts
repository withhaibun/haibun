/**
 * What a deployment requires: each requirement is a record that conforms to a waypoint, a failed proof is its verdict and doesn't fail the line that requires it, a waypoint with a wayfare is
 * judged as it is applied, and a verdict the store didn't take is stated with its time once the store takes writes again.
 */
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps, type TWaypointRule } from "../lib/steps/domains/stepper.js";
import { AccessQuery } from "../lib/domains/access-levels.js";
import { EARL_LABEL, EARL_OUTCOME, INSTANCE_ASSERTORS, waypointTestCase } from "../lib/domains/earl.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { VERDICT } from "../lib/domains/protocol.js";
import { actionOK, actionRefuted } from "../lib/domains/util.js";
import { Access, LinkRelations } from "../lib/domains/resources.js";
import { DEPLOYMENT_TICK_MS, DeploymentRequirements } from "../lib/actuality/pipelines/deployment-requirements.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { DEPLOYMENT_ASSERTOR, DEPLOYMENT_REQUIREMENT_LABEL } from "../lib/records/domains/deployment-requirement.js";
import { assertionsOfTests } from "../lib/records/pipelines/corrections.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { referencedIds } from "../lib/records/domains/unit.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { DEF_PROTO_OPTIONS, failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { DeploymentStepper, REQUIRED_ISSUE } from "./deployment-stepper.js";
import UrakataStepper from "./urakata-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { WayfareStepper } from "./wayfare-stepper.js";

/** A step that reads whether the disk has room, which it doesn't. */
class DiskStepper extends AStepper {
	description = "A disk without room.";
	steps = declareSteps({
		room: { description: TEST_STEP, gwta: "the disk has room", readsAt: Access.confidential, contract: {}, action: () => actionRefuted("the disk is full") },
		door: { description: TEST_STEP, gwta: "the door is there", readsAt: Access.confidential, contract: {}, action: () => actionOK() },
	});
}
const STEPPERS = [VariablesStepper, WayfareStepper, LogicStepper, UrakataStepper, DeploymentStepper, DiskStepper];
const BACKGROUND = {
	path: "/backgrounds/deployment.feature",
	content: [
		`${FEATURE_HEADING.wayfare}: Read the room on the disk`,
		"waypoint Room is left with the disk has room",
		`${FEATURE_HEADING.wayfare}: Find the door`,
		"waypoint A door is there with the door is there",
		`${FEATURE_HEADING.wayfare}: Make a backup`,
		'given backup as "made"',
		'waypoint A backup is kept with variable backup is "made"',
		`${FEATURE_HEADING.wayfare}: Make a copy`,
		"the disk has room",
		'waypoint A copy is made with variable copy is "made"',
		`${FEATURE_HEADING.wayfare}: Keep a thing`,
		'waypoint {thing} is kept apart with variable {thing} is "made"',
	].join("\n"),
};
const featureOf = (lines: string[]): Parameters<typeof passWithDefaults> => [
	[{ path: "/features/serve.feature", content: lines.join("\n") }],
	STEPPERS,
	DEF_PROTO_OPTIONS,
	[BACKGROUND],
];
const run = (...lines: string[]) => passWithDefaults(...featureOf(lines));
const runFailing = (...lines: string[]) => failWithDefaults(...featureOf(lines));

/** The outcomes the store of `world` holds of the waypoint `outcome`, the earliest first, with what each states. */
async function assertedOf(world: TWorld, outcome: string) {
	const { id } = waypointTestCase(outcome);
	const held = (await assertionsOfTests(world.shared.getStore(), [id], [])).get(id) ?? [];
	return held.map(({ outcome: stated, info }) => ({ outcome: stated, info }));
}
const requirementsOf = (world: TWorld) => readUpTo(world.shared.getStore(), { label: DEPLOYMENT_REQUIREMENT_LABEL, accessLevel: AccessQuery.all }, 10);

describe("what a deployment requires", () => {
	it("is a record that conforms to its waypoint, and a failed proof is its verdict and doesn't fail the line", async () => {
		const { ok, failure, world } = await run('deployment requires Room is left within "PT10M"', 'deployment requires A door is there within "P1D"');
		expect(ok, failure?.error.message).toBe(true);
		const held = await requirementsOf(world);
		expect(held.map(({ id, validFor }) => ({ id, validFor }))).toEqual(
			expect.arrayContaining([
				{ id: "Room is left", validFor: "PT10M" },
				{ id: "A door is there", validFor: "P1D" },
			]),
		);
		expect(held.flatMap((record) => referencedIds(record[LinkRelations.CONFORMS_TO.rel])).sort()).toEqual(
			["A door is there", "Room is left"].map((outcome) => waypointTestCase(outcome).id).sort(),
		);
		expect(await assertedOf(world, "Room is left")).toEqual([expect.objectContaining({ outcome: EARL_OUTCOME.failed, info: expect.stringContaining("the disk is full") })]);
		expect(INSTANCE_ASSERTORS, "its assertions judge a waypoint, which the instance alone tests").toContain(DEPLOYMENT_ASSERTOR.id);
		expect(await assertedOf(world, "A door is there")).toEqual([expect.objectContaining({ outcome: EARL_OUTCOME.passed })]);
	});

	it("runs no wayfare to state a requirement, and judges the waypoint as a line applies it", async () => {
		const stated = await run('deployment requires A backup is kept within "P1W"');
		expect(stated.ok, stated.failure?.error.message).toBe(true);
		expect(await assertedOf(stated.world, "A backup is kept"), "nothing has made a backup").toEqual([]);
		const { id } = waypointTestCase("A backup is kept");
		expect(
			await readUpTo(stated.world.shared.getStore(), { label: EARL_LABEL.testCase, accessLevel: AccessQuery.all }, 10),
			"the requirement names the test that would show it",
		).toEqual([expect.objectContaining({ id })]);
		const made = await run('deployment requires A backup is kept within "P1W"', "ensure A backup is kept");
		expect(made.ok, made.failure?.error.message).toBe(true);
		expect(await assertedOf(made.world, "A backup is kept")).toEqual([expect.objectContaining({ outcome: EARL_OUTCOME.passed })]);
	});

	it("judges a waypoint as an urakata repeats it, and states a failed wayfare once", async () => {
		const repeated = await run('deployment requires A backup is kept within "P1W"', 'repeating every "60s", A backup is kept');
		expect(repeated.ok, repeated.failure?.error.message).toBe(true);
		expect(await assertedOf(repeated.world, "A backup is kept")).toEqual([expect.objectContaining({ outcome: EARL_OUTCOME.passed })]);
		const failed = await runFailing('deployment requires A copy is made within "P1W"', "ensure A copy is made");
		expect(await assertedOf(failed.world, "A copy is made")).toEqual([
			expect.objectContaining({ outcome: EARL_OUTCOME.cantTell, info: expect.stringContaining("the disk is full") }),
		]);
	});

	it("refuses a statement that isn't one waypoint without arguments", async () => {
		const refused = async (line: string) => (await runFailing(line)).failure?.error.message;
		expect(await refused('deployment requires the disk has room within "P1D"')).toContain(REQUIRED_ISSUE.notWaypoint);
		expect(await refused('deployment requires "backup" is kept apart within "P1D"')).toContain(REQUIRED_ISSUE.takesArguments);
	});
});

describe("the verdicts of what a deployment requires", () => {
	const rule = { outcome: "The store responds", description: "Read the store", pattern: "The store responds", proof: [], wayfare: [] } as unknown as TWaypointRule;
	const found = { verdict: VERDICT.proved } as const;
	const stopped = { verdict: VERDICT.refuted, cause: "the store is stopped" } as const;

	/** What a deployment requires over a store of its own, whose clock the test moves and whose writes it stops. */
	async function requiring(validFor: string) {
		const { world } = await run('deployment requires A door is there within "P1D"');
		const store = world.shared.getStore();
		const state = { now: Date.parse("2026-12-06T00:00:00.000Z"), stopped: false, proofs: 0 };
		const writeMany: typeof store.writeMany = (...units) => (state.stopped ? Promise.reject(new Error("the store is stopped")) : store.writeMany(...units));
		const over = new Proxy(store, { get: (of, key) => (key === "writeMany" ? writeMany : Reflect.get(of, key, of)) });
		const moved = {
			...world,
			clock: { ...world.clock, now: () => state.now },
			shared: new Proxy(world.shared, { get: (of, key) => (key === "getStore" ? () => over : Reflect.get(of, key, of)) }),
		};
		const requirements = new DeploymentRequirements(() => moved);
		await requirements.declare(rule, validFor);
		const find = (verdict: typeof found | typeof stopped, minutes: number) => {
			state.now += minutes * DEPLOYMENT_TICK_MS;
			state.proofs += 1;
			return requirements.found(rule.outcome, verdict, { step: "0.1", proof: `0.1.${state.proofs}` });
		};
		return { find, state, outcomes: async () => (await assertedOf(world, rule.outcome)).map(({ outcome }) => outcome) };
	}

	it("are written as they change, and again once half the time they are valid has passed", async () => {
		const { find, outcomes } = await requiring("PT10M");
		await find(found, 0);
		await find(found, 1);
		expect(await outcomes(), "the same verdict a minute later").toHaveLength(1);
		await find(stopped, 1);
		await find(found, 1);
		expect(await outcomes()).toHaveLength(3);
		await find(found, 5);
		expect(await outcomes(), "half of ten minutes later").toHaveLength(4);
	});

	it("are held while the store takes no write, and written with the time each was reached once it does", async () => {
		const { find, state, outcomes } = await requiring("PT10M");
		await find(found, 0);
		state.stopped = true;
		await expect(find(stopped, 1)).rejects.toThrow("the store is stopped");
		await expect(find(stopped, 1)).rejects.toThrow("the store is stopped");
		state.stopped = false;
		await find(found, 1);
		expect((await outcomes()).sort()).toEqual([EARL_OUTCOME.failed, EARL_OUTCOME.passed, EARL_OUTCOME.passed]);
	});
});
