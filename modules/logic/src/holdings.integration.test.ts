/**
 * What a caller holds and what it reaches from there: the six categories, each record and count within what the caller reads and within its window of time, what isn't settled with the
 * verdict it is held at, and a closure of steps from each category that calls none of them.
 */
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { AStepper, declareSteps, type IHasCycles, type TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { EVERY_ACTION, requestsRead } from "@haibun/core/lib/domains/actions.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { HOLDING, HOLDINGS_IN_ORDER, UNSETTLED, type THolding } from "@haibun/core/lib/domains/holding.js";
import { DOMAIN_HOLDINGS, OUTCOME, outcomeAddress, REACHABLE, type THoldings } from "@haibun/core/lib/domains/holdings.js";
import { LACK } from "@haibun/core/lib/domains/lacks.js";
import { SOFTWARE_AGENT_KIND } from "@haibun/core/lib/domains/principal-record.js";
import { DOMAIN_UNIFICATION, recordCriterionAddress, type TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { EARL_LABEL, TEST_CASE_KIND, verdictAssertions, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { writeEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { formatSeqPath } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { waypointMethod } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { actingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import { runEngineWrite, runWritingOf } from "@haibun/core/lib/records/domains/engine-writes.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { rootInvalidation } from "@haibun/core/lib/records/derivations/dependencies.js";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { Access, AccessQuery, BODY_LABEL, LinkRelations, PRINCIPAL_LABEL, SPECIFIC_RESOURCE_LABEL, type THypermediaTopology } from "@haibun/core/lib/domains/resources.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { StalenessStepper } from "@haibun/core/lib/records/staleness-stepper.js";
import { TIME_BASIS, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import type { TRecordSelection } from "@haibun/core/lib/steps/domains/quad-types.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { getTestWorldWithOptions, testWithWorld } from "@haibun/core/lib/test/lib.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import UrakataStepper from "@haibun/core/steps/urakata-stepper.js";
import { endedSaid } from "./pipelines/held.js";
import { staleAnchorSaid } from "./pipelines/holdings.js";
import LogicStepper from "./logic-stepper.js";

const AT = "2026-12-25T00:00:00.000Z";
const LABEL = { pass: "Pass", badge: "Badge", errand: "Errand", duty: "Duty" } as const;
/** The edge that names who holds a record. */
const KEEPER = "keeper";
/** A type whose records a caller holds as `holding` states, each with a name, its keeper and an errand's place, and the fields it ends by, in `ending`. */
const held = (selector: keyof typeof LABEL, holding: THolding, ending: THypermediaTopology["properties"] = {}) => {
	const stated = Object.fromEntries(Object.keys(ending).map((field) => [field, z.string().optional()]));
	return declareDomain({
		selectors: [selector],
		schema: z.object({
			id: z.string(),
			name: z.string(),
			generatedAtTime: z.string(),
			accessLevel: z.string(),
			after: z.string().optional(),
			...stated,
			[KEEPER]: z.string().optional(),
		}),
		description: selector,
		topology: {
			persistedAs: LABEL[selector],
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			holding,
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel, generatedAtTime: LinkRelations.PUBLISHED.rel, ...ending },
			edges: {
				after: { rel: LinkRelations.REQUIRES.rel, range: LABEL[selector], reference: true },
				[KEEPER]: { rel: LinkRelations.CONTROLLER.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.source },
			},
		},
	});
};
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
/** The key of a guest, who holds a record of each type beside the town's, and of a stranger, who holds none. */
const [GUEST, STRANGER] = ["did:key:zGuest", "did:key:zStranger"];
const keptBy = (did: string) => ({ [KEEPER]: referenceTo(PRINCIPAL_LABEL, did) });
/** What the store holds, where `town` is the principal the instance acts as. */
const recordsAt = (town: string) => [
	...[town, GUEST].map((id) => ({ "@type": PRINCIPAL_LABEL, id, kind: SOFTWARE_AGENT_KIND, name: id, accessLevel: Access.unrestricted })),
	{ "@type": LABEL.pass, id: "p1", name: "the gate's pass", accessLevel: Access.unrestricted, ...keptBy(town) },
	{ "@type": LABEL.pass, id: "p2", name: "the guest's pass", accessLevel: Access.unrestricted, ...keptBy(GUEST) },
	{ "@type": LABEL.badge, id: "b1", name: "a guide's badge", accessLevel: Access.confidential, ...keptBy(town) },
	{ "@type": LABEL.badge, id: "b2", name: "the guest's badge", accessLevel: Access.confidential, ...keptBy(GUEST) },
	{ "@type": LABEL.duty, id: "d1", name: "keep the gate", accessLevel: Access.unrestricted, ...keptBy(town) },
	{ "@type": LABEL.duty, id: "d2", name: "sign the book", accessLevel: Access.unrestricted, ...keptBy(GUEST) },
	{ "@type": LABEL.errand, id: "e1", name: "fetch water", accessLevel: Access.unrestricted, after: { "@id": `${LABEL.errand}:lost` }, ...keptBy(GUEST) },
];

/** The time two badges of `town` ended at, one by its term and one withdrawn. Each was written after the badge that holds, so a read of the latest reads it first. */
const ENDED = "2020-01-01T00:00:00.000Z";
const endedAt = (town: string) =>
	[
		{ id: "b3", until: ENDED },
		{ id: "b4", until: "2999-01-01T00:00:00.000Z", withdrawn: ENDED },
	].map((badge) => ({ "@type": LABEL.badge, name: badge.id, accessLevel: Access.confidential, generatedAtTime: "2026-12-25T00:00:01.000Z", ...badge, ...keptBy(town) }));

/** The domains of who asks, by their key, and of how many errands a step flags. */
const ASKER = "town-asker";
const ERRANDS = "town-errands";
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[ASKER]: string;
		[ERRANDS]: number;
	}
}
/** The id of the page a note quotes. */
const PAGE = "rules";
/** The checks of the town, in the order they were made: the gate failed and then passed, and the wall failed. */
const INSPECTED = [
	{ name: "gate", verdict: VERDICT.refuted, at: AT },
	{ name: "gate", verdict: VERDICT.proved, at: "2026-12-25T00:00:01.000Z" },
	{ name: "wall", verdict: VERDICT.refuted, at: AT },
];
/** Who asks where the caller proved no key. */
const UNPROVEN = "anyone";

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
				held("pass", { category: HOLDING.authority, by: KEEPER }),
				held("badge", { category: HOLDING.credential, by: KEEPER }, { until: LinkRelations.VALID_UNTIL.rel, withdrawn: { rel: LinkRelations.REVOKED.rel, writtenByEngine: true } }),
				held("duty", { category: HOLDING.workspace, by: KEEPER }),
				held("errand", { category: HOLDING.workspace }),
				value("tally"),
				declareDomain({ selectors: [ASKER], schema: z.string(), description: "Who asks, by their key" }),
				declareDomain({ selectors: [ERRANDS], schema: z.coerce.number().int(), description: "How many errands to flag" }),
				...Object.values(FROM).flatMap((domain) => [value(doorOf(domain)), value(roomOf(domain))]),
			],
		}),
	};
	private steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}
	/** Runs `line`'s step of the logic stepper as a caller outside the instance that holds every action, and proved the key `did` where it states one. */
	private asked = async (step: "showHoldings" | "showUnification", did: string, featureStep: TFeatureStep) => {
		const logic = itemAt(
			this.steppers.filter((one) => one instanceof LogicStepper),
			0,
		);
		const caller = callerAt({ held: [EVERY_ACTION], principal: did === UNPROVEN ? undefined : did });
		return await runInCall(caller, () =>
			step === "showHoldings" ? logic.steps[step].action({ selection: undefined }, featureStep) : logic.steps[step].action({ window: undefined }, featureStep),
		);
	};
	steps = declareSteps(
		{
			holdingsOf: {
				description: TEST_STEP,
				gwta: `what {who: ${ASKER}} holds`,
				contract: { products: DOMAIN_HOLDINGS },
				action: async ({ who }, featureStep) => await this.asked("showHoldings", who, featureStep),
			},
			plansOf: {
				description: TEST_STEP,
				gwta: `what {who: ${ASKER}} plans`,
				contract: { products: DOMAIN_UNIFICATION },
				action: async ({ who }, featureStep) => await this.asked("showUnification", who, featureStep),
			},
			flag: {
				description: TEST_STEP,
				gwta: `flag {count: ${ERRANDS}} errands twice each, the last of them confidential since`,
				action: async ({ count }) => {
					const store = this.getWorld().shared.getStore();
					for (const at of Array.from({ length: count }, (_, one) => one)) {
						const name = { label: LABEL.errand, id: `flagged${at}` };
						await store.create({ "@type": name.label, id: name.id, name: name.id, accessLevel: at === count - 1 ? Access.confidential : Access.unrestricted, generatedAtTime: AT });
						for (const written of [at, count + at])
							await runEngineWrite(() => store.create({ ...rootInvalidation(name, new Date(Date.parse(AT) + written), Access.unrestricted), depth: 1 }));
					}
					return OK;
				},
			},
			keep: {
				description: TEST_STEP,
				gwta: "keep what is held",
				action: async () => {
					const store = this.getWorld().shared.getStore();
					for (const record of recordsAt(actingPrincipal(this.getWorld()))) await store.create({ ...record, generatedAtTime: AT });
					return OK;
				},
			},
			end: {
				description: TEST_STEP,
				gwta: "keep two badges that ended",
				action: async () => {
					for (const record of endedAt(actingPrincipal(this.getWorld()))) await runWritingOf(LABEL.badge, () => this.getWorld().shared.getStore().create(record));
					return OK;
				},
			},
			hide: {
				description: TEST_STEP,
				gwta: "keep the errand that another names, for its owner alone",
				action: async () => {
					await this.getWorld().shared.getStore().create({ "@type": LABEL.errand, id: "lost", name: "hide", accessLevel: Access.confidential, generatedAtTime: AT });
					return OK;
				},
			},
			page: {
				description: TEST_STEP,
				gwta: `keep a page that states {text: ${DOMAIN_TEXT}}`,
				action: async ({ text }) => {
					const page = { "@type": BODY_LABEL, id: PAGE, content: text, mediaType: MEDIA_TYPE.markdown, generatedAtTime: AT, accessLevel: Access.unrestricted };
					await this.getWorld().shared.getStore().merge(page);
					return OK;
				},
			},
			inspect: {
				description: TEST_STEP,
				gwta: "inspect the gate twice and the wall once",
				action: async (_, featureStep) => {
					const [assertor, subject] = [
						{ id: "inspector", name: "the inspector", accessLevel: Access.unrestricted },
						{ id: "town", accessLevel: Access.unrestricted },
					];
					for (const [nth, { name, verdict, at }] of INSPECTED.entries()) {
						const asserted = {
							step: `${formatSeqPath(featureStep.seqPath)}.${nth}`,
							verdict,
							info: `${name} was looked at`,
							used: [],
							accessLevel: Access.unrestricted,
							testCaseLevel: Access.unrestricted,
						};
						await writeEarlAssertions(this.getWorld().shared.getStore(), verdictAssertions(assertor, subject, { id: name, name, kind: TEST_CASE_KIND.check }, asserted), at);
					}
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

const STEPPERS = [Haibun, VariablesStepper, ResourcesStepper, AuthorityStepper, LogicStepper, StalenessStepper, UrakataStepper, WayfareStepper, TownStepper];
/** Runs each line of `before`, then each of `lines`, and returns the products each of those showed. */
const productsOf = async <T>(before: readonly string[], lines: readonly string[]): Promise<T[]> => {
	const named = lines.map((line, at) => `given shown${at} as ${line}`);
	const ran = await testWithWorld(getTestWorldWithOptions(), [...before, ...named].join("\n"), STEPPERS);
	expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	return await Promise.all(lines.map(async (_, at) => (await ran.world.shared.get(`shown${at}`)) as T));
};
/** Keeps the records, counts them, runs each line, and returns the holdings each showed. */
const shown = (...lines: string[]): Promise<THoldings[]> => productsOf(["keep what is held", "count them"], lines);
/** The line that shows what is held of the records `selection` selects. */
const showing = (selection: TRecordSelection): string => `show holdings of ${JSON.stringify(JSON.stringify(selection))}`;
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
			const at = (one: string) => read?.reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === one);
			expect(at(doorOf(domain)), domain).toMatchObject({ label: REACHABLE, round: 1, by: [{ from: [domain], lacks: [] }] });
			expect(at(roomOf(domain)), domain).toMatchObject({
				label: REACHABLE,
				round: 2,
				by: [{ from: [doorOf(domain)], lacks: [] }],
				path: [{ from: [domain] }, { from: [doorOf(domain)] }],
			});
		}
	});

	it("reaches over two steps from a record that isn't settled, by the domain of its type", async () => {
		const [read] = await productsOf<THoldings>(["flag 1 errands twice each, the last of them confidential since"], ["show holdings"]);
		expect(category(read, UNSETTLED)?.held.map(({ domain }) => domain)).toEqual([FROM.workspace]);
		const room = read?.reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === roomOf(FROM.workspace));
		expect(room).toMatchObject({ label: REACHABLE, round: 2, path: [{ from: [FROM.workspace] }, { from: [doorOf(FROM.workspace)] }] });
	});

	it("reaches the criterion of a waypoint as it reaches what a step returns, and lists a call of it among those ready where what it takes is held", async () => {
		const taking = (domain: string) => `The room is aired by {it: ${domain}}`;
		const [near, far] = [taking(FROM.credential), `${taking(doorOf(FROM.credential))} once more`];
		const aired = [near, far].flatMap((outcome) => [wayfareHeading(outcome), 'set aired as "yes"', `waypoint ${outcome} with variable aired is "yes"`]);
		const [read] = await productsOf<THoldings>([...aired, "Scenario: held", "keep what is held"], ["show holdings"]);
		const reached = (outcome: string) => read?.reachable.outcomes.find((one) => outcomeAddress(one.outcome) === recordCriterionAddress(waypointTestCase(outcome)));
		expect(reached(near)).toMatchObject({
			outcome: { kind: OUTCOME.criterion },
			label: REACHABLE,
			round: 1,
			path: [{ method: waypointMethod(near), from: [FROM.credential], lacks: [] }],
		});
		expect(reached(far)).toMatchObject({ label: REACHABLE, round: 2, path: [{ from: [FROM.credential] }, { method: waypointMethod(far), from: [doorOf(FROM.credential)] }] });
		const ready = read?.ready.steps.map(({ method }) => method);
		expect(ready).toContain(waypointMethod(near));
		expect(ready).not.toContain(waypointMethod(far));
	});

	it("holds an identity, an action and a credential of the caller's own alone, and tells each of two callers that read both its own", async () => {
		const [town, guest, stranger, unproven] = await shown("show holdings", `what "${GUEST}" holds`, `what "${STRANGER}" holds`, `what "${UNPROVEN}" holds`);
		const own = (read: THoldings | undefined) => [HOLDING.identity, HOLDING.authority, HOLDING.credential, HOLDING.workspace].map((name) => recordsOf(read, name).sort());
		expect(own(town)).toEqual([[`${PRINCIPAL_LABEL}:${town?.principal}`], [`${LABEL.pass}:p1`], [`${LABEL.badge}:b1`], [`${LABEL.duty}:d1`, `${LABEL.errand}:e1`]]);
		expect(own(guest)).toEqual([[`${PRINCIPAL_LABEL}:${GUEST}`], [`${LABEL.pass}:p2`], [`${LABEL.badge}:b2`], [`${LABEL.duty}:d2`, `${LABEL.errand}:e1`]]);
		for (const none of [stranger, unproven]) expect(own(none), "a caller reads the records of others, and holds none").toEqual([[], [], [], [`${LABEL.errand}:e1`]]);
		expect([guest, stranger, unproven].map((read) => read?.principal)).toEqual([GUEST, STRANGER, null]);
	});

	it("starts a plan and what is reachable from the caller's own credential, and from no other party's", async () => {
		const [town, guest, stranger] = await productsOf<TUnification>(["keep what is held"], ["show unification", `what "${GUEST}" plans`, `what "${STRANGER}" plans`]);
		const badges = (read: TUnification | undefined) => [...new Set(JSON.stringify(read?.goals).match(/"id":"b\d"/g))];
		expect([town, guest, stranger].map(badges)).toEqual([['"id":"b1"'], ['"id":"b2"'], []]);
		const [reached] = await shown(`what "${STRANGER}" holds`);
		const door = reached?.reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === doorOf(FROM.credential));
		expect(door?.by, "a badge is what the caller would supply").toEqual([expect.objectContaining({ from: [], lacks: [{ kind: LACK.domain, domain: FROM.credential }] })]);
	});

	it("holds no record that ended: it is listed as unsettled with why, and nothing is planned or reached from it", async () => {
		const both = ["keep what is held", "keep two badges that ended"];
		const [read] = await productsOf<THoldings>(both, ["show holdings"]);
		expect(category(read, HOLDING.credential)?.held).toEqual([expect.objectContaining({ total: 1, saturated: false, records: [expect.objectContaining({ id: "b1" })] })]);
		const ended = (category(read, UNSETTLED)?.held ?? []).flatMap(({ records }) => records).filter(({ persistedAs }) => persistedAs === LABEL.badge);
		expect(ended.map(({ id, verdict, why }) => [id, verdict, why]).toSorted()).toEqual([
			["b3", VERDICT.refuted, endedSaid("until", false, ENDED)],
			["b4", VERDICT.refuted, endedSaid("withdrawn", true, ENDED)],
		]);
		const [planned] = await productsOf<TUnification>(both, ["show unification"]);
		expect([...new Set(JSON.stringify(planned?.goals).match(/"id":"b\d"/g))]).toEqual(['"id":"b1"']);
		const [alone] = await productsOf<THoldings>(["keep two badges that ended"], ["show holdings"]);
		const door = alone?.reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === doorOf(FROM.credential));
		expect(door?.by, "a badge is what the caller would supply").toEqual([expect.objectContaining({ from: [], lacks: [{ kind: LACK.domain, domain: FROM.credential }] })]);
	});

	it("states a record stale to a caller that reads the record now, whatever level its invalidation was written at", async () => {
		const [read, own] = await productsOf<THoldings>(
			["keep what is held", "flag 2 errands twice each, the last of them confidential since"],
			[`reading at ${Access.unrestricted}, show holdings`, "show holdings"],
		);
		expect(recordsOf(read, UNSETTLED)).toEqual([`${LABEL.errand}:flagged0`]);
		expect(recordsOf(own, UNSETTLED).sort()).toEqual([`${LABEL.errand}:flagged0`, `${LABEL.errand}:flagged1`, `${LABEL.errand}:lost`]);
	});

	it("holds as unsettled each test case whose latest assertion doesn't prove it, with the verdict and what the assertion states", async () => {
		const [read] = await productsOf<THoldings>(["inspect the gate twice and the wall once"], ["show holdings"]);
		const [wall, ...others] = (category(read, UNSETTLED)?.held ?? []).flatMap(({ records }) => records);
		expect(others, "a test case that passed since isn't listed").toEqual([]);
		expect(wall).toEqual({ persistedAs: EARL_LABEL.testCase, id: "wall", title: "wall", verdict: VERDICT.refuted, why: "wall was looked at" });
	});

	it("holds as unsettled an anchor whose Body changed after it was quoted, and not one that quotes the Body as it reads", async () => {
		const quoting = (exact: string) => [`annotate ${BODY_LABEL} "${PAGE}" quoting "${exact}" with "Noted."`];
		const [read] = await productsOf<THoldings>(
			['keep a page that states "The gate shuts at nine."', ...quoting("nine"), 'keep a page that states "The gate shuts at ten."', ...quoting("ten")],
			["show holdings"],
		);
		const anchors = (category(read, UNSETTLED)?.held ?? []).flatMap(({ records }) => records).filter(({ persistedAs }) => persistedAs === SPECIFIC_RESOURCE_LABEL);
		expect(anchors.map(({ verdict, why }) => [verdict, why])).toEqual([[VERDICT.unknown, staleAnchorSaid({ label: BODY_LABEL, id: PAGE })]]);
	});

	it("answers in a store with more invalidations than one read returns, and says that more can be stale", async () => {
		const count = MAX_PAGE_ROWS / 2 + 1;
		const [read] = await productsOf<THoldings>([`flag ${count} errands twice each, the last of them confidential since`], ["show holdings"]);
		expect(category(read, UNSETTLED)).toMatchObject({ saturated: true, total: count });
	});

	it("spells each domain a step takes as what is held or reached in an earlier round is spelled", async () => {
		const [read] = await shown("show holdings");
		const at = new Map<string, number>([
			...(read?.categories ?? []).flatMap(({ held }) => held.map(({ domain }): [string, number] => [domain, 0])),
			...(read?.reachable.outcomes ?? []).map(({ outcome, round }): [string, number] => [outcomeAddress(outcome), round]),
		]);
		for (const { round, by } of read?.reachable.outcomes ?? []) for (const { from } of by) for (const domain of from) expect(at.get(domain), domain).toBeLessThan(round);
	});

	it("holds as unknown a record that one it holds names and it reads none of, with its reason", async () => {
		const [read] = await shown("show holdings");
		const [reference] = category(read, UNSETTLED)?.held.flatMap(({ records }) => records) ?? [];
		expect(reference).toEqual({ persistedAs: LABEL.errand, id: "lost", verdict: VERDICT.unknown, why: expect.stringContaining(`${LABEL.errand}:lost`) });
	});

	it("tells an unrestricted caller nothing of a confidential record, in a category, a count or a domain reached", async () => {
		const [read, own] = await shown(`reading at ${Access.unrestricted}, show holdings`, "show holdings");
		expect(read?.level).toBe(Access.unrestricted);
		expect(category(read, HOLDING.credential)).toEqual({ category: HOLDING.credential, total: 0, saturated: false, held: [] });
		expect(recordsOf(own, HOLDING.credential)).toEqual([`${LABEL.badge}:b1`]);
		const door = read?.reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === doorOf(FROM.credential));
		expect(door?.by, "a badge is what the caller would supply").toEqual([expect.objectContaining({ from: [], lacks: [{ kind: LACK.domain, domain: FROM.credential }] })]);
	});

	it("tells an unrestricted caller nothing of a confidential record in a goal's plan, which states the record it starts from to its reader", async () => {
		const [read, own] = await productsOf<TUnification>(["keep what is held"], [`reading at ${Access.unrestricted}, show unification`, "show unification"]);
		const statesBadge = (unification: TUnification | undefined) => JSON.stringify(unification?.goals).includes('"b1"');
		expect([statesBadge(read), statesBadge(own)]).toEqual([false, true]);
	});

	it("gives a caller that doesn't read every record one answer whether a record it can't read is held or not", async () => {
		const LINE = `reading at ${Access.unrestricted}, show holdings`;
		const [absent] = await productsOf<THoldings>(["keep what is held"], [LINE]);
		const [hidden] = await productsOf<THoldings>(["keep what is held", "keep the errand that another names, for its owner alone"], [LINE]);
		const told = (read: THoldings | undefined) => [read?.categories.filter((one) => one.category !== HOLDING.fact), read?.reachable, read?.lacking];
		expect(told(hidden)).toEqual(told(absent));
	});

	it("reaches from a record it holds alone only what a goal's proof plans from that record", async () => {
		const [read] = await productsOf<THoldings>(["keep what is held"], ["show holdings"]);
		const [unification] = await productsOf<TUnification>(["keep what is held"], ["show unification"]);
		expect(category(read, HOLDING.fact)?.held, "no step returned a pass").not.toContainEqual(expect.objectContaining({ domain: RENEWS.product }));
		expect(read?.reachable.outcomes.map(({ outcome }) => outcomeAddress(outcome))).toContain(RENEWS.from);
		const resolution = unification?.goals.find(({ domain }) => domain === RENEWS.from)?.resolution;
		expect(resolution?.plans.map(({ bindings }) => bindings)).toEqual([[{ kind: "record", domain: RENEWS.product, record: { persistedAs: LABEL.pass, id: "p1" } }]]);
	});

	it("narrows the records and the products to its window, and not the actions the caller holds", async () => {
		const inWindow = (to: string): string => showing({ accessLevel: AccessQuery.all, window: { by: WINDOW_BY.written, basis: TIME_BASIS.generated, to } });
		const [before, all] = await shown(inWindow("2020-01-01T00:00:00.000Z"), "show holdings");
		expect(recordsOf(before, HOLDING.workspace)).toEqual([]);
		expect(recordsOf(all, HOLDING.workspace).sort()).toEqual([`${LABEL.duty}:d1`, `${LABEL.errand}:e1`]);
		const actions = (read: THoldings | undefined) => category(read, HOLDING.authority)?.held.flatMap(({ values }) => values ?? []);
		expect(actions(before)).toEqual(actions(all));
		expect(before?.selection.window).toBeDefined();
	});

	it("selects the records and the products stored at exactly the level it states, and what they reach, and not the actions the caller holds", async () => {
		const [priv, pub, all] = await shown(showing({ accessLevel: AccessQuery.confidential }), showing({ accessLevel: AccessQuery.unrestricted }), "show holdings");
		expect([priv, pub, all].map((read) => recordsOf(read, HOLDING.credential))).toEqual([[`${LABEL.badge}:b1`], [], [`${LABEL.badge}:b1`]]);
		expect([priv, pub, all].map((read) => recordsOf(read, HOLDING.workspace).sort())).toEqual([
			[],
			[`${LABEL.duty}:d1`, `${LABEL.errand}:e1`],
			[`${LABEL.duty}:d1`, `${LABEL.errand}:e1`],
		]);
		const doorTaken = (read: THoldings | undefined) => read?.reachable.outcomes.find(({ outcome }) => outcomeAddress(outcome) === doorOf(FROM.credential))?.by[0]?.from;
		expect([priv, pub].map(doorTaken), "a badge that isn't selected is the caller's to supply").toEqual([[FROM.credential], []]);
		const actions = (read: THoldings | undefined) => category(read, HOLDING.authority)?.held.flatMap(({ values }) => values ?? []);
		expect(actions(pub)).toEqual(actions(all));
		expect([priv, pub, all].map((read) => read?.selection.accessLevel)).toEqual([AccessQuery.confidential, AccessQuery.unrestricted, AccessQuery.all]);
	});

	it("selects what isn't settled by the level its record is stored at, and names no record as missing that another level holds", async () => {
		const [priv, pub] = await productsOf<THoldings>(
			["keep what is held", "keep the errand that another names, for its owner alone", "flag 2 errands twice each, the last of them confidential since"],
			[showing({ accessLevel: AccessQuery.confidential }), showing({ accessLevel: AccessQuery.unrestricted })],
		);
		expect([priv, pub].map((read) => recordsOf(read, UNSETTLED))).toEqual([[`${LABEL.errand}:flagged1`], [`${LABEL.errand}:flagged0`]]);
	});

	it("is a read whose call actuality leaves no record of, since it opens no view", () => {
		const { showHoldings } = new LogicStepper().steps;
		expect(showHoldings.contract).toEqual({ products: DOMAIN_HOLDINGS });
		expect(requestsRead(showHoldings)).toBe(true);
	});
});
