import { activityInFlight } from "../lib/actuality/domains/step-in-flight.js";
import { actualityFeatureOf, formatRecordName } from "../lib/actuality/domains/seq-path.js";
import { EVERY_ACTION, READS_NOTHING_ITSELF } from "../lib/domains/actions.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDefaultWorld, passWithDefaults, TEST_BASE_OPTIONS, warmSteppers } from "../lib/test/lib.js";
import { mapDefinitionsToDomains } from "../lib/domains/domains.js";
import { urakataTaskDomainDefinition } from "../lib/domains/urakata.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import UrakataStepper from "./urakata-stepper.js";
import { AStepper, CycleWhen, declareSteps, type IHasCycles, type IStepperCycles, type TStartFeature } from "../lib/steps/domains/stepper.js";
import { recordChange } from "../lib/steps/domains/contract.js";
import { actionNotOK, actionOK, actionOKWithProducts } from "../lib/domains/util.js";
import { URAKATA_ID_DOMAIN, URAKATA_LABEL, type IUrakataTicker, type TUrakata } from "../lib/domains/urakata.js";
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

/** A stepper whose step fails from its proof `failsFrom` on. */
const failingFrom = (failsFrom: number) =>
	class FailingStepper extends AStepper {
		description = "Fails from one of its proofs on.";
		proofs = 0;
		steps = declareSteps({
			proveUntil: {
				capability: READS_NOTHING_ITSELF,
				description: TEST_STEP,
				gwta: "prove until it fails",
				contract: { changes: [] },
				action: () => (++this.proofs < failsFrom ? actionOK() : actionNotOK("the watched file is gone")),
			},
		});
	};

/** The `count a proof` step counts its proofs, states the work each ran in, and fails from the proof `failsFrom` on. */
class CountingStepper extends AStepper {
	description = "Counts the proofs of its step.";
	proofs = 0;
	readonly activities: string[] = [];
	actuality = "";
	steps = declareSteps({
		countProof: {
			description: TEST_STEP,
			gwta: "count a proof",
			contract: { changes: [recordChange(URAKATA_LABEL)] },
			action: () => {
				this.proofs++;
				this.actuality = actualityFeatureOf(this.getWorld().tag);
				this.activities.push(activityInFlight(this.actuality));
				return actionOK();
			},
		},
		refuseProof: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "refuse a proof", contract: { changes: [] }, action: () => actionNotOK("no proof") },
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

describe("a statement that repeats", () => {
	const ran = (lines: string[]) =>
		passWithDefaults([{ path: "/features/main.feature", content: lines.join("\n") }], [VariablesStepper, Haibun, UrakataStepper, CountingStepper, LogicStepper], {
			options: TEST_BASE_OPTIONS,
			moduleOptions: {},
		});
	const counter = ({ world }: Awaited<ReturnType<typeof ran>>) => itemAt(world.runtime.steppers?.filter((s): s is CountingStepper => s instanceof CountingStepper) ?? [], 0);

	it("is proved at once and again at each interval until its urakata stops", async () => {
		const result = await ran(['given watch as repeating every "5 ms", count a proof', 'pause for "60 ms"', "stop urakata watch.id", "not that urakata is running watch.id"]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(counter(result).proofs).toBeGreaterThan(2);
	});

	it("records the first proof's step alone, and what a later proof writes names the urakata's work", async () => {
		const result = await ran(['repeating every "5 ms", count a proof', 'pause for "60 ms"', "show urakata"]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		const { activities, actuality } = counter(result);
		const listed = (result.world.runtime.stepResults as TStepResult[]).find((sr) => sr.products?.[HYPERMEDIA.VIEW] === "urakata-list")?.products?.urakata as TUrakata[];
		const { seqPath, holds, targetCollection } = itemAt(listed, 0);
		const work = formatRecordName({ actuality, path: seqPath });
		expect(new Set(activities.slice(1))).toEqual(new Set([work]));
		expect(activities[0]).not.toBe(work);
		expect(holds).toContain("CountingStepper:countProof");
		expect(holds).not.toContain(EVERY_ACTION);
		expect(targetCollection).toEqual([URAKATA_LABEL]);
		const recorded = (result.world.runtime.stepResults as TStepResult[]).filter(({ in: line }) => line === "count a proof");
		expect(recorded).toHaveLength(1);
	});

	it("doesn't repeat a statement whose first proof fails", async () => {
		const result = await ran(['not that repeating every "5 ms", refuse a proof', "show urakata"]);
		expect(JSON.stringify(result.world.runtime.stepResults)).not.toContain("actionStatus");
	});
});

describe("whether every urakata ticks", () => {
	const ran = (failsFrom: number, lines: string[]) =>
		passWithDefaults([{ path: "/features/main.feature", content: lines.join("\n") }], [VariablesStepper, Haibun, UrakataStepper, failingFrom(failsFrom), LogicStepper], {
			options: TEST_BASE_OPTIONS,
			moduleOptions: {},
		});

	it("holds where each one's latest tick succeeded, and where a step stopped one", async () => {
		const result = await ran(Number.POSITIVE_INFINITY, [
			'given watch as repeating every "5 ms", prove until it fails',
			'pause for "30 ms"',
			"every urakata ticks",
			"stop urakata watch.id",
			"every urakata ticks",
		]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("is refuted where the latest tick of one failed", async () => {
		const result = await ran(2, ['repeating every "5 ms", prove until it fails', 'pause for "60 ms"', "every urakata ticks"]);
		expect(result.ok).toBe(false);
		expect(JSON.stringify(result.failure)).toContain("the latest with: the watched file is gone");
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
