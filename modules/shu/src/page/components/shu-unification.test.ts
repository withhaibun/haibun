// @vitest-environment jsdom
/** The Unification view: the sections and groups it lists its entries in, the reads it follows, and the graph it opens. What each kind of entry states is
 *  `unification-entries.test.ts`'s, and what every kind of row and column has in common is `unification-workflow.test.ts`'s. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, watchedTestCase, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { CRITERION_CLASS, DOMAIN_UNIFICATION, recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { LackingSchema, OUTCOME, REACHABLE, ReachableSchema, ReadySchema, type THoldings } from "@haibun/core/lib/domains/holdings.js";
import { LACK } from "@haibun/core/lib/domains/lacks.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { BUILT_IN_SCENE, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import type { TCriteriaLinks } from "@haibun/core/lib/records/derivations/criteria.js";
import { STANDING_QUERY_LABEL } from "@haibun/core/lib/records/domains/invalidation.js";
import { type TCriteriaVerdicts } from "@haibun/core/lib/records/domains/task-state.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { PHRASE } from "../../domains/guide.js";
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";
import { setPageBundleUrl } from "../domains/view-script.js";
import { RPC_METHOD, SHU_ATTR, SHU_EVENT, SHU_TAG, UNIFICATION_SECTION } from "../../domains/elements.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import { declareFakeGraphPresenter } from "../../graph-presenter.test-fake.js";
import { declareGraphSpec, declareRegistry, declareSpec } from "../../test/catalog-fixture.js";
import { HOLDINGS_STEP, holdingsShown } from "../../test/holdings-fixture.js";
import {
	arriveAt,
	clearStoredFields,
	mounted,
	movedPageClock,
	nextTask,
	refusalsIn,
	pageLacksStep,
	setupShuTest,
	stepNames,
	stepsShown,
	type TShuTestHandle,
} from "../../test/setup.js";
import { dispatchMarkers, offeredSteps, unknownGoal, type TOffered } from "../../test/unification-fixture.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { hashWithColumns } from "../derivations/address.js";
import { ENTRY_RELATION, FORWARD, stepAddress, WHOLE } from "../derivations/unification-entries.js";
import { trailKey } from "../derivations/outline.js";
import { featureTestId } from "@haibun/core/lib/records/domains/suite.js";
import { REACHED as SHARED } from "@haibun/core/lib/domains/whole-feature.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { lackingSaid, READY, reachableSaid } from "../derivations/forward-sections.js";
import { graphRoute, graphShownBy } from "../derivations/graph-shown.js";
import { route } from "../controllers/route-controller.js";
import { entryHref } from "../derivations/node-links.js";
import { CHAINING, CHAINING_PARAM, STATE_PARAM } from "../domains/route.js";
import type { ShuChoices } from "./shu-choices.js";
import { VIEW } from "../graph/domains/views.js";
import type { TEvent } from "../ports.js";
import { layoutLinkSaid } from "./layout-links.js";
import { productsMismatchPrefix } from "./shu-element.js";
import { LIST_OPEN_AT } from "./open-lists.js";
import { NOTHING_REACHED, ShuUnification } from "./shu-unification.js";
import { badgeSaid } from "./state-badge.js";

/** A requirement's relations where it relates nothing. */
const NO_RELATIONS = { tests: [], targets: [], parts: [], wholes: [] };

/** The step that reads the unification, as the show steps step describes it. */
const UNIFICATION_STEP = {
	method: RPC_METHOD.SHOW_UNIFICATION,
	stepperName: "LogicStepper",
	stepName: "showUnification",
	pattern: "show unification",
	contract: { read: true as const },
	readsRecordsAt: Access.unrestricted,
};

/** The actuality from which a snapshot records its facts. */
const ACTUALITY_FEATURE = "1790000000000-1";

/** A unification snapshot of the actuality, empty except what `offered` states. */
const snapshot = (offered: Partial<TOffered>, read?: TCriteriaVerdicts, links?: TCriteriaLinks): TOffered => offeredSteps(ACTUALITY_FEATURE, offered, read, links);

/** A mounted panel once it applied the snapshot `offered` states. */
const offeredPanel = async (offered: Partial<TOffered>, read?: TCriteriaVerdicts, links?: TCriteriaLinks): Promise<ShuUnification> => {
	const panel = document.body.appendChild(new ShuUnification());
	panel.products = snapshot(offered, read, links);
	await panel.updateComplete;
	return panel;
};

/** The type of the requirements a test's unification lists. */
const REQUIREMENT_TYPE = "Action";
const requirement = (id: string, stated: Partial<TCriteriaVerdicts["requirements"][number]> = {}): TCriteriaVerdicts["requirements"][number] => ({
	persistedAs: REQUIREMENT_TYPE,
	id,
	name: id,
	...NO_RELATIONS,
	verdict: VERDICT.unknown,
	stale: false,
	...stated,
});
const addressOf = (id: string): string => recordCriterionAddress({ persistedAs: REQUIREMENT_TYPE, id });

const waypoint = (outcome: string): TOffered["waypoints"][number] => ({
	outcome,
	description: `the ${outcome}`,
	verdict: VERDICT.proved,
	method: stepMethodName("Acts", "ensure"),
	args: {},
	paramSlots: [],
	proofStatements: [`${outcome} holds`],
	wayfareStatements: [],
	source: { path: "acts.feature.ts" },
	isBackground: false,
	usedBy: [],
	establishedBy: [],
	standingQuery: { persistedAs: STANDING_QUERY_LABEL, id: `${outcome}-query` },
	evaluatedBy: null,
	readRefusal: null,
});
const statement = (id: string): TOffered["watched"][number] => ({
	standingQuery: { persistedAs: STANDING_QUERY_LABEL, id },
	name: id,
	statement: `variable ${id} is set`,
	evaluatedBy: null,
	verdict: null,
	cause: null,
});
const statements = (count: number): TOffered["watched"] => Array.from({ length: count }, (_, i) => statement(`q${i}`));

/** The disclosure of the section `key`, or of the group `key`. */
const sectionOf = (panel: ShuUnification, key: string) => panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-section"](key))}`);
const groupOf = (panel: ShuUnification, key: string) => panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["unification-group"](key))}`);
const headOf = (details: HTMLDetailsElement | null | undefined) => details?.querySelector("summary")?.textContent.replace(/\s+/g, " ").trim();
const rowOf = (panel: ShuUnification, address: string) => panel.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["unification-entry"](address)));
/** Opens or closes a disclosure as a reader does. */
const press = async (panel: ShuUnification, details: HTMLDetailsElement | null | undefined, open: boolean): Promise<void> => {
	if (!details) throw new Error("the view doesn't show the section");
	details.open = open;
	details.dispatchEvent(new Event("toggle"));
	await panel.updateComplete;
};

/** The names of the fixture's domains, which declare no label, so a sentence names each by its key. */
const asNamed = (domain: string): string => domain;

describe("shu-unification", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest();
		clearStoredFields(SHU_TAG.UNIFICATION);
		// The page's route names the open column, and outlasts a test, so each test clears it.
		arriveAt("#");
		declareFakeGraphPresenter({ [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [SEQ_PATH_LABEL]);
	});
	afterEach(() => handle.teardown());

	it("heads each section with its name, the count of its entries and the tally of their verdicts, and links what the guide states of them", async () => {
		setPageBundleUrl(new URL(PAGE_BUNDLE_JS, "https://site.example/").href);
		const panel = await offeredPanel(
			{ requirementClasses: [REQUIREMENT_TYPE, "Row"], goals: [unknownGoal("g")], waypoints: [waypoint("report")] },
			{ requirements: [requirement("mix")], tests: [] },
		);
		expect(headOf(sectionOf(panel, CRITERION_CLASS.requirement))).toBe(`${PHRASE.requirement.said} (1): 1 unknown`);
		expect(headOf(sectionOf(panel, TEST_CASE_KIND.waypoint))).toBe(`${UNIFICATION_SECTION[TEST_CASE_KIND.waypoint]} (1): 1 proved`);
		expect(headOf(sectionOf(panel, "goal")), "a goal isn't a test case").toBe(`${PHRASE.goal.said} (1): 1 unknown`);
		for (const [key, phrase] of [
			[CRITERION_CLASS.requirement, "requirement"],
			[TEST_CASE_KIND.waypoint, "waypoint"],
			["goal", "goal"],
		] as const)
			expect(
				sectionOf(panel, key)
					?.querySelector(`.about ${targetSelector(SHU_TARGETS["guide-phrase"](phrase))}`)
					?.getAttribute("title"),
				key,
			).toBe(PHRASE[phrase].means);
	});

	it("lists the records that the page's queries select, whatever types and fields they name, and each record of a type without a query", async () => {
		handle.teardown();
		const [PLANET, MOON] = ["Planet", "Moon"];
		const asked: unknown[] = [];
		handle = setupShuTest({
			dispatch: (_, { query }) => {
				// The other call reads the values that the settings offer.
				if (query !== undefined) asked.push(query);
				return { vertices: [{ "@id": recordIri(PLANET, "mars"), "@type": PLANET, id: "mars", colour: "red" }], total: 1, saturated: false };
			},
		});
		declareGraphSpec({ types: [PLANET, MOON], rels: { [PLANET]: { colour: "tag" } }, queryable: { [PLANET]: ["colour"] } });
		const named = (persistedAs: string, id: string) => requirement(id, { persistedAs });
		const panel = await offeredPanel({ requirementClasses: [PLANET, MOON] }, { requirements: [named(PLANET, "mars"), named(PLANET, "venus"), named(MOON, "io")], tests: [] });
		const listed = () =>
			[named(PLANET, "mars"), named(PLANET, "venus"), named(MOON, "io")].filter((record) => rowOf(panel, recordCriterionAddress(record)) !== null).map(({ id }) => id);
		expect(listed()).toEqual(["mars", "venus", "io"]);
		expect(asked, "a page without a query reads no selection").toEqual([]);

		panel.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		await panel.updateComplete;
		const expression = panel.shadowRoot?.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["unification-expression"](PLANET)));
		if (expression === null || expression === undefined) throw new Error("the settings offer no expression for a listed type");
		expression.value = 'colour value "red"';
		expression.dispatchEvent(new Event("change"));
		await vi.waitFor(() => expect(listed()).toEqual(["mars", "io"]));
		expect(asked).toEqual([expect.objectContaining({ label: PLANET, expression: 'colour value "red"', named: ["mars", "venus"] })]);
		expect(graphShownBy(route()).queries, "the graph draws by the same query").toEqual({ [PLANET]: 'colour value "red"' });

		const part = () => panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["settings-summary-part"](PLANET)));
		expect(part(), "open settings state what narrows the list, so no line repeats it").toBeNull();
		panel.removeAttribute(SHU_ATTR.SHOW_CONTROLS);
		await panel.updateComplete;
		expect(part()?.textContent).toContain('colour value "red"');
		part()?.click();
		await vi.waitFor(() =>
			expect(panel.shadowRoot?.activeElement?.getAttribute("data-concern"), "the line opens the settings at the control of what it states").toBe(
				SHU_CONCERNS["unification-expression"],
			),
		);
	});

	it("lists the entries of each kind that are in a state the reader chooses, which the address states, with how many are in each", async () => {
		const ids = ["done", "wrong", "open"];
		const requirements = [
			requirement("done", { verdict: VERDICT.proved }),
			requirement("wrong", { verdict: VERDICT.refuted }),
			requirement("open"),
			requirement("old", { verdict: VERDICT.proved, stale: true }),
		];
		const panel = await offeredPanel({ requirementClasses: [REQUIREMENT_TYPE], waypoints: [waypoint("report")] }, { requirements, tests: [] });
		const listed = () => [...ids, "old"].filter((id) => rowOf(panel, addressOf(id)) !== null);
		panel.setAttribute(SHU_ATTR.SHOW_CONTROLS, "");
		await panel.updateComplete;
		const choices = panel.shadowRoot?.querySelector<ShuChoices>(targetSelector(SHU_TARGETS["unification-state"]));
		if (choices === null || choices === undefined) throw new Error("the settings offer no choice of states");
		await choices.updateComplete;
		expect(choices.options.map(({ value }) => value)).toEqual([...Object.values(VERDICT), "stale"]);
		expect(choices.options.find(({ value }) => value === VERDICT.refuted)?.label).toBe("refuted (1)");
		const choose = async (...states: string[]) => {
			choices.onChoose(states);
			await panel.updateComplete;
		};
		const every = panel.shadowRoot?.querySelectorAll(".stated-entry[data-state]").length;
		for (const [states, expected] of [
			[[VERDICT.proved], ["done"]],
			[[VERDICT.refuted], ["wrong"]],
			[[VERDICT.unknown], ["open"]],
			[
				[VERDICT.refuted, VERDICT.unknown],
				["wrong", "open"],
			],
			[["stale"], ["old"]],
			[[], [...ids, "old"]],
		] as const) {
			await choose(...states);
			expect([listed(), route()[STATE_PARAM]], states.join()).toEqual([expected, states]);
			const shown = [...(panel.shadowRoot?.querySelectorAll<HTMLElement>(".stated-entry[data-state]") ?? [])].map(({ dataset }) => dataset.state);
			if (states.length > 0)
				expect(
					shown.every((state) => (states as readonly (string | undefined)[]).includes(state)),
					"an entry of another kind is selected by its state too",
				).toBe(true);
		}
		expect([listed(), panel.shadowRoot?.querySelectorAll(".stated-entry[data-state]").length]).toEqual([[...ids, "old"], every]);
	});

	/** A feature that wrote a report, which a step returns and a requirement is tested by. */
	const FEATURE = {
		config: "suite/tests/config.json",
		path: "/a.feature",
		name: "a",
		outcome: EARL_OUTCOME.passed,
		at: "2026-12-07T00:00:00.000Z",
		generatedBy: `${ACTUALITY_FEATURE}.1.1`,
		cause: null,
	};
	const FEATURE_CASE = { persistedAs: EARL_LABEL.testCase, id: featureTestId(FEATURE) };
	const [TESTED, WRITER] = [addressOf("audit"), recordCriterionAddress(FEATURE_CASE)];
	const ISSUE = { ...stepNames("Issue", "issueReport"), pattern: "issue a report", contract: { read: false as const, products: "report" } };
	const joinedPanel = (): Promise<ShuUnification> => {
		declareRegistry(stepsShown([UNIFICATION_STEP, ISSUE]));
		return offeredPanel(
			{
				suite: { configs: [FEATURE.config], features: [FEATURE], waypoints: [] },
				wholeFeature: { path: [{ criterion: WRITER, after: [], among: [] }], reaches: [{ criterion: WRITER, did: SHARED.generated, of: { concern: "report" } }] },
				goals: [unknownGoal("report")],
			},
			{ requirements: [requirement("audit", { tests: [FEATURE_CASE] })], tests: [] },
		);
	};

	it("walks from a requirement to the feature that tests it, the goal that feature wrote and the step that returns it, and ends where the way comes back", async () => {
		const panel = await joinedPanel();
		const nodeAt = (trail: string[]) => panel.shadowRoot?.querySelector<HTMLDetailsElement>(targetSelector(SHU_TARGETS["outline-node"](trailKey(trail))));
		const relationsAt = (trail: string[]) => [...(nodeAt(trail)?.querySelector(".beneath")?.children ?? [])].map((list) => headOf(list as HTMLDetailsElement));
		const step = stepAddress(ISSUE.method);
		const way = [
			[TESTED, [`${ENTRY_RELATION.tests} (1): 1 proved`]],
			[WRITER, [`${ENTRY_RELATION.wrote} prov:generated (1): 1 unknown`]],
			["report", [`${ENTRY_RELATION.returnedBy} (1)`]],
		] as const;
		const trail: string[] = [];
		for (const [address, relations] of way) {
			trail.push(address);
			expect([nodeAt(trail)?.open, relationsAt(trail)], "a row opens nothing by itself").toEqual([false, []]);
			await press(panel, nodeAt(trail), true);
			expect(relationsAt(trail), `what ${address} relates to beside what it was reached from`).toEqual(relations);
		}
		expect(nodeAt([...trail, step]), "a step that leads back alone ends the way").toBeNull();
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-related"](trailKey([...trail, step]))))?.getAttribute("linkTarget")).toBe(
			JSON.stringify({ method: ISSUE.method }),
		);
		for (const address of [TESTED, WRITER, "report"])
			expect(panel.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["unification-entry"](address))), "an entry has one place, whatever leads to it").toHaveLength(1);
		await press(panel, nodeAt([TESTED]), false);
		expect(relationsAt([TESTED])).toEqual([]);
	});

	it("links the features in review order from the features' section, and lists them as no section or row of their own", async () => {
		const panel = await joinedPanel();
		const link = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-entry-link"](WHOLE)));
		expect(link?.textContent).toBe(UNIFICATION_SECTION[WHOLE]);
		expect(link?.closest("details")).toBe(sectionOf(panel, TEST_CASE_KIND.feature));
		expect(rowOf(panel, WHOLE)).toBeNull();
	});

	it("opens a list of at most LIST_OPEN_AT entries, keeps a longer one closed, and opens it where the address opens the column of one of its entries", async () => {
		const facet = TEST_CASE_KIND.watchedStatement;
		expect(sectionOf(await offeredPanel({ watched: statements(LIST_OPEN_AT) }), facet)?.open, "a section at the bound opens").toBe(true);
		const longer = await offeredPanel({ watched: statements(LIST_OPEN_AT + 1) });
		expect(sectionOf(longer, facet)?.open, "a longer section is closed").toBe(false);
		expect(sectionOf(longer, facet)?.querySelector(".stated-entry"), "a closed section draws none of its entries").toBeNull();
		const addressed = recordCriterionAddress(watchedTestCase("q3"));
		arriveAt(entryHref(addressed));
		await vi.waitFor(() => expect(sectionOf(longer, facet)?.open).toBe(true));
		expect(rowOf(longer, addressed)?.hasAttribute("data-selected")).toBe(true);
	});

	it("keeps a section the reader closed closed through a new read, and as the address names another entry elsewhere", async () => {
		const panel = await offeredPanel({ watched: statements(1), goals: [unknownGoal("g")] });
		await press(panel, sectionOf(panel, "goal"), false);
		panel.products = snapshot({ watched: statements(1), goals: [unknownGoal("g"), unknownGoal("h")] });
		arriveAt(entryHref(recordCriterionAddress(watchedTestCase("q0"))));
		await panel.updateComplete;
		expect(sectionOf(panel, "goal")?.open).toBe(false);
		expect(headOf(sectionOf(panel, "goal"))).toBe(`${PHRASE.goal.said} (2): 2 unknown`);
	});

	it("lists a part beneath the entry it is part of, once, and opens the way to it where the address opens its column", async () => {
		const at = (id: string) => ({ persistedAs: REQUIREMENT_TYPE, id });
		const requirements = [
			requirement("build", { parts: [at("frame")] }),
			requirement("paint", { parts: [at("frame")] }),
			requirement("frame", { wholes: [at("build"), at("paint")] }),
		];
		const panel = await offeredPanel({ requirementClasses: [REQUIREMENT_TYPE] }, { requirements, tests: [] });
		const parts = () =>
			panel.shadowRoot?.querySelector<HTMLDetailsElement>(`details${targetSelector(SHU_TARGETS["outline-relation"](trailKey([addressOf("build")], ENTRY_RELATION.parts)))}`);
		expect(headOf(sectionOf(panel, CRITERION_CLASS.requirement)), "the section counts a part too").toBe(`${PHRASE.requirement.said} (3): 3 unknown`);
		expect(rowOf(panel, addressOf("frame")), "a closed row draws none of its parts").toBeNull();
		arriveAt(entryHref(addressOf("frame")));
		await vi.waitFor(() => expect(headOf(parts())).toBe(`${ENTRY_RELATION.parts} schema:hasPart (1): 1 unknown`));
		expect(parts()?.contains(rowOf(panel, addressOf("frame")) ?? null)).toBe(true);
		expect(rowOf(panel, addressOf("frame"))?.hasAttribute("data-selected")).toBe(true);
		expect(panel.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["unification-entry"](addressOf("frame")))), "a part has one place").toHaveLength(1);
	});

	it("lists the features of a config under the config's name", async () => {
		const config = "suite/tests/config.json";
		const feature = { config, path: "/a.feature", name: "a", outcome: EARL_OUTCOME.passed, at: "2026-12-07T00:00:00.000Z", generatedBy: `${ACTUALITY_FEATURE}.1.1`, cause: null };
		const panel = await offeredPanel({ suite: { configs: [config], features: [feature], waypoints: [] } });
		expect(headOf(groupOf(panel, config))).toBe(`${config} (1): 1 proved`);
	});

	it("opens the derivation of an entry's verdict from its badge, which copies its mark, its verdict and why", async () => {
		const panel = await offeredPanel({}, { requirements: [requirement("build")], tests: [] });
		const badge = panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["unification-entry-state"](addressOf("build"))));
		const why = rowOf(panel, addressOf("build"))?.querySelector(".stated-said")?.textContent.trim();
		expect(badge?.getAttribute("data-copy")).toBe(badgeSaid(VERDICT.unknown, `build: ${why}`));
		const opened = vi.fn();
		document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
		badge?.click();
		document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
		expect(opened.mock.calls[0]?.[0].detail.pane.data).toEqual({ requirement: { persistedAs: REQUIREMENT_TYPE, id: "build" } });
	});

	it("keeps a row's node where an entry joins before it, and where a read leaves the entry as it was", async () => {
		const read = (verdict: typeof VERDICT.unknown | typeof VERDICT.proved): TCriteriaVerdicts => ({
			requirements: [requirement("hang", { tests: [watchedTestCase("door")], verdict })],
			tests: [],
		});
		const panel = await offeredPanel({ watched: [statement("door")], waypoints: [waypoint("reached")], goals: [unknownGoal("second")] }, read(VERDICT.unknown));
		const addresses = [addressOf("hang"), recordCriterionAddress(watchedTestCase("door")), recordCriterionAddress(waypointTestCase("reached")), "second"];
		const held = addresses.map((address) => rowOf(panel, address));
		expect(held).not.toContain(null);
		const joined = { watched: [statement("lamp"), statement("door")], waypoints: [waypoint("first"), waypoint("reached")], goals: [unknownGoal("joined"), unknownGoal("second")] };
		panel.products = snapshot(joined, read(VERDICT.unknown));
		await panel.updateComplete;
		for (const [i, address] of addresses.entries()) expect(rowOf(panel, address), address).toBe(held[i]);
		panel.products = snapshot(joined, read(VERDICT.proved));
		await panel.updateComplete;
		expect(rowOf(panel, addressOf("hang"))?.getAttribute("data-state"), "and states its new verdict").toBe(VERDICT.proved);
	});

	it("shows its next step, its lists or a refusal once it is mounted without products and its read ends, and not a wait alone", async () => {
		const panel = document.body.appendChild(new ShuUnification());
		// The panel's read ends on a later task than its mount.
		await nextTask();
		await panel.updateComplete;
		// Either the actionable empty-state appears, or the panel rendered goals/waypoints lists. The forbidden outcome is only a wait without a path forward.
		const emptyState = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-empty"]));
		const goalsList = sectionOf(panel, "goal");
		const waypointsList = panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-section"](TEST_CASE_KIND.waypoint)));
		expect(!!emptyState || !!goalsList || !!waypointsList || refusalsIn(panel).length > 0).toBe(true);
	});

	it("reads the unification again as a record it states is written, so a page that isn't sent the end of a confidential step follows the unrestricted records the step writes", async () => {
		let snapshotCalls = 0;
		handle.answers((method) => {
			if (method === RPC_METHOD.SHOW_UNIFICATION) snapshotCalls++;
			return snapshot({ waypoints: [waypoint("watched")], requirementClasses: [REQUIREMENT_TYPE] });
		});
		declareRegistry(stepsShown([UNIFICATION_STEP]));
		const stream = handle.eventStream;
		const writeOf = (namedGraph: string) =>
			stream.emit(
				quadObservation(`unit-${namedGraph}`, 1, [
					{ subject: "r-1", predicate: "name", object: "x", namedGraph, timestamp: 1, accessLevel: Access.unrestricted },
				]) as unknown as TEvent,
			);
		const panel = document.body.appendChild(new ShuUnification());
		await vi.waitFor(() => expect(rowOf(panel, recordCriterionAddress(waypointTestCase("watched")))).toBeTruthy());
		expect(snapshotCalls, "the read as the panel mounts").toBe(1);
		writeOf("Unrelated");
		for (const [read, type] of [REQUIREMENT_TYPE, EARL_LABEL.assertion, STANDING_QUERY_LABEL].entries()) {
			writeOf(type);
			await vi.waitFor(() => expect(snapshotCalls, `the read after a write of ${type}, and none after a write of a type it doesn't state`).toBe(read + 2));
		}
		stream.disconnect();
		stream.reconnect();
		await vi.waitFor(() => expect(snapshotCalls, "the read as the stream opens again, since the page wasn't sent what happened between").toBe(5));
	});

	it("a burst of step ends coalesces to ONE snapshot refetch (without a spurious-RPC flood)", async () => {
		// A new subscriber is replayed the whole history, one step end per past step. Refetching per step end is an RPC flood;
		// the panel starts one timer per coalesce window (REFRESH_COALESCE_MS) and the burst rides it, exactly one read.
		handle.teardown();
		const time = movedPageClock();
		handle = setupShuTest();
		let snapshotCalls = 0;
		handle.answers((method) => {
			if (method === RPC_METHOD.SHOW_UNIFICATION) snapshotCalls++;
			return snapshot({ waypoints: [] });
		});
		declareRegistry(stepsShown([UNIFICATION_STEP]));
		const stream = handle.eventStream;
		document.body.appendChild(new ShuUnification()); // subscribes via subscribeBatchedEvents
		await time.idle();
		snapshotCalls = 0; // the read as the panel mounts isn't the burst's
		for (let i = 0; i < 30; i++) stream.emit({ id: `0.${i}`, kind: "lifecycle", type: "step", stage: "end" } as unknown as TEvent); // the whole history, one per past step
		await time.idle();
		expect(snapshotCalls).toBe(1);
	});

	describe("in its forward direction", () => {
		const made = (domain: string, from: string) => ({ method: stepMethodName("Acts", `make${domain}`), stepperName: "Acts", stepName: `make${domain}`, from: [from], lacks: [] });
		/** A domain that a step makes from what is held, or in two rounds from the domain `near`. */
		const reached = (domain: string, round: 1 | 2) => {
			const by = [made(domain, round === 1 ? "held" : "near")];
			return { outcome: { kind: OUTCOME.domain, domain }, label: REACHABLE, round, by, path: round === 1 ? by : [made("near", "held"), ...by] };
		};
		const GRANT = { method: stepMethodName("Acts", "grant"), stepperName: "Acts", stepName: "grant", from: ["held"], lacks: [{ kind: LACK.action, action: "Acts:grant" }] };
		const REACHED = holdingsShown(
			{},
			{
				reachable: ReachableSchema.parse({ total: 2, saturated: false, outcomes: [reached("near", 1), reached("far", 2)] }),
				lacking: LackingSchema.parse({ total: 1, saturated: false, steps: [{ ...GRANT, round: 1, outcomes: [{ kind: OUTCOME.domain, domain: "barred" }], path: [GRANT] }] }),
			},
		);
		const GOALS_SHOWN = { goals: ["held", "near", "far", "barred", "apart"].map(unknownGoal) };
		/** The choice of a direction, by the direction it chooses. */
		const directionOf = (panel: ShuUnification, direction: string) =>
			panel.shadowRoot?.querySelector<HTMLButtonElement>(`${targetSelector(SHU_TARGETS["unification-chaining"])} button[data-value="${direction}"]`);
		/** A mounted view that reads `holdings` once it reasons forward, and the count of those reads. */
		const forwardPanel = async (holdings: THoldings, callable = true) => {
			let reads = 0;
			handle.answers((method) => {
				if (method !== RPC_METHOD.SHOW_HOLDINGS) throw new Error(`the view calls ${method}`);
				reads++;
				return holdings;
			});
			declareRegistry(stepsShown([HOLDINGS_STEP]));
			if (!callable) pageLacksStep(HOLDINGS_STEP.method);
			return { panel: await offeredPanel(GOALS_SHOWN), reads: () => reads };
		};

		it("lists the goals that steps reach from what the page holds, and those one action away, as the rows its first direction lists", async () => {
			const { panel, reads } = await forwardPanel(REACHED);
			expect(reads(), "the view reads what the page holds once it reasons forward").toBe(0);
			expect(directionOf(panel, CHAINING.backward)?.getAttribute("aria-pressed")).toBe("true");
			const entry = rowOf(panel, "near")?.querySelector("a");
			directionOf(panel, CHAINING.forward)?.click();
			await vi.waitFor(() => expect(headOf(sectionOf(panel, FORWARD.reachable))).toBe(`${PHRASE.reachable.said} (2): 2 unknown`));
			expect(headOf(sectionOf(panel, FORWARD.lacking))).toBe(`${PHRASE.lacking.said} (1): 1 unknown`);
			expect([...(panel.shadowRoot?.querySelectorAll(".stated-entry a") ?? [])].map((link) => link.textContent.trim())).toEqual(["near", "far", "barred"]);
			expect(rowOf(panel, "near")?.querySelector("a")?.getAttribute("href"), "a row opens the column it opens in the other direction").toBe(entry?.getAttribute("href"));
			expect(rowOf(panel, "far")?.textContent).toContain(reachableSaid(itemAt(REACHED.reachable.outcomes, 1), asNamed));
			expect(rowOf(panel, "barred")?.textContent).toContain(lackingSaid(itemAt(REACHED.lacking.steps, 0), asNamed));
			expect(sectionOf(panel, "goal"), "one direction shows at a time").toBeNull();
			directionOf(panel, CHAINING.backward)?.click();
			await vi.waitFor(() => expect(sectionOf(panel, "goal")).not.toBeNull());
			expect(reads()).toBe(1);
		});

		it("lists the steps the page may call now before what they lead to, each a link to the step with what it takes and what a reader supplies", async () => {
			const supplied = { ...made("letter", "held"), lacks: [{ kind: LACK.domain, domain: "address" }] };
			const taking = holdingsShown({}, { ready: ReadySchema.parse({ total: 3, saturated: false, steps: [made("near", "held"), supplied, { ...GRANT, from: [], lacks: [] }] }) });
			arriveAt(hashWithColumns([SHU_TAG.UNIFICATION], { [CHAINING_PARAM]: CHAINING.forward }));
			const { panel } = await forwardPanel(taking);
			await vi.waitFor(() => expect(headOf(sectionOf(panel, READY))).toBe(`${PHRASE.ready.said} (3)`));
			const steps = [...(sectionOf(panel, READY)?.querySelectorAll<HTMLElement>(".stated-entry") ?? [])];
			const said = (step: HTMLElement) => [step.querySelector("shu-ref")?.getAttribute("text"), step.querySelector(".stated-said")?.textContent.trim()];
			expect(steps.map(said)).toEqual([
				["Acts-makenear", "uses held"],
				["Acts-makeletter", "uses held; asks for address"],
				["Acts-grant", undefined],
			]);
			expect(panel.shadowRoot?.textContent, "a page whose steps lead nowhere further says so beneath them").toContain(NOTHING_REACHED);
		});

		it("opens in the direction the page's address states, and says so where no step leads on", async () => {
			arriveAt(hashWithColumns([SHU_TAG.UNIFICATION], { [CHAINING_PARAM]: CHAINING.forward }));
			const { panel } = await forwardPanel(holdingsShown({}));
			await vi.waitFor(() => expect(panel.shadowRoot?.textContent).toContain(NOTHING_REACHED));
			expect(directionOf(panel, CHAINING.forward)?.getAttribute("aria-pressed")).toBe("true");
		});

		it("lists a goal that what the page holds reaches and the unification was last read before, as its declaration states it", async () => {
			const later = holdingsShown({}, { reachable: ReachableSchema.parse({ total: 2, saturated: false, outcomes: [reached("near", 1), reached("later", 2)] }) });
			arriveAt(hashWithColumns([SHU_TAG.UNIFICATION], { [CHAINING_PARAM]: CHAINING.forward }));
			const { panel } = await forwardPanel(later);
			await vi.waitFor(() => expect(headOf(sectionOf(panel, FORWARD.reachable))).toBe(`${PHRASE.reachable.said} (2): 2 unknown`));
			expect(rowOf(panel, "later")?.textContent).toContain(reachableSaid(itemAt(later.reachable.outcomes, 1), asNamed));
			expect(rowOf(panel, "near"), "the goals both reads name are listed beside it").not.toBeNull();
		});

		it("draws the refusal of a page that may not read what it holds, and keeps the choice of the direction", async () => {
			arriveAt(hashWithColumns([SHU_TAG.UNIFICATION], { [CHAINING_PARAM]: CHAINING.forward }));
			const { panel, reads } = await forwardPanel(REACHED, false);
			await vi.waitFor(() => expect(refusalsIn(panel)).toHaveLength(1));
			expect(reads(), "refused on the page, without a call").toBe(0);
			expect(directionOf(panel, CHAINING.backward)).not.toBeNull();
		});

		it("lists the criteria and goals alone in a replay as of a step, whatever direction the address states", async () => {
			arriveAt(hashWithColumns([SHU_TAG.UNIFICATION], { [CHAINING_PARAM]: CHAINING.forward }));
			const panel = new ShuUnification();
			panel.setAttribute("as-of", "0.1.2");
			await mounted(panel, { products: snapshot(GOALS_SHOWN) });
			expect(sectionOf(panel, "goal")).not.toBeNull();
			expect(directionOf(panel, CHAINING.forward)).toBeNull();
		});
	});

	it("opens the proof scene as the view's graph, and heads the view with each built-in scene that draws its criteria's types where more than one does", async () => {
		const row = requirement("mix");
		declareSpec({ types: ["Action", "TestCase"] });
		const undrawn = await offeredPanel({}, { requirements: [row], tests: [] });
		expect(undrawn.graphShown(), "no graph where no type conforms to a record, since the page offers no proof scene").toBeUndefined();
		undrawn.remove();
		declareSpec({ types: ["Action", "TestCase"], rels: { Action: { conformsTo: "conformsTo" } }, edgeRanges: { Action: { conformsTo: ["TestCase"] } } });
		const single = await offeredPanel({}, { requirements: [row], tests: [] });
		expect(single.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.proof))), "one scene is the view's graph, without a bar").toBeNull();
		expect(single.graphShown(), "the view's graph tap action opens the proof scene left to right").toEqual({ scene: BUILT_IN_SCENE.proof, layout: VIEW.lr });
		single.remove();
		declareSpec({
			types: ["Action", "TestCase"],
			rels: { Action: { conformsTo: "conformsTo", requires: "requires" } },
			edgeRanges: { Action: { conformsTo: ["TestCase"], requires: ["Action"] } },
		});
		const panel = await offeredPanel({}, { requirements: [row], tests: [] });
		const control = panel.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.proof)));
		expect(control?.textContent.trim()).toBe(`${SHU_SYMBOLS.graph.glyph} ${layoutLinkSaid(BUILT_IN_SCENE.proof, VIEW.td)}`);
		expect(panel.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["row-layout"](BUILT_IN_SCENE.tasksGantt))), "and each other scene that draws them").not.toBeNull();
		const opened = vi.fn();
		document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
		control?.click();
		document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
		expect(opened.mock.calls[0]?.[0].detail.pane.tag).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(opened.mock.calls[0]?.[0].detail.route, "the control opens the graph in the layout's scene").toEqual(graphRoute({ scene: BUILT_IN_SCENE.proof }));
	});

	it("reads the unification from the products dispatch returns, beside the markers and pane it adds", async () => {
		const products = { ...snapshot({ goals: [unknownGoal("g")] }), ...dispatchMarkers(DOMAIN_UNIFICATION, SHU_TAG.UNIFICATION) };
		const panel = document.body.appendChild(new ShuUnification());
		panel.products = products;
		await panel.updateComplete;
		expect(sectionOf(panel, "goal")).toBeTruthy();
	});

	it("takes the actuality its snapshot names as the actuality the page reads, where a fact's step opens, and refuses one that doesn't name an actuality", () => {
		const panel = document.body.appendChild(new ShuUnification());
		panel.products = snapshot({});
		expect(readingActualityFeature()).toBe(ACTUALITY_FEATURE);
		expect(() => {
			panel.products = { satisfiedDomains: [], forward: [], goals: [] };
		}).toThrow(new RegExp(`${productsMismatchPrefix(SHU_TAG.UNIFICATION)}[\\s\\S]*at actuality`));
	});
});
