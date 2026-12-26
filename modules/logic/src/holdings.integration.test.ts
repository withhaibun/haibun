/**
 * What a caller holds and what it reaches from there: the six categories, each record and count within what the caller reads and within its window of time, what isn't settled with the
 * verdict it is held at, and a closure of steps from each category that calls none of them.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, type IHasCycles } from "@haibun/core/lib/steps/domains/stepper.js";
import { requestsRead } from "@haibun/core/lib/domains/actions.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { HOLDING, HOLDINGS_IN_ORDER, UNSETTLED, type THolding } from "@haibun/core/lib/domains/holding.js";
import { DOMAIN_HOLDINGS, REACHABLE, type THoldings } from "@haibun/core/lib/domains/holdings.js";
import { SOFTWARE_AGENT_KIND } from "@haibun/core/lib/domains/principal-record.js";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access, LinkRelations, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { StalenessStepper } from "@haibun/core/lib/records/staleness-stepper.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { getTestWorldWithOptions, testWithWorld } from "@haibun/core/lib/test/lib.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import UrakataStepper from "@haibun/core/steps/urakata-stepper.js";
import LogicStepper from "./logic-stepper.js";

const AT = "2026-12-25T00:00:00.000Z";
const LABEL = { pass: "Pass", badge: "Badge", errand: "Errand" } as const;
/** A type whose records a caller holds in `holding`, each with a name and an errand's place. */
const held = (selector: keyof typeof LABEL, holding: THolding) =>
	declareDomain({
		selectors: [selector],
		schema: z.object({ id: z.string(), name: z.string(), generatedAtTime: z.string(), accessLevel: z.string(), after: z.string().optional() }),
		description: selector,
		topology: {
			persistedAs: LABEL[selector],
			id: "id",
			accessLevel: [Access.private, Access.public],
			holding,
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.PUBLISHED.rel },
			edges: { after: { rel: LinkRelations.REQUIRES.rel, range: LABEL[selector], reference: true } },
		},
	});
const value = (selector: string) => declareDomain({ selectors: [selector], schema: z.object({ id: z.string() }), description: selector });
/** The domains a proof starts from here, one of each category a type or a product can declare, and what two steps in a row reach from each. */
const FROM = {
	[HOLDING.identity]: "principal-individual",
	[HOLDING.authority]: "pass",
	[HOLDING.credential]: "badge",
	[HOLDING.fact]: "tally",
	[HOLDING.workspace]: "errand",
} as const;
const doorOf = (domain: string): string => `${domain}-door`;
const roomOf = (domain: string): string => `${domain}-room`;
const RECORDS = [
	{ "@type": PRINCIPAL_LABEL, id: "did:web:town.example", kind: SOFTWARE_AGENT_KIND, name: "the town", accessLevel: Access.public },
	{ "@type": LABEL.pass, id: "p1", name: "the gate's pass", accessLevel: Access.public },
	{ "@type": LABEL.badge, id: "b1", name: "a guide's badge", accessLevel: Access.private },
	{ "@type": LABEL.errand, id: "e1", name: "fetch water", accessLevel: Access.public, after: { "@id": `${LABEL.errand}:lost` } },
];

/** The one step that issues a pass takes the room a pass leads to, so a goal of that room has a plan only where a pass is held. */
const RENEWS = { from: roomOf(FROM[HOLDING.authority]), product: FROM[HOLDING.authority] };

/** The steps called of those that lead on, which a read of what is reachable calls none of. */
const calls: string[] = [];
const uncalled = (name: string) => () => {
	calls.push(name);
	return Promise.resolve(OK);
};

class TownStepper extends AStepper implements IHasCycles {
	description = "Keeps a pass, a badge and an errand, and opens a room in two steps from each";
	cycles = {
		getConcerns: () => ({
			domains: [
				held("pass", HOLDING.authority),
				held("badge", HOLDING.credential),
				held("errand", HOLDING.workspace),
				value("tally"),
				...Object.values(FROM).flatMap((domain) => [value(doorOf(domain)), value(roomOf(domain))]),
			],
		}),
	};
	steps = declareSteps(
		{
			keep: {
				description: TEST_STEP,
				gwta: "keep what is held",
				action: async () => {
					const store = this.getWorld().shared.getStore();
					for (const record of RECORDS) await store.create({ ...record, generatedAtTime: AT });
					return OK;
				},
			},
			hide: {
				description: TEST_STEP,
				gwta: "keep the errand that another names, for its owner alone",
				action: async () => {
					await this.getWorld().shared.getStore().create({ "@type": LABEL.errand, id: "lost", name: "hide", accessLevel: Access.private, generatedAtTime: AT });
					return OK;
				},
			},
			count: { description: TEST_STEP, gwta: "count them", contract: { products: "tally" }, action: async () => actionOKWithProducts({ id: "three" }) },
			renew: { description: TEST_STEP, gwta: `renew a pass in {it: ${RENEWS.from}}`, contract: { products: RENEWS.product }, action: uncalled("renew") },
			...Object.fromEntries(
				Object.values(FROM).flatMap((domain, at) => [
					[`knock${at}`, { description: TEST_STEP, gwta: `knock at ${domain} with {it: ${domain}}`, contract: { products: doorOf(domain) }, action: uncalled(`knock${at}`) }],
					[`enter${at}`, { description: TEST_STEP, gwta: `enter ${domain} by {it: ${doorOf(domain)}}`, contract: { products: roomOf(domain) }, action: uncalled(`enter${at}`) }],
				]),
			),
		},
		OUTSIDE_ACTION.create,
	);
}

const STEPPERS = [Haibun, VariablesStepper, ResourcesStepper, AuthorityStepper, LogicStepper, StalenessStepper, UrakataStepper, TownStepper];
/** Runs each line of `before`, then each of `lines`, and returns the products each of those showed. */
const productsOf = async <T>(before: readonly string[], lines: readonly string[]): Promise<T[]> => {
	const named = lines.map((line, at) => `given shown${at} as ${line}`);
	const ran = await testWithWorld(getTestWorldWithOptions(), [...before, ...named].join("\n"), STEPPERS);
	expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	return await Promise.all(lines.map(async (_, at) => (await ran.world.shared.get(`shown${at}`)) as T));
};
/** Keeps the records, counts them, runs each line, and returns the holdings each showed. */
const shown = (...lines: string[]): Promise<THoldings[]> => productsOf(["keep what is held", "count them"], lines);
const category = (read: THoldings | undefined, name: string) => read?.categories.find((one) => one.category === name);
const recordsOf = (read: THoldings | undefined, name: string): string[] =>
	(category(read, name)?.held ?? []).flatMap(({ records }) => records.map(({ persistedAs, id }) => `${persistedAs}:${id}`));

describe("what a caller holds", { timeout: 60_000 }, () => {
	it("states every category in one order, each with what it holds, and calls none of the steps it reaches", async () => {
		const [read] = await shown("show holdings");
		expect(read?.categories.map((one) => one.category)).toEqual(HOLDINGS_IN_ORDER);
		expect(category(read, HOLDING.authority)?.held.find(({ domain }) => domain === FROM.authority)).toMatchObject({
			total: 1,
			saturated: false,
			records: [{ persistedAs: LABEL.pass, id: "p1", title: "the gate's pass" }],
		});
		expect(
			category(read, HOLDING.authority)?.held.some(({ values }) => (values ?? []).length > 0),
			"the actions the caller holds",
		).toBe(true);
		expect(category(read, HOLDING.fact)?.held.some(({ domain }) => domain === FROM.fact)).toBe(true);
		expect(calls).toEqual([]);
	});

	it("reaches over two steps from each category, and labels what it reaches reachable", async () => {
		const [read] = await shown("show holdings");
		for (const domain of Object.values(FROM)) {
			const at = (one: string) => read?.reachable.domains.find((reached) => reached.domain === one);
			expect(at(doorOf(domain)), domain).toMatchObject({ label: REACHABLE, round: 1, by: [{ from: [domain], supplies: [] }] });
			expect(at(roomOf(domain)), domain).toMatchObject({ label: REACHABLE, round: 2, by: [{ from: [doorOf(domain)], supplies: [] }] });
		}
	});

	it("spells each domain a step takes as what is held or reached in an earlier round is spelled", async () => {
		const [read] = await shown("show holdings");
		const at = new Map<string, number>([
			...(read?.categories ?? []).flatMap(({ held }) => held.map(({ domain }): [string, number] => [domain, 0])),
			...(read?.reachable.domains ?? []).map(({ domain, round }): [string, number] => [domain, round]),
		]);
		for (const { round, by } of read?.reachable.domains ?? []) for (const { from } of by) for (const domain of from) expect(at.get(domain), domain).toBeLessThan(round);
	});

	it("holds as unknown a record that one it holds names and it reads none of, with its reason", async () => {
		const [read] = await shown("show holdings");
		const [reference] = category(read, UNSETTLED)?.held.flatMap(({ records }) => records) ?? [];
		expect(reference).toEqual({ persistedAs: LABEL.errand, id: "lost", verdict: VERDICT.unknown, why: expect.stringContaining(`${LABEL.errand}:lost`) });
	});

	it("tells a public caller nothing of a private record, in a category, a count or a domain reached", async () => {
		const [read, own] = await shown("reading at public, show holdings", "show holdings");
		expect(read?.level).toBe(Access.public);
		expect(category(read, HOLDING.credential)).toEqual({ category: HOLDING.credential, total: 0, saturated: false, held: [] });
		expect(recordsOf(own, HOLDING.credential)).toEqual([`${LABEL.badge}:b1`]);
		const door = read?.reachable.domains.find(({ domain }) => domain === doorOf(FROM.credential));
		expect(door?.by, "a badge is what the caller would supply").toEqual([expect.objectContaining({ from: [], supplies: [FROM.credential] })]);
	});

	it("tells a public caller nothing of a private record in a goal's plan, which states the record it starts from to its reader", async () => {
		const [read, own] = await productsOf<TUnification>(["keep what is held"], ["reading at public, show unification", "show unification"]);
		const statesBadge = (unification: TUnification | undefined) => JSON.stringify(unification?.goals).includes('"b1"');
		expect([statesBadge(read), statesBadge(own)]).toEqual([false, true]);
	});

	it("gives a caller that doesn't read every record one answer whether a record it can't read is held or not", async () => {
		const LINE = "reading at public, show holdings";
		const [absent] = await productsOf<THoldings>(["keep what is held"], [LINE]);
		const [hidden] = await productsOf<THoldings>(["keep what is held", "keep the errand that another names, for its owner alone"], [LINE]);
		const told = (read: THoldings | undefined) => [read?.categories.filter((one) => one.category !== HOLDING.fact), read?.reachable, read?.lacking];
		expect(told(hidden)).toEqual(told(absent));
	});

	it("reaches from a record it holds alone only what a goal's proof plans from that record", async () => {
		const [read] = await productsOf<THoldings>(["keep what is held"], ["show holdings"]);
		const [unification] = await productsOf<TUnification>(["keep what is held"], ["show unification"]);
		expect(category(read, HOLDING.fact)?.held, "no step returned a pass").not.toContainEqual(expect.objectContaining({ domain: RENEWS.product }));
		expect(read?.reachable.domains.map(({ domain }) => domain)).toContain(RENEWS.from);
		const resolution = unification?.goals.find(({ domain }) => domain === RENEWS.from)?.resolution;
		expect(resolution?.plans.map(({ bindings }) => bindings)).toEqual([[{ kind: "record", domain: RENEWS.product, record: { persistedAs: LABEL.pass, id: "p1" } }]]);
	});

	it("narrows the records and the products to its window, and not the actions the caller holds", async () => {
		const inWindow = (to: string): string => `show holdings in window ${JSON.stringify(JSON.stringify({ by: WINDOW_BY.written, basis: TIME_BASIS.generated, to }))}`;
		const [before, all] = await shown(inWindow("2020-01-01T00:00:00.000Z"), "show holdings");
		expect(recordsOf(before, HOLDING.workspace)).toEqual([]);
		expect(recordsOf(all, HOLDING.workspace)).toEqual([`${LABEL.errand}:e1`]);
		const actions = (read: THoldings | undefined) => category(read, HOLDING.authority)?.held.flatMap(({ values }) => values ?? []);
		expect(actions(before)).toEqual(actions(all));
		expect(before?.window).toBeDefined();
	});

	it("is a read whose call actuality leaves no record of, since it opens no view", () => {
		const { showHoldings } = new LogicStepper().steps;
		expect(showHoldings.contract).toEqual({ products: DOMAIN_HOLDINGS });
		expect(requestsRead(showHoldings)).toBe(true);
	});
});
