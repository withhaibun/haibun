/**
 * What a caller reaches from the domains it holds: the steps that lead to each domain at its first round, from what is held or reached in an earlier round, and the steps that lead
 * on but for one action. Every domain reached has a plan by the goals' own rules, read backward from the same held domains.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { REACHABLE } from "@haibun/core/lib/domains/holdings.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { compositesOf, goalFactsOf, referencesOf, stepSignatures } from "../derivations/goals.js";
import { FIRST_ROUNDS, MOST_REACHED } from "../derivations/reachable.js";
import { reasoner } from "../root.js";
import { goalProofs } from "./goals.js";
import { reachedFrom } from "./reachable.js";

const action = async () => OK;
const value = (selector: string) => declareDomain({ selectors: [selector], schema: z.object({ id: z.string() }), description: selector });
const step = (gwta: string, products: string) => ({ description: TEST_STEP, gwta, contract: { products }, action });

/** A composite that steps don't return: its required field ranges over orders, and its optional note is its caller's. */
const shipment = declareDomain({
	selectors: ["shipment"],
	schema: z.object({ order: z.string(), note: z.string().optional() }),
	description: "shipment",
	topology: { ranges: { order: "order" } },
});
const LONG = Array.from({ length: FIRST_ROUNDS * 2 + 2 }, (_, at) => `link-${at}`);
const WIDE = Array.from({ length: MOST_REACHED + 5 }, (_, at) => `wide-${at}`);
const domains = mapDefinitionsToDomains(
	[...["cart", "card", "order", "receipt", "delivery", "refund", "audit", "loop-a", "loop-b", ...LONG, ...WIDE].map(value), shipment],
	resolveOrigin,
);

class ShopStepper extends AStepper {
	description = "steps that lead on from a cart";
	steps = declareSteps(
		{
			order: step("order from {cart: cart}", "order"),
			pay: step("pay for {order: order} by {card: card}", "receipt"),
			empty: step("empty the cart of {receipt: receipt}", "cart"),
			ship: step("ship {shipment: shipment}", "delivery"),
			loopA: step("take {b: loop-b}", "loop-a"),
			loopB: step("take back {a: loop-a}", "loop-b"),
			refund: step("refund {receipt: receipt}", "refund"),
			audit: step("audit {refund: refund}", "audit"),
		},
		OUTSIDE_ACTION.create,
	);
}
/** Steps in a row, each taking the domain the one before it returns. */
class LongStepper extends AStepper {
	description = "a row of steps longer than twice the rounds a closure states at first";
	steps = declareSteps(Object.fromEntries(LONG.slice(1).map((link, at) => [`step${at}`, step(`go on from {one: link-${at}}`, link)])), OUTSIDE_ACTION.create);
}
class WideStepper extends AStepper {
	description = "more domains one step away than a closure lists";
	steps = declareSteps(Object.fromEntries(WIDE.map((wide, at) => [`step${at}`, step(`widen {one: cart} to ${at}`, wide)])), OUTSIDE_ACTION.create);
}

const EVERY_STEP = "*";
const from = (stepper: AStepper, held: readonly string[], actions: string | string[] = EVERY_STEP) => ({
	signatures: stepSignatures([stepper]),
	actions,
	composites: compositesOf(domains),
	references: referencesOf(domains),
	held,
});
const shop = new ShopStepper();
const ALL_BUT_REFUND = Object.keys(shop.steps).flatMap((name) => (name === "refund" ? [] : [`ShopStepper:${name}`]));

describe("what a caller reaches from the domains it holds", { timeout: 60_000 }, () => {
	it("states each domain at its first round, with the steps that reach it and what each takes and leaves its caller to supply", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["cart"]));
		const by = (stepName: string, taken: string[], supplies: string[]) => ({ method: `ShopStepper-${stepName}`, stepperName: "ShopStepper", stepName, from: taken, supplies });
		expect(reachable).toEqual({
			total: 5,
			saturated: false,
			domains: [
				{ domain: "order", label: REACHABLE, round: 1, by: [by("order", ["cart"], [])] },
				{ domain: "delivery", label: REACHABLE, round: 1, by: [by("ship", [], ["shipment"])] },
				{ domain: "receipt", label: REACHABLE, round: 2, by: [by("pay", ["order"], ["card"])] },
				{ domain: "refund", label: REACHABLE, round: 3, by: [by("refund", ["receipt"], [])] },
				{ domain: "audit", label: REACHABLE, round: 4, by: [by("audit", ["refund"], [])] },
			].sort((one, other) => one.round - other.round || one.domain.localeCompare(other.domain)),
		});
	});

	it("takes a composite's fields from what is held where each required one is", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["order"]));
		expect(reachable.domains.find(({ domain }) => domain === "delivery")?.by).toEqual([expect.objectContaining({ from: ["order"], supplies: [] })]);
	});

	it("ends on a cycle of contracts, which reaches neither of its domains", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["cart"]));
		expect(reachable.domains.map(({ domain }) => domain)).not.toContain("loop-a");
	});

	it("states a step that leads on but for one action, and doesn't follow what it returns", async () => {
		const { reachable, lacking } = await reachedFrom(reasoner(), from(shop, ["cart"], ALL_BUT_REFUND));
		expect(reachable.domains.map(({ domain }) => domain)).toEqual(expect.not.arrayContaining(["refund", "audit"]));
		expect(lacking).toEqual({
			total: 1,
			saturated: false,
			steps: [{ method: "ShopStepper-refund", stepperName: "ShopStepper", stepName: "refund", requires: "ShopStepper:refund", round: 3, domains: ["refund"] }],
		});
	});

	it("follows a row of steps to its end, however long it is", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(new LongStepper(), [LONG[0] as string]));
		expect(reachable).toMatchObject({ total: LONG.length - 1, saturated: false });
		expect(reachable.domains.at(-1)).toMatchObject({ domain: LONG.at(-1), round: LONG.length - 1 });
	});

	it("lists the nearest domains, and counts each it reached", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(new WideStepper(), ["cart"]));
		expect([reachable.total, reachable.saturated, reachable.domains.length]).toEqual([WIDE.length, false, MOST_REACHED]);
	});

	it("reaches a domain only where a goal of it has a plan from the same domains", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["cart"]));
		const goals = Object.keys(domains);
		const proofs = await goalProofs(reasoner(), goalFactsOf(stepSignatures([shop]), domains, EVERY_STEP, ["cart"], goals));
		const planned = proofs.filter(({ held, plans }) => !held && plans.length > 0).map(({ goal }) => goal);
		expect(reachable.domains.map(({ domain }) => domain).sort()).toEqual(planned.sort());
	});
});
