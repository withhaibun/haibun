/**
 * The `watch` step of the staleness engine: each subscriber's query of a name is its own, so one caller's `watch` doesn't replace another's,
 * and a caller that didn't prove a key is refused with the remedy of proving one.
 */
import { describe, expect, it } from "vitest";
import { getDefaultWorld, personCall } from "../test/lib.js";
import { createSteppers, setStepperWorldsAndDomains } from "../domains/util.js";
import { callerAt, runInCall } from "../domains/capability-context.js";
import { EVERY_ACTION } from "../domains/actions.js";
import { allocateSyntheticSeqPath } from "../domains/host-id.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { PROVE_KEY } from "../transport/domains/rpc-wire.js";
import { findFeatureStepsFromStatement } from "../actuality/pipelines/resolver.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../test/declared-types.js";
import { AccessQuery } from "../domains/access-levels.js";
import Haibun from "../../steps/haibun-stepper.js";
import VariablesStepper from "../../steps/variables-stepper.js";
import { INVALIDATION_DOMAINS, STANDING_QUERY_LABEL } from "./domains/invalidation.js";
import { holdStalenessStore } from "./domains/write-queues.js";
import { readUpTo } from "./pipelines/record-reads.js";
import { StalenessStepper } from "./staleness-stepper.js";

const [KEIKO, TAMPOPO] = ["did:key:keiko", "did:key:tampopo"];

/** A staleness stepper over a store of standing queries, and how a caller watches a read under a name. */
async function watching() {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const steppers = createSteppers([Haibun, VariablesStepper, StalenessStepper]);
	await setStepperWorldsAndDomains(steppers, world);
	const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
	holdStalenessStore(world, { store, readingKeys: async (within) => ({ value: await within(), readKeys: [] }) });
	const stepper = steppers.find((one) => one instanceof StalenessStepper) as StalenessStepper;
	const statement = findFeatureStepsFromStatement('variable door is "open"', steppers, world, undefined, allocateSyntheticSeqPath(world));
	const watch = (call: Parameters<typeof runInCall>[0]) => runInCall(call, () => inTestStep("0.1", () => stepper.steps.watch.action({ name: "the door", statement })));
	return { store, watch };
}

describe("a watched standing query", () => {
	it("is its subscriber's, so a second caller's watch of a name registers another query and doesn't replace the first", async () => {
		const { store, watch } = await watching();
		const first = await watch(personCall(KEIKO, [EVERY_ACTION]));
		const second = await watch(personCall(TAMPOPO, [EVERY_ACTION]));
		expect(first).toMatchObject({ ok: true, products: { persistedAs: STANDING_QUERY_LABEL } });
		expect(second).toMatchObject({ ok: true, products: { persistedAs: STANDING_QUERY_LABEL } });
		expect(second.products?.id).not.toBe(first.products?.id);
		expect(await readUpTo(store, { label: STANDING_QUERY_LABEL, accessLevel: AccessQuery.all }, 10)).toHaveLength(2);
	});

	it("is refused to a caller that didn't prove a key, with the remedy of proving one", async () => {
		const { watch } = await watching();
		expect(await watch(callerAt({ held: [EVERY_ACTION], principal: undefined }))).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
	});
});
