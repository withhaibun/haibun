/**
 * A feature's trace (L5): the sources it read, what its steps read and wrote of the store with the feature that wrote what each read, and
 * whether its steppers each declare that their effects stay in the store, so the trace is whole.
 */
import { describe, expect, it } from "vitest";
import { getDefaultWorld, getTestWorldWithOptions, testWithWorld } from "../../test/lib.js";
import type { CStepper } from "../../steps/domains/stepper.js";
import { storeDeclaring } from "../../test/declared-types.js";
import TestSteps from "../../test/TestSteps.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { READ_AS_STARTED, STORE_WIDE } from "../domains/feature-trace.js";
import { FeatureEffects } from "./feature-effects.js";

const LABEL = "Note";
const STEPPERS = [
	{ name: "Graph", effectsStayInStore: true },
	{ name: "Mail", effectsStayInStore: true },
];

describe("a feature's trace", () => {
	it("states each key read once, with the feature that wrote it, leaves out a read of its own write, and states each record written", async () => {
		const writers = new Map<string, string>();
		const store = storeDeclaring({ [LABEL]: {} });
		const first = new FeatureEffects(getDefaultWorld(), "/first", writers);
		store.observeWith(first);
		await store.versionOf({ label: LABEL, id: "n1" });
		await store.clear(LABEL);
		await store.query({ namedGraph: LABEL });
		expect(first.trace([], {})).toEqual({ sources: {}, used: { [`${LABEL}:n1`]: READ_AS_STARTED }, generated: [STORE_WIDE, LABEL].sort(), recorded: true });
		const second = new FeatureEffects(getDefaultWorld(), "/second", writers);
		store.observeWith(second);
		await store.query({});
		expect(second.trace([], {}).used, "the feature that wrote the store before the read").toEqual({ [STORE_WIDE]: "/first" });
	});

	it("reads each source that doesn't name a stepper, and the source of each stepper whose steps it ran", () => {
		const effects = new FeatureEffects(getDefaultWorld(), "/feature", new Map());
		effects.ran("Graph", false);
		const digest = { src: "s1", Graph: "g1", Mail: "m1" };
		expect(effects.trace(STEPPERS, digest).sources).toEqual({ src: "s1", Graph: "g1" });
	});

	it("is whole where each stepper whose steps acted declares that its effects stay in the store, and isn't where one doesn't", async () => {
		const traced = async (content: string, steppers: CStepper[]) => {
			const world = getTestWorldWithOptions();
			world.runtime.digest = {};
			return (await testWithWorld(world, [{ path: "/features/traced", content }], steppers)).featureResults[0]?.trace?.recorded;
		};
		expect(await traced("The value is noted.\nset noted to 1\nvariable noted is 1", [Haibun, VariablesStepper])).toBe(true);
		expect(await traced("set noted to 1\npasses", [VariablesStepper, TestSteps]), "TestSteps doesn't declare that its effects stay in the store").toBe(false);
	});
});
