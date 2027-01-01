/**
 * What a caller reaches from the domains it holds: the steps that lead to each domain at its first round, from what is held or reached in an earlier round, and the steps that lead
 * on but for one action. Every domain reached has a plan by the goals' own rules, read backward from the same held domains.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { DomainKeySchema, mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";
import { DeclaredQuorumSchema, type TDeclaredQuorum } from "@haibun/core/lib/domains/quorum.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { OUTCOME, outcomeAddress, REACHABLE } from "@haibun/core/lib/domains/holdings.js";
import { LACK, type TLack } from "@haibun/core/lib/domains/lacks.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { compositesOf, goalFactsOf, referencesOf, stepSignatures } from "../derivations/goals.js";
import { FIRST_ROUNDS, MOST_REACHED, reachableFacts } from "../derivations/reachable.js";
import { RULE_SET } from "../domains/reasoning.js";
import { verdictsHeld } from "../test/verdicts-held.js";
import { reasoner } from "../root.js";
import { goalProofs } from "./goals.js";
import { derivedOf } from "./held-derivations.js";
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
const from = (stepper: AStepper, held: readonly string[], actions: string | string[] = EVERY_STEP, quorum?: TDeclaredQuorum) => ({
	signatures: stepSignatures([stepper]),
	verdictOf: verdictsHeld(actions, quorum),
	composites: compositesOf(domains),
	references: referencesOf(domains),
	held,
});
const shop = new ShopStepper();
const ALL_BUT_REFUND = Object.keys(shop.steps).flatMap((name) => (name === "refund" ? [] : [`ShopStepper:${name}`]));

/** A step of the shop on a path, with the domains it takes from what is held or reached and what it lacks. */
const called = (stepName: string, taken: string[], lacks: TLack[] = []) => ({ method: `ShopStepper-${stepName}`, stepperName: "ShopStepper", stepName, from: taken, lacks });
const returned = (domain: string) => ({ kind: OUTCOME.domain, domain: DomainKeySchema.parse(domain) });
const lacksDomain = (domain: string): TLack => ({ kind: LACK.domain, domain: DomainKeySchema.parse(domain) });

describe("what a caller reaches from the domains it holds", { timeout: 60_000 }, () => {
	it("states each domain at its first round, with the path of steps that reaches it and what each step on it takes and lacks", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["cart"]));
		const [order, ship, pay] = [called("order", ["cart"]), called("ship", [], [lacksDomain("shipment")]), called("pay", ["order"], [lacksDomain("card")])];
		const [refund, audit] = [called("refund", ["receipt"]), called("audit", ["refund"])];
		expect(reachable).toEqual({
			total: 5,
			saturated: false,
			outcomes: [
				{ outcome: returned("order"), label: REACHABLE, round: 1, by: [order], path: [order] },
				{ outcome: returned("delivery"), label: REACHABLE, round: 1, by: [ship], path: [ship] },
				{ outcome: returned("receipt"), label: REACHABLE, round: 2, by: [pay], path: [order, pay] },
				{ outcome: returned("refund"), label: REACHABLE, round: 3, by: [refund], path: [order, pay, refund] },
				{ outcome: returned("audit"), label: REACHABLE, round: 4, by: [audit], path: [order, pay, refund, audit] },
			].sort((one, other) => one.round - other.round || one.outcome.domain.localeCompare(other.outcome.domain)),
		});
	});

	it("takes a composite's fields from what is held where each required one is", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["order"]));
		expect(reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === "delivery")?.by).toEqual([expect.objectContaining({ from: ["order"], lacks: [] })]);
	});

	it("ends on a cycle of contracts, which reaches neither of its domains", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["cart"]));
		expect(reachable.outcomes.map(({ outcome }) => outcomeAddress(outcome))).not.toContain("loop-a");
	});

	it("states a step that leads on but for one action, and doesn't follow what it returns", async () => {
		const { reachable, lacking } = await reachedFrom(reasoner(), from(shop, ["cart"], ALL_BUT_REFUND));
		expect(reachable.outcomes.map(({ outcome }) => outcomeAddress(outcome))).toEqual(expect.not.arrayContaining(["refund", "audit"]));
		const refund = called("refund", ["receipt"], [{ kind: LACK.action, action: ActionSchema.parse("ShopStepper:refund") }]);
		expect(lacking).toEqual({
			total: 1,
			saturated: false,
			steps: [{ ...refund, round: 3, outcomes: [returned("refund")], path: [called("order", ["cart"]), called("pay", ["order"], [lacksDomain("card")]), refund] }],
		});
	});

	it("states a step whose action the quorum lists as one that leads on but for a granted change request, as the gate refuses its call to a caller that holds every action", async () => {
		const quorum = DeclaredQuorumSchema.parse({
			required: 2,
			attesterKinds: [HOLDER_KIND.person],
			agentKeys: [],
			actions: ["ShopStepper:refund"],
			invokeStep: "Autonomic-invokeGranted",
			proposeStep: "Autonomic-proposeChange",
		});
		const { ready, lacking } = await reachedFrom(reasoner(), from(shop, ["receipt"], EVERY_STEP, quorum));
		expect(ready.map(({ stepName }) => stepName)).not.toContain("refund");
		const refund = called("refund", ["receipt"], [{ kind: LACK.attestations, invokedBy: quorum.invokeStep }]);
		expect(lacking.steps).toEqual([{ ...refund, round: 1, outcomes: [returned("refund")], path: [refund] }]);
	});

	it("states as callable now each step it may call whose domains are held or supplied by its caller, also where it reaches nothing further", async () => {
		const ready = async (held: string[], actions?: string[]) => (await reachedFrom(reasoner(), from(shop, held, actions))).ready.map(({ method }) => method);
		expect((await ready(["cart"])).sort()).toEqual(["ShopStepper-order", "ShopStepper-ship"]);
		expect((await ready(["cart", "order", "receipt"])).sort(), "a step whose product is held is callable again").toEqual(
			expect.arrayContaining(["ShopStepper-order", "ShopStepper-pay"]),
		);
		expect(await ready(["receipt"], ALL_BUT_REFUND)).not.toContain("ShopStepper-refund");
	});

	it("follows a row of steps to its end, however long it is", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(new LongStepper(), [LONG[0] as string]));
		expect(reachable).toMatchObject({ total: LONG.length - 1, saturated: false });
		expect(reachable.outcomes.at(-1)).toMatchObject({ outcome: { domain: LONG.at(-1) }, round: LONG.length - 1 });
	});

	it("lists the nearest domains, and counts each it reached", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(new WideStepper(), ["cart"]));
		expect([reachable.total, reachable.saturated, reachable.outcomes.length]).toEqual([WIDE.length, false, MOST_REACHED]);
	});

	it("takes no longer by much for its rounds, since a round reads the domains of the one before it and not every fact again", async () => {
		const fastest = async (rounds: number): Promise<number> => {
			const facts = reachableFacts({ ...from(new WideStepper(), ["cart"]), rounds });
			const times: number[] = [];
			for (const _ of [1, 2, 3]) {
				const started = performance.now();
				await derivedOf(reasoner(), [RULE_SET.reachable], RULE_SET.reachableQuery, facts, "a closure of steps");
				times.push(performance.now() - started);
			}
			return Math.min(...times);
		};
		const one = await fastest(1);
		expect(await fastest(FIRST_ROUNDS)).toBeLessThan(one * 3);
	});

	it("reaches a domain only where a goal of it has a plan from the same domains", async () => {
		const { reachable } = await reachedFrom(reasoner(), from(shop, ["cart"]));
		const goals = Object.keys(domains);
		const proofs = await goalProofs(reasoner(), goalFactsOf(stepSignatures([shop]), domains, verdictsHeld(EVERY_STEP), ["cart"], goals));
		const planned = proofs.filter(({ held, plans }) => !held && plans.length > 0).map(({ goal }) => goal);
		expect(reachable.outcomes.map(({ outcome }) => outcomeAddress(outcome)).sort()).toEqual(planned.sort());
	});
});
