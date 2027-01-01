/**
 * Goals over producer rules: the reasoner proves a goal by a fact of its domain, leaves a plan where only steps would prove it,
 * and states the gap of a goal that a step the caller may call doesn't return or that its own proof takes again, which leaves it
 * unknown. The step graph's lint reads the same signatures.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { DomainKeySchema, mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { RUN_AUTHORITY } from "@haibun/core/lib/domains/capability-context.js";
import { LINT_FINDING, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { cycleRefusal, goalFactsOf, lackingProducers, planOf, stepSignatures, suppliesOf, unmetReason } from "../derivations/goals.js";
import { goalFacts } from "../derivations/goal-rules.js";
import { reasoner } from "../root.js";
import { verdictsHeld } from "../test/verdicts-held.js";
import { LACK } from "@haibun/core/lib/domains/lacks.js";
import { goalProofs, lintFindings, planTakesRefusal, WINDOW_AS_OF } from "./goals.js";
import { heldDerivations } from "./held-derivations.js";
import type { TReasoner } from "../ports.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { fieldRefusal, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { failWithDefaults, getTestWorldWithOptions, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import { StalenessStepper } from "@haibun/core/lib/records/staleness-stepper.js";
import UrakataStepper from "@haibun/core/steps/urakata-stepper.js";
import LogicStepper from "../logic-stepper.js";
import { FACT_LABEL } from "@haibun/core/lib/domains/resources.js";
import { PLAN_FIELD, PLAN_LABEL } from "../domains/plan.js";
import { AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

const action = async () => OK;
/** A composite domain whose key holds a slash, as a namespaced domain's does. */
const SLASHED = "crate/label";
const value = (selector: string) => declareDomain({ selectors: [selector], schema: z.object({ id: z.string() }), description: selector });
const thing = (selector: string) =>
	declareDomain({
		selectors: [selector],
		schema: z.unknown(),
		description: selector,
		topology: { persistedAs: selector, identity: MADE_HERE, id: "id", accessLevel: Access.confidential, properties: { id: LinkRelations.IDENTIFIER.rel } },
	});

/** A composite that steps don't return: its required field ranges over orders, and its optional note is its caller's. */
const shipment = declareDomain({
	selectors: ["shipment"],
	schema: z.object({ order: z.string(), note: z.string().optional() }),
	description: "shipment",
	topology: { ranges: { order: "order" } },
});
const domains = mapDefinitionsToDomains(
	[value("cart"), value("order"), value("receipt"), value("loop-a"), value("loop-b"), value("orphan"), value("delivery"), value(SLASHED), shipment, thing("ledger")],
	resolveOrigin,
);

class Shop extends AStepper {
	description = "Fills a cart, places an order from it, and prints its receipt.";
	steps = declareSteps(
		{
			fillCart: { description: TEST_STEP, gwta: "fill a cart", contract: { products: "cart" }, action },
			placeOrder: { description: TEST_STEP, gwta: "place an order from {cart: cart}", contract: { products: "order" }, action },
			printReceipt: { description: TEST_STEP, gwta: "print a receipt for {order: order}", contract: { products: "receipt" }, action },
			loopA: { description: TEST_STEP, gwta: "turn {b: loop-b} to a", contract: { products: "loop-a" }, action },
			loopB: { description: TEST_STEP, gwta: "turn {a: loop-a} to b", contract: { products: "loop-b" }, action },
			audit: { description: TEST_STEP, gwta: "audit {ledger: ledger}", action },
			ship: { description: TEST_STEP, gwta: "ship {shipment: shipment}", contract: { products: "delivery" }, action },
		},
		OUTSIDE_ACTION.create,
	);
}

const signatures = stepSignatures([new Shop()]);
const byMethod = new Map(signatures.map((one) => [one.method, one]));
/** Proves a goal where a fact holds of each domain given. */
const prove = async (goal: string, domainsHeld: string[], held: string[]) => {
	const [proof] = await goalProofs(reasoner(), goalFactsOf(signatures, domains, verdictsHeld(held), domainsHeld, [goal]));
	if (proof === undefined) throw new Error(`the reasoner didn't return a proof of ${goal}`);
	return proof;
};
const supplies = suppliesOf({ facts: [{ id: "o1", domain: "order" }], records: [] }, domains);
const stepsOf = (proof: Awaited<ReturnType<typeof prove>>) => proof.plans.map((plan) => planOf(plan, byMethod, supplies).steps.map((step) => step.stepName));

describe("goals over producer rules", () => {
	it("generates the producer rules the removed products fields gave, from each form of contract.products", () => {
		class Forms extends AStepper {
			description = "Returns a cart, an order and its receipt by field, and the products of a statement it runs.";
			steps = declareSteps({
				one: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "fill one cart", contract: { products: "cart" }, action },
				byField: {
					capability: READS_NOTHING_ITSELF,
					description: TEST_STEP,
					gwta: "order from {cart: cart}",
					contract: { products: { order: "order", receipt: "receipt" } },
					action,
				},
				passOn: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "pass on {what: statement}", contract: { products: { of: "what" } }, action },
			});
		}
		const after = stepSignatures([new Forms()]);
		// The outputs `productsDomain`, `productsDomains` and `productsOf` gave the same steps: the domain, each field's domain, and an empty list.
		const before = after.map((one, at) => ({ ...one, outputDomains: ([["cart"], ["order", "receipt"], []][at] ?? []).map((key) => DomainKeySchema.parse(key)) }));
		expect(after.map((one) => one.outputDomains)).toEqual(before.map((one) => one.outputDomains));
		expect(goalFacts(goalFactsOf(after, domains, verdictsHeld(RUN_AUTHORITY), [], ["receipt"]))).toBe(
			goalFacts(goalFactsOf(before, domains, verdictsHeld(RUN_AUTHORITY), [], ["receipt"])),
		);
	});

	it("leaves a plan of the steps a goal takes, in the order their products are taken", async () => {
		const proof = await prove("receipt", [], RUN_AUTHORITY);
		expect(proof.held).toBe(false);
		expect(stepsOf(proof)).toEqual([["fillCart", "placeOrder", "printReceipt"]]);
	});

	it("binds a fact that holds and leaves only the steps after it", async () => {
		const proof = await prove("receipt", ["order"], RUN_AUTHORITY);
		expect(stepsOf(proof)).toEqual([["printReceipt"]]);
		expect(planOf(proof.plans[0] ?? { argument: "" }, byMethod, supplies).bindings).toEqual([{ kind: "fact", domain: "order", factId: "o1" }]);
	});

	it("proves a composite that steps don't return by its fields: a field with a range by its domain's plan, and one without by its caller", async () => {
		const proof = await prove("delivery", [], RUN_AUTHORITY);
		expect(stepsOf(proof)).toEqual([["fillCart", "placeOrder", "ship"]]);
		const [binding] = planOf(proof.plans[0] ?? { argument: "" }, byMethod, supplies).bindings;
		expect(binding).toMatchObject({ kind: "composite", domain: "shipment" });
		expect(binding?.kind === "composite" ? binding.fields.map(({ fieldName, kind }) => [fieldName, kind]) : []).toEqual([
			["order", "argument"],
			["note", "argument"],
		]);
	});

	it("proves a goal where a composite domain's key holds a character its IRI encodes", async () => {
		const proof = await prove("receipt", [], RUN_AUTHORITY);
		expect(goalFacts(goalFactsOf(signatures, domains, verdictsHeld(RUN_AUTHORITY), [], ["receipt"]))).toContain(encodeURIComponent(SLASHED));
		expect(stepsOf(proof)).toEqual([["fillCart", "placeOrder", "printReceipt"]]);
	});

	it("proves a goal by a fact of its domain", async () => {
		expect((await prove("receipt", ["receipt"], RUN_AUTHORITY)).held).toBe(true);
	});

	it("leaves a goal unknown where its producer's input has a producer the caller may not call, naming the sub-goal", async () => {
		const held = ["Shop:printReceipt", "Shop:placeOrder"];
		const proof = await prove("receipt", [], held);
		expect(proof.plans).toEqual([]);
		const lacking = lackingProducers(signatures, "cart", verdictsHeld(held));
		expect(lacking).toContainEqual({ method: "Shop-fillCart", stepName: "fillCart", lacks: [{ kind: LACK.action, action: "Shop:fillCart" }] });
		expect(unmetReason(proof, lacking), "the step that returns it, and the action the caller lacks").toContain("Shop-fillCart returns it and needs the action Shop:fillCart");
	});

	it("leaves a goal unknown where its own proof takes it again, naming the chain", async () => {
		const proof = await prove("loop-a", [], RUN_AUTHORITY);
		expect(proof.unmet.map((node) => ("do" in node ? node.domain : node.unmet))).toEqual(["loop-a", "loop-b", "loop-a"]);
		expect(unmetReason(proof, [])).toContain(cycleRefusal("loop-a"));
	});

	it("lints a record type that a step takes and doesn't return, and a domain that a step doesn't take or return", async () => {
		const found = await lintFindings(reasoner(), [new Shop()], domains);
		expect(found).toEqual(
			expect.arrayContaining([
				{ kind: LINT_FINDING.UNSUPPLIED_STEP, stepperName: "Shop", stepName: "audit", inputDomain: "ledger" },
				{ kind: LINT_FINDING.UNPRODUCED_DOMAIN, domain: "ledger" },
				{ kind: LINT_FINDING.UNREACHABLE_DOMAIN, domain: "orphan" },
			]),
		);
		expect(found.filter((finding) => "domain" in finding && finding.domain === "cart")).toEqual([]);
	});

	it("holds a session's result for a registry's version, and runs the session again once the registry's steps change", async () => {
		const base = reasoner();
		let sessions = 0;
		const counted: TReasoner = { ...base, session: (run) => ((sessions += 1), base.session(run)) };
		const registry = { version: 0 };
		const first = await lintFindings(counted, [new Shop()], domains, heldDerivations(registry));
		expect(await lintFindings(counted, [new Shop()], domains, heldDerivations(registry))).toEqual(first);
		expect(sessions, "the same declarations read the held result").toBe(1);
		registry.version = 1;
		await lintFindings(counted, [new Shop()], domains, heldDerivations(registry));
		expect(sessions, "a changed registry runs the session again").toBe(2);
	});
});

describe("a plan of several steps", () => {
	/** How many times the oven was heated. */
	let heated = 0;
	/** A stepper whose steps return a record of the domain each states, so a plan's later step reads an earlier one's. */
	class Bakery extends AStepper {
		description = "Mixes a dough, proofs it and makes a loaf of it.";
		cycles = { getConcerns: () => ({ domains: [value("heat"), value("warmth"), value("dough"), value("proofed"), value("loaf")] }) };
		steps = declareSteps(
			{
				mix: { description: TEST_STEP, gwta: "mix a dough of {flour: text}", contract: { products: "dough" }, action: async () => actionOKWithProducts({ id: "d1" }) },
				proof: { description: TEST_STEP, gwta: "let {dough: dough} rise", contract: { products: "proofed" }, action: async () => actionOKWithProducts({ id: "p1" }) },
				heat: { description: TEST_STEP, gwta: "heat the oven", contract: { products: "heat" }, action: async () => actionOKWithProducts({ id: `h${++heated}` }) },
				warm: { description: TEST_STEP, gwta: "warm the room by {heat: heat}", contract: { products: "warmth" }, action: async () => actionOKWithProducts({ id: "w1" }) },
				bake: { description: TEST_STEP, gwta: "bake {proofed: proofed}", contract: { products: "loaf" }, action: async () => actionOKWithProducts({ id: "l1" }) },
			},
			OUTSIDE_ACTION.create,
		);
	}

	it("advances over a step that takes no parameter, with an empty object", async () => {
		const lines = ['given planned as plan "heat"', "given done as advance plan `planned.plan` with {}", 'variable done.status is "ended"', "variable done.factIds.length is 1"];
		const ran = await testWithWorld(getTestWorldWithOptions(), lines.join("\n"), [Haibun, VariablesStepper, ResourcesStepper, LogicStepper, Bakery]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	});

	it("isn't called by `ensure` where one of its steps takes a value, which refuses before a step runs, with the step that begins a plan as its remedy", async () => {
		const steppers = [Haibun, VariablesStepper, ResourcesStepper, LogicStepper, Bakery];
		heated = 0;
		const line = 'ensure "warmth"';
		const refused = (await failWithDefaults(line, steppers)).featureResults[0]?.stepResults.at(-1);
		expect(refused).toMatchObject({ ok: false, remedy: { do: REMEDY.call, step: "LogicStepper-plan" } });
		expect(refused?.errorMessage, "the value the plan's second step takes").toBe(planTakesRefusal(line, "warmth", ["heat"]));
		expect(heated, "no step of the plan ran").toBe(0);
		await passWithDefaults('ensure "heat"', steppers);
		expect(heated, "a plan whose steps take no value").toBe(1);
	});

	it("holds the fact of each step it called, and its record links each fact", async () => {
		const lines = [
			'given planned as plan "loaf"',
			'given first as advance plan `planned.plan` with {"flour": "rye"}',
			'given second as advance plan `planned.plan` with {"dough": {"id": "d1"}}',
			'given third as advance plan `planned.plan` with {"proofed": {"id": "p1"}}',
			'variable third.status is "ended"',
			"variable third.factIds.length is 3",
		];
		const world = getTestWorldWithOptions();
		const ran = await testWithWorld(world, lines.join("\n"), [Haibun, VariablesStepper, ResourcesStepper, LogicStepper, Bakery]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		const store = ran.world.shared.getStore();
		const [plan] = (await store.query({ namedGraph: PLAN_LABEL, predicate: PLAN_FIELD.goal })).map(({ subject }) => subject);
		const edges = (await store.query({ namedGraph: PLAN_LABEL, predicate: PLAN_FIELD.factIds })).filter(({ objectType }) => objectType === FACT_LABEL);
		const held = await recordOf(store, PLAN_LABEL, String(plan), AccessQuery.all);
		expect(held?.[PLAN_FIELD.factIds]).toEqual(edges.map(({ object }) => object));
		expect(edges).toHaveLength(3);
	});

	describe("resolved over a window of time", () => {
		const STEPPERS = [Haibun, VariablesStepper, ResourcesStepper, AuthorityStepper, LogicStepper, StalenessStepper, UrakataStepper, Bakery];
		/** The lines that reach `GOAL` by its plan. */
		const GOAL = "warmth";
		const REACHES = [
			`given planned as plan "${GOAL}"`,
			"given heated as advance plan `planned.plan` with {}",
			'given warmed as advance plan `planned.plan` with {"heat": {"id": "h1"}}',
		];
		const AT = "2020-01-01T00:00:00.000Z";
		/** The windows that end before the lines are called, and that begin before it. */
		const [BEFORE, DURING] = [{ to: AT }, { from: AT }].map((ends) => ({ by: WINDOW_BY.written, basis: TIME_BASIS.generated, ...ends }));
		const inWindow = (window: unknown): string => `show unification in window ${JSON.stringify(JSON.stringify(window))}`;
		/** Reaches the goal, runs each line, and returns the unification each showed. */
		const shown = async (...lines: string[]): Promise<TUnification[]> => {
			const named = lines.map((line, at) => `given shown${at} as ${line}`);
			const ran = await testWithWorld(getTestWorldWithOptions(), [...REACHES, ...named].join("\n"), STEPPERS);
			expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
			return await Promise.all(lines.map(async (_, at) => (await ran.world.shared.get(`shown${at}`)) as TUnification));
		};
		/** What a unification states of the goal, with the window it was read in. */
		const statedOf = ({ goals, satisfiedDomains, window }: TUnification) => {
			const resolution = goals.find(({ domain }) => domain === GOAL)?.resolution;
			return { verdict: resolution?.verdict, facts: resolution?.factIds.length, satisfied: satisfiedDomains.some((domain) => domain === GOAL), window };
		};

		it("states the goals that the facts written in the window reach, and leaves the criteria as they are now", async () => {
			const read = await shown(inWindow(BEFORE), inWindow(DURING), "show unification");
			expect(read.map(statedOf)).toEqual([
				{ verdict: VERDICT.unknown, facts: 0, satisfied: false, window: BEFORE },
				{ verdict: VERDICT.proved, facts: 1, satisfied: true, window: DURING },
				{ verdict: VERDICT.proved, facts: 1, satisfied: true, window: undefined },
			]);
			const [asNow] = read.map(({ criteria }) => criteria).toReversed();
			for (const { criteria } of read) expect(criteria).toEqual(asNow);
		});

		it("tells an unrestricted caller nothing of a confidential fact, whichever window it states", async () => {
			// The window that holds the facts is read first, since each unification a caller reads is a fact that caller reads next.
			const [during, before, own] = await shown(
				`reading at ${Access.unrestricted}, ${inWindow(DURING)}`,
				`reading at ${Access.unrestricted}, ${inWindow(BEFORE)}`,
				inWindow(DURING),
			);
			const told = (read: TUnification | undefined) => [read?.goals, read?.satisfiedFacts];
			expect(told(during)).toEqual(told(before));
			expect(own?.satisfiedDomains, "the instance reads the fact in the same window").toContain(GOAL);
		});

		it("is refused beside a step, by the window's field", async () => {
			const refused = (await failWithDefaults(`as of "0.1", ${inWindow(DURING)}`, STEPPERS)).featureResults[0]?.stepResults.at(-1);
			expect(refused).toMatchObject(fieldRefusal("window", WINDOW_AS_OF));
		});
	});
});
