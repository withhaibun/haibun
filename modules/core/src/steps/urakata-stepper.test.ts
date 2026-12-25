import { READS_NOTHING_ITSELF } from "../lib/domains/actions.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDefaultWorld, passWithDefaults, TEST_BASE_OPTIONS, warmSteppers } from "../lib/test/lib.js";
import { mapDefinitionsToDomains } from "../lib/domains/domains.js";
import { urakataTaskDomainDefinition } from "../lib/domains/urakata.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import UrakataStepper from "./urakata-stepper.js";
import { AStepper, CycleWhen, declareSteps, type IHasCycles, type IStepperCycles, type TStartFeature } from "../lib/steps/domains/stepper.js";
import { actionOKWithProducts } from "../lib/domains/util.js";
import { URAKATA_ID_DOMAIN, URAKATA_LABEL, type IUrakataTicker } from "../lib/domains/urakata.js";
import { urakataOf } from "../lib/pipelines/urakata.js";
import { EVENT_ATTRIBUTE, HYPERMEDIA, type TStepResult } from "../lib/domains/protocol.js";
import { itemAt } from "../lib/domains/item-at.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { resolveOrigin } from "../lib/adapters/source-files.js";
/** The type of the records a test ticker writes. */
const TICKED = [URAKATA_LABEL];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The `start tick` step registers a ticker whose tick increments `tickCount`. */
class TickHarnessStepper extends AStepper {
	description = "Starts a ticker that counts its ticks.";
	tickCount = 0;
	steps = declareSteps({
		startTick: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: "start tick",
			contract: { products: { id: URAKATA_ID_DOMAIN } },
			action: () => {
				const registry = urakataOf(this.getWorld());
				const ticker: IUrakataTicker = {
					id: "test.tick",
					targetCollection: TICKED,
					description: "test ticker",
					intervalMs: 5,
					needs: [],
					tick: () => {
						this.tickCount++;
					},
				};
				const u = registry.register(ticker);
				return Promise.resolve(actionOKWithProducts({ id: u.id }));
			},
		},
	});
}

/** Declares a ticker in its concerns whose run reads what its startFeature opened, at the last position. */
class DeclaringStepper extends AStepper implements IHasCycles {
	description = "Declares a ticker that counts its ticks.";
	cyclesWhen = { startFeature: CycleWhen.LAST };
	private opened = false;
	cycles: IStepperCycles = {
		getConcerns: () => ({
			tickers: [
				{
					id: "declared.tick",
					description: "a declared ticker",
					targetCollection: TICKED,
					startsIn: () => true,
					run: () => {
						if (!this.opened) throw new Error("the declared ticker runs with what startFeature opens, and it hasn't opened");
						return { intervalMs: 5, needs: [], tick: () => undefined };
					},
				},
			],
		}),
		startFeature: () => {
			this.opened = true;
		},
	};
	steps = declareSteps({});
}

beforeAll(() => warmSteppers([VariablesStepper, Haibun, UrakataStepper, TickHarnessStepper, LogicStepper]));

describe("a ticker a stepper declares", () => {
	it("registers once each stepper's startFeature has returned, and runs during the feature", async () => {
		const result = await passWithDefaults([{ path: "/features/main.feature", content: 'urakata is running "declared.tick"' }], [Haibun, UrakataStepper, DeclaringStepper], {
			options: TEST_BASE_OPTIONS,
			moduleOptions: {},
		});
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("is refused before a feature runs where actuality doesn't load urakata-stepper", async () => {
		const result = await passWithDefaults([{ path: "/features/main.feature", content: 'urakata is running "declared.tick"' }], [Haibun, DeclaringStepper], {
			options: TEST_BASE_OPTIONS,
			moduleOptions: {},
		});
		expect(result.ok).toBe(false);
		expect(JSON.stringify(result.failure)).toContain(
			"DeclaringStepper starts the ticker declared.tick, which ticks through the urakata registry, and actuality doesn't hold one; load urakata-stepper",
		);
	});
});

describe("urakata-stepper", () => {
	it("`stop urakata` stops a ticker by the id that another stepper's step returns as a product, which runs until then", async () => {
		const lines = ["given t as start tick", "urakata is running t.id", 'pause for "30 ms"', "stop urakata t.id", "not that urakata is running t.id", 'pause for "30 ms"'];
		const result = await passWithDefaults(
			[{ path: "/features/main.feature", content: lines.join("\n") }],
			[VariablesStepper, Haibun, UrakataStepper, TickHarnessStepper, LogicStepper],
			{ options: TEST_BASE_OPTIONS, moduleOptions: {} },
		);
		expect(result.ok).toBe(true);
		const harness = result.world.runtime.steppers?.find((s): s is TickHarnessStepper => s instanceof TickHarnessStepper);
		expect(harness).toBeDefined();
		const tickedDuringRun = harness?.tickCount ?? 0;
		// Waits a fixed span once the feature ends. A wait for a state can't show that a further tick doesn't happen.
		await sleep(40);
		expect(harness?.tickCount).toBe(tickedDuringRun);
	});

	it("`forget urakata` stops the ticker and removes it from the registry", async () => {
		const result = await passWithDefaults(
			[{ path: "/features/main.feature", content: ["given t as start tick", "forget urakata t.id"].join("\n") }],
			[VariablesStepper, Haibun, UrakataStepper, TickHarnessStepper, LogicStepper],
			{ options: TEST_BASE_OPTIONS, moduleOptions: {} },
		);
		expect(result.ok).toBe(true);
	});

	it("`show urakata` returns `urakata-list` products whose `urakata` array holds the registry list", async () => {
		const result = await passWithDefaults(
			[{ path: "/features/main.feature", content: ["given t as start tick", "show urakata"].join("\n") }],
			[VariablesStepper, Haibun, UrakataStepper, TickHarnessStepper, LogicStepper],
			{ options: TEST_BASE_OPTIONS, moduleOptions: {} },
		);
		expect(result.ok).toBe(true);
		const showResult = (result.world.runtime.stepResults as TStepResult[]).find((sr) => sr.products?.[HYPERMEDIA.VIEW] === "urakata-list");
		expect(showResult).toBeDefined();
		const products = showResult?.products as Record<string, unknown> | undefined;
		expect(products?._type).toBe("shu-result-table");
		expect(products?._component).toBe("shu-result-table");
		expect(products?._summary).toBe("Urakata");
		const list = products?.urakata as Array<Record<string, unknown>>;
		expect(list).toHaveLength(1);
		const ticker = itemAt(list, 0);
		expect(ticker.id).toBe("test.tick");
		expect(ticker.stoppedAt).toBeUndefined();
	});

	it("endFeature(shouldClose) stops every registered urakata", async () => {
		const result = await passWithDefaults(
			[{ path: "/features/main.feature", content: "given t as start tick" }],
			[VariablesStepper, Haibun, UrakataStepper, TickHarnessStepper, LogicStepper],
			{ options: TEST_BASE_OPTIONS, moduleOptions: {} },
		);
		expect(result.ok).toBe(true);
		const harness = result.world.runtime.steppers?.find((s): s is TickHarnessStepper => s instanceof TickHarnessStepper);
		expect(harness).toBeDefined();
		const tickedAtEnd = harness?.tickCount ?? 0;
		// Waits a fixed span once the feature ends. A wait for a state can't show that a further tick doesn't happen.
		await sleep(40);
		expect(harness?.tickCount).toBe(tickedAtEnd);
	});
});

/** The start of a feature without steps, as the executor calls a stepper's startFeature. */
const START_FEATURE: TStartFeature = { resolvedFeature: { path: "/features/main.feature", base: "/", name: "main", featureSteps: [] }, index: 0 };

describe("urakata-stepper's reporter", () => {
	it("logs a task that stops while its ticks fail, with how many failed and the latest error", async () => {
		const world = getDefaultWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([urakataTaskDomainDefinition], resolveOrigin) };
		const stepper = new UrakataStepper();
		await stepper.setWorld(world, [stepper]);
		await stepper.cycles.startFeature?.(START_FEATURE);
		const info = vi.spyOn(world.eventLogger, "info");
		const registry = urakataOf(world);
		const failing = registry.register({
			id: "failing",
			targetCollection: TICKED,
			description: "fails each tick",
			intervalMs: 1,
			needs: [],
			tick: () => Promise.reject(new Error("boom")),
		});
		await vi.waitFor(() => expect(registry.get(failing.id).errorCount).toBeGreaterThan(0));
		await registry.stop(failing.id);
		expect(info).toHaveBeenCalledWith(expect.stringMatching(/^\[urakata\] "failing" stopped while its ticks failed, after \d+ failed, the latest with: boom$/), {
			[EVENT_ATTRIBUTE.seqPath]: failing.seqPath.join("."),
			"haibun.urakata.id": "failing",
		});
	});
});
