/**
 * A waypoint that `save waypoint` saves. Actuality states its rule at once, and its wayfare runs the saved lines. Saving is
 * refused where a line doesn't resolve to a step or the outcome is already registered with other lines, and a refused save
 * doesn't write its record.
 */
import { HAIBUN_RECORD_NAMESPACE, AccessQuery } from "../lib/domains/resources.js";
import { describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionOK } from "../lib/domains/util.js";
import { findFeatureStepsFromStatement } from "../lib/actuality/pipelines/resolver.js";
import { proveStatements, stepperContext } from "../lib/actuality/pipelines/step-dispatch.js";
import WayfareStepper from "./wayfare-stepper.js";
import { SAVED_WAYPOINT_LABEL } from "../lib/domains/saved-waypoint.js";
import AuthorityStepper from "./authority-stepper.js";
import { WAYFARE_ACTIONS } from "./domains/wayfare-actions.js";
import { WAYFARE_STEPPER } from "../lib/steps/domains/waypoint-call.js";
import { readAction, requiredAction } from "../lib/domains/actions.js";
import { Access } from "../lib/domains/resources.js";
import VariablesStepper from "./variables-stepper.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { QuadStore, newStoreChain } from "../lib/steps/pipelines/quad-store.js";
import { readDeclarationsOf } from "../lib/records/derivations/read-records.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";
import { typeCollectionRemedy } from "../lib/domains/typed-links.js";

const OUTCOME = "Knock twice";
const KNOCK_LINE = 'set knocks to "2"';
const SAVE = `save waypoint "${OUTCOME}" doing [${JSON.stringify(KNOCK_LINE)}]`;
const RUN = WAYFARE_ACTIONS.runSavedWaypoint;
const SET = requiredAction(VariablesStepper.name, "set", {});
const READS_PUBLIC = readAction(Access.public);

/** Holds whether a line resolved after the save applied the saved waypoint, and whether its proof passed. */
const seen = { applied: false, ran: false };

/** Resolves the saved waypoint's outcome as a line and proves it, as a statement resolved after the save is. */
class SavedWaypointProbe extends AStepper {
	description = "Resolves a saved waypoint's outcome as a line and proves it.";
	steps = declareSteps({
		applyTheSavedWaypoint: {
			description: TEST_STEP,
			gwta: "apply the saved waypoint",
			action: async (_, featureStep) => {
				const world = this.getWorld();
				const steppers = world.runtime.steppers as AStepper[];
				const statement = findFeatureStepsFromStatement(OUTCOME, steppers, world, undefined, [0]);
				seen.applied = statement.every((step) => step.action.actionName === "apply");
				seen.ran = (await proveStatements(stepperContext(world, steppers), featureStep, statement)).ok;
				return actionOK();
			},
		},
	});
}
const STEPPERS = [WayfareStepper, VariablesStepper, AuthorityStepper, SavedWaypointProbe, LogicStepper];

describe("a waypoint a step saves", () => {
	it("states its rule at once, so a line resolved after it applies the waypoint and runs its saved lines", async () => {
		expect(WayfareStepper.name, "the stepper is named as its actions name it").toBe(WAYFARE_STEPPER);
		await passWithDefaults(`${SAVE}\napply the saved waypoint\nvariable knocks is "2"\n`, STEPPERS);
		expect(seen.applied, "actuality applies the outcome without a restart").toBe(true);
		expect(seen.ran).toBe(true);
	});

	it("is kept as a record stating its outcome and its lines", async () => {
		const { world } = await passWithDefaults(SAVE, STEPPERS);
		expect(await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SAVED_WAYPOINT_LABEL }, MAX_PAGE_ROWS)).toMatchObject([
			{ id: OUTCOME, lines: [KNOCK_LINE] },
		]);
	});

	it("requires the action every saved waypoint requires, and each of its lines requires its own", async () => {
		const holding = (actions: string[]) => `holding only "${actions.join(",")}", run the saved waypoint "${OUTCOME}"`;
		expect((await passWithDefaults(`${SAVE}\n${holding([RUN, SET, READS_PUBLIC])}\nvariable knocks is "2"\n`, STEPPERS)).ok, "a caller holding both").toBe(true);
		const withoutRun = await failWithDefaults(`${SAVE}\n${holding([SET])}\n`, STEPPERS);
		expect(JSON.stringify(withoutRun.featureResults?.[0]?.stepResults), "a caller that doesn't hold the action that runs a saved waypoint").toContain(RUN);
		const withoutLine = await failWithDefaults(`${SAVE}\n${holding([RUN])}\n`, STEPPERS);
		expect(JSON.stringify(withoutLine.featureResults?.[0]?.stepResults), "a caller that doesn't hold a line's action").toContain(SET);
	});

	it("isn't run where the outcome isn't a waypoint saved here", async () => {
		const unsaved = await failWithDefaults(`run the saved waypoint "${OUTCOME}"\n`, STEPPERS);
		expect(JSON.stringify(unsaved.featureResults?.[0]?.stepResults)).toContain(`\\"${OUTCOME}\\" isn't a waypoint saved here`);
	});

	it("states its rule from its record as a later actuality's first feature starts, and every later feature keeps it", async () => {
		const { world } = await passWithDefaults(SAVE, STEPPERS);
		const [record] = await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SAVED_WAYPOINT_LABEL }, MAX_PAGE_ROWS);
		/** Keeps saved waypoints in a store that outlasts each feature's, holding the record as actuality starts, as the store a
		 *  later process opens holds it. */
		class HoldsTheRecord extends AStepper {
			description = "Keeps saved waypoints in a store that outlasts each feature's, and holds a record in it as actuality starts.";
			steps = declareSteps({});
			cycles = {
				startActuality: async () => {
					const store = this.getWorld().shared.getStore();
					if (!(store instanceof QuadStore)) throw new Error("the world's store isn't a QuadStore, which routes a graph to a backing store");
					const { domains } = this.getWorld();
					await store.registerStore(new QuadStore(newStoreChain(), undefined, () => readDeclarationsOf(domains, HAIBUN_RECORD_NAMESPACE)), [SAVED_WAYPOINT_LABEL]);
					await store.merge({ "@type": SAVED_WAYPOINT_LABEL, ...(record as Record<string, unknown>) });
				},
			};
		}
		const applying = { path: "/features/apply", content: "apply the saved waypoint" };
		seen.applied = false;
		await passWithDefaults([applying, { ...applying, path: "/features/apply-again" }], [...STEPPERS, HoldsTheRecord]);
		expect(seen.applied, "the second feature applies the waypoint the first feature's start stated").toBe(true);
	});

	it("is kept where it is saved again with the same lines", async () => {
		seen.ran = false;
		await passWithDefaults(`${SAVE}\n${SAVE}\napply the saved waypoint\n`, STEPPERS);
		expect(seen.ran).toBe(true);
	});

	it("is refused where a line doesn't resolve to a step, and where the outcome is registered with other lines", async () => {
		const unresolved = await failWithDefaults(`save waypoint "Knock never" doing ["knock on nothing at all"]\n`, STEPPERS);
		expect(JSON.stringify(unresolved.featureResults?.[0]?.stepResults)).toContain("each line of a saved waypoint resolves to one step");
		const twice = await failWithDefaults(`${SAVE}\nsave waypoint "${OUTCOME}" doing ["set knocks to \\"3\\""]\n`, STEPPERS);
		expect(JSON.stringify(twice.featureResults?.[0]?.stepResults)).toContain(`the outcome \\"${OUTCOME}\\" is already registered`);
		const kept = await readUpTo(twice.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SAVED_WAYPOINT_LABEL }, MAX_PAGE_ROWS);
		expect(kept, "the refused save doesn't write its lines").toMatchObject([{ id: OUTCOME, lines: [KNOCK_LINE] }]);
	});

	it("is applied by a rule's line that loaded before it was saved, once it is saved", async () => {
		const door = "The door is open";
		const feature = [wayfareHeading("Open the door"), OUTCOME, `waypoint ${door} with variable knocks is "2"`, SAVE, `ensure ${door}`].join("\n");
		const result = await passWithDefaults(feature, STEPPERS);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(await result.world.shared.get("knocks")).toBe("2");
	});

	it("is refused where its lines apply a waypoint whose proof applies it again, with a remedy that opens the saved waypoints where its lines don't link", async () => {
		const door = "The door is open";
		const feature = [wayfareHeading("Open the door"), `waypoint ${door} with ${OUTCOME}`, `save waypoint "${OUTCOME}" doing [${JSON.stringify(door)}]`].join("\n");
		const refused = await failWithDefaults(feature, STEPPERS);
		const saving = refused.featureResults?.[0]?.stepResults.find(({ in: line }) => line.startsWith("save waypoint"));
		expect(saving?.ok).toBe(false);
		expect(JSON.stringify(saving)).toContain(`applies \\"${door}\\"`);
		expect(saving?.ok === false && saving.remedy, "the test's feature isn't a file a package holds").toEqual(typeCollectionRemedy(SAVED_WAYPOINT_LABEL));
		expect(
			await readUpTo(refused.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SAVED_WAYPOINT_LABEL }, MAX_PAGE_ROWS),
			"the refused save doesn't write its record",
		).toEqual([]);
	});
});
