// @vitest-environment jsdom
/** The graph view's saved scenes: the ones a reader picks among, which it reads as their controls open and again after a save, and the refusal of
 *  each read and each save, which the view draws. */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { LitElement } from "lit";
import { CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { AccessQuery, SCENE_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { SPATIAL_CELL_FIELD } from "@haibun/core/lib/domains/query-surface.js";
import { DENOTES } from "@haibun/core/lib/domains/references.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { SHU_ATTR, SHU_TAG } from "../../../domains/elements.js";
import { declareDelegations } from "../../../test/authority-fixture.js";
import { catalogOf, declareRegistry, type TCatalogSpec } from "../../../test/catalog-fixture.js";
import { setupShuTest, stepsShown, type TShuTestHandle, mounted, nextTask, refusalsIn, arriveAt } from "../../../test/setup.js";
import { clustersOf } from "../../../test/scene-layout.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { ShuRefusal } from "../../components/shu-refusal.js";
import { GRAPH_ABOUT, SCENE_PARAM } from "../../domains/route.js";
import { graphRoute, graphShownBy, type TGraphShown } from "../../derivations/graph-shown.js";
import type { ShuGraphScene } from "./scene.js";
import { dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { entryOf, SCOPE } from "../../domains/current-subject.js";
import { storedFields } from "../../controllers/setting-controller.js";
import type { TSceneState } from "../derivations/scenes.js";
import { pagePreferences, timeCursor } from "../../root.js";
import { persistingUnder, provideGraphScope } from "../controllers/graph-scope.js";
import { VIEW, type ViewType } from "../domains/views.js";
import { CLUSTERED_READ } from "../domains/snapshot.js";
import { CREATES_A_RECORD } from "../../domains/entity.js";
import { sceneUnoffered } from "../controllers/scenes-controller.js";
import type { ShuGraphFilter } from "./shu-graph-filter.js";
import "./shu-polymorphic-graph-view.js";
import { HISTORY, navigate, route } from "../../controllers/route-controller.js";

// jsdom draws no WebGL, so the scene is an element that takes what the view hands it and draws nothing.
vi.mock("./scene.js", async () => {
	const { sceneModes } = await vi.importActual<typeof import("./scene-mode.js")>("./scene-mode.js");
	const modes = sceneModes({ intervals: () => undefined, drawnSummary: () => ({ records: [], effort: { ms: 0, records: [] } }) }, { nodes: () => [], edges: () => [] });
	const takes = Object.fromEntries(
		[
			"activeNodeId",
			"arrangeModel",
			"fitGraph",
			"flushRepaint",
			"readUnderWay",
			"setCellCounts",
			"setModel",
			"setPreview",
			"setRescheduleOffers",
			"setSearch",
			"setSelectedSubject",
			"setTimeCursorValue",
			"setUserPins",
		].map((name) => [name, () => undefined]),
	);
	class Scene extends HTMLElement {
		countsStore = false;
		setConfig({ viewType }: { viewType: ViewType }): void {
			this.countsStore = modes[viewType].countsStore;
		}
	}
	Object.assign(Scene.prototype, takes);
	customElements.define(SHU_TAG.GRAPH_SCENE, Scene);
	return {};
});

const stepOf = (stepName: string) => ({
	method: `GraphStepper-${stepName}`,
	stepperName: "GraphStepper",
	stepName,
	pattern: stepName,
	contract: { read: true as const },
	readsRecordsAt: Access.unrestricted,
});
const QUERY = stepOf("graphQuery").method;
const SAVE = stepOf(CREATES_A_RECORD).method;
const NIGHT = "night-shift";
const DAY = "day-shift";
const REFUSED = "the store has no room for the read";

const COUNT = stepOf("density").method;
/** A type whose records state a place, which the globe counts by cell. */
const PLACE = "Place";

describe("the graph view's saved scenes", () => {
	let handle: TShuTestHandle;
	let refused: string | undefined;
	let saved: string[];
	let asked: string[];
	/** The parameters of each read of the graph. */
	let reads: Record<string, unknown>[];
	/** The query of each count of the store's records. */
	let counts: Record<string, unknown>[];
	/** The options of each saved scene, by its name, where a case states them. */
	let options: Record<string, TSceneState>;
	/** What the next read of the saved scenes waits for before it returns, where a case holds it. */
	let waits: Promise<void> | undefined;
	let view: LitElement;
	/** The quads the graph's read returns. */
	let quads: TQuad[];

	beforeEach(() => {
		quads = [];
		refused = undefined;
		saved = [];
		asked = [];
		reads = [];
		counts = [];
		options = {};
		waits = undefined;
		handle = setupShuTest({
			dispatch: (method, params) => {
				asked.push(method);
				if (method === stepOf(CLUSTERED_READ).method) reads.push(params);
				if (method === COUNT) counts.push(params.query as Record<string, unknown>);
				if (refused === method) throw new Error(REFUSED);
				if (method === QUERY) {
					const read = { vertices: saved.map((id) => ({ id, state: JSON.stringify(options[id] ?? {}) })), total: saved.length, saturated: false };
					const waited = waits;
					waits = undefined;
					return waited === undefined ? read : waited.then(() => read);
				}
				if (method === COUNT) return { buckets: [{ dpz: 50_000, "": 3 }] };
				if (method === SAVE) saved.push((params.data as { id: string }).id);
				return { quads, clusters: clustersOf(quads), taskStates: { tasks: [] } };
			},
		});
		const catalog = catalogOf({ types: [SCENE_LABEL, PLACE], queryable: { [PLACE]: [SPATIAL_CELL_FIELD] } });
		declareRegistry(stepsShown([CLUSTERED_READ, "graphQuery", "density", CREATES_A_RECORD].map(stepOf), {}, catalog));
		view = document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW) as LitElement;
	});
	afterEach(async () => {
		// A view stops following the index's type once it has left the page, before the address changes.
		document.body.replaceChildren();
		await nextTask();
		timeCursor.set(null);
		arriveAt("");
		handle.teardown();
	});

	const drawn = <T extends Element>(target: string): T | null => view.querySelector<T>(targetSelector(target));
	const offered = (): string[] => [...(drawn<HTMLSelectElement>(SHU_TARGETS["polymorphic-scene-picker"])?.options ?? [])].map(({ value }) => value).filter(Boolean);
	/** Chooses a layout in the graph's settings, as a reader does. */
	const show = async (viewType: ViewType): Promise<void> => {
		if (drawn(SHU_TARGETS["polymorphic-view-type"]) === null) drawn<HTMLElement>(SHU_TARGETS["polymorphic-settings"]("layout"))?.click();
		const layout = await vi.waitFor(() => {
			const control = drawn<HTMLSelectElement>(SHU_TARGETS["polymorphic-view-type"]);
			if (control === null) throw new Error("the view draws no layout control");
			return control;
		});
		layout.value = viewType;
		layout.dispatchEvent(new Event("change", { bubbles: true }));
	};
	const pressScenes = (): void => drawn<HTMLElement>(SHU_TARGETS["polymorphic-settings"]("scenes"))?.click();
	const openScenes = async (): Promise<void> => {
		await mounted(view);
		pressScenes();
		await vi.waitFor(() => expect(drawn(SHU_TARGETS["polymorphic-scene-picker"])).not.toBeNull());
	};
	const saveAs = (name: string): void => {
		const field = drawn<HTMLInputElement>(SHU_TARGETS["polymorphic-scene-name"]);
		if (field !== null) field.value = name;
		drawn<HTMLElement>(SHU_TARGETS["polymorphic-scene-save"])?.click();
	};

	it("reads the saved scenes as a reader opens their controls, and not before", async () => {
		saved = [NIGHT];
		document.body.append(view);
		await vi.waitFor(() => expect(asked).toContain(stepOf(CLUSTERED_READ).method));
		expect(asked).not.toContain(QUERY);
		await openScenes();
		await vi.waitFor(() => expect(offered()).toContain(NIGHT));
	});

	it("draws the refusal of the saved scenes' read, and reads them again as a reader opens their controls again", async () => {
		refused = QUERY;
		await openScenes();
		await vi.waitFor(() => expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(REFUSED) }]));
		refused = undefined;
		saved = [NIGHT];
		pressScenes();
		await vi.waitFor(() => expect(drawn(SHU_TARGETS["polymorphic-scene-picker"])).toBeNull());
		pressScenes();
		await vi.waitFor(() => expect(offered()).toContain(NIGHT));
		expect(refusalsIn(view)).toEqual([]);
	});

	it("counts the store's places by cell while it shows the globe alone, and draws the refusal of a count, with the areas of the loaded records", async () => {
		quads = [{ subject: "toronto", predicate: "name", object: "Toronto", namedGraph: PLACE, timestamp: 1, accessLevel: Access.unrestricted }];
		await mounted(view);
		await vi.waitFor(() => expect(asked).toContain(stepOf(CLUSTERED_READ).method));
		const handed = vi.fn();
		const scene = view.querySelector<HTMLElement>(SHU_TAG.GRAPH_SCENE);
		if (scene === null) throw new Error("the view draws no scene");
		Object.assign(scene, { setCellCounts: handed });
		expect(asked).not.toContain(COUNT);
		refused = COUNT;
		await show(VIEW.globe);
		await vi.waitFor(() => expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(REFUSED) }]));
		expect(handed, "the globe counts the loaded records").toHaveBeenLastCalledWith(undefined);
		refused = undefined;
		await show(VIEW.map);
		await vi.waitFor(() => expect(refusalsIn(view)).toEqual([]));
		await show(VIEW.globe);
		await vi.waitFor(() => expect(handed).toHaveBeenLastCalledWith([{ cell: "dpz", count: 50_000 }]));
	});

	it("counts the places that the graph's own read selects: those of the reader's query of the type, and of the moment shown", async () => {
		quads = [{ subject: "toronto", predicate: "name", object: "Toronto", namedGraph: PLACE, timestamp: 1, accessLevel: Access.unrestricted }];
		const moment = Date.parse("2025-06-18T10:00:00.000Z");
		const named = 'Place and name value "Toronto"';
		await mounted(view);
		await vi.waitFor(() => expect(asked).toContain(stepOf(CLUSTERED_READ).method));
		view.querySelector<ShuGraphFilter>(SHU_TAG.GRAPH_FILTER)?.setQueries({ [PLACE]: named });
		await show(VIEW.globe);
		await vi.waitFor(() => expect(counts.at(-1)).toMatchObject({ label: PLACE, expression: named }));
		expect(counts.at(-1)?.window, "every time, at the live edge").toBeUndefined();
		timeCursor.set(moment);
		await vi.waitFor(() => expect(counts.at(-1)).toMatchObject({ expression: named, window: { by: "written", basis: "generated", to: new Date(moment).toISOString() } }));
	});

	it("opens embedded in the layout its host states, without storing it, and in the one its reader chose there where there is one", async () => {
		const persist = "an-embedded-graph";
		const embedded = async (): Promise<unknown> => {
			const host = document.createElement("div");
			provideGraphScope(host, { ...persistingUnder(persist), layout: VIEW.lr });
			view = document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW) as LitElement;
			view.toggleAttribute("data-external", true);
			host.append(view);
			document.body.append(host);
			await view.updateComplete;
			return stateOf().viewType;
		};
		const stateOf = (): { viewType: string } => (view as unknown as { state: { viewType: string } }).state;
		expect(await embedded()).toBe(VIEW.lr);
		pagePreferences().flush();
		expect(storedFields(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, persist)?.viewType, "a layout its reader didn't choose isn't stored").toBeUndefined();
		(view as unknown as { setState(state: { viewType: string }): void }).setState({ viewType: VIEW.td });
		pagePreferences().flush();
		document.body.replaceChildren();
		expect(await embedded()).toBe(VIEW.td);
	});

	it("offers a scene it saved, and states that it shows it", async () => {
		await openScenes();
		saveAs(NIGHT);
		await vi.waitFor(() => expect(offered()).toContain(NIGHT));
		expect(view.getAttribute(SHU_ATTR.SCENE)).toBe(NIGHT);
	});

	it("shows the scene a reader picked last, where the read for an earlier pick ends after it", async () => {
		saved = [NIGHT, DAY];
		await openScenes();
		await vi.waitFor(() => expect(offered()).toContain(DAY));
		const pick = (name: string): void => {
			const picker = drawn<HTMLSelectElement>(SHU_TARGETS["polymorphic-scene-picker"]);
			if (picker === null) throw new Error("the view offers no scene to pick");
			picker.value = name;
			picker.dispatchEvent(new Event("change"));
		};
		const earlier = Promise.withResolvers<void>();
		waits = earlier.promise;
		pick(NIGHT);
		await vi.waitFor(() => expect(waits, "the read for the earlier pick is under way").toBeUndefined());
		pick(DAY);
		await vi.waitFor(() => expect(view.getAttribute(SHU_ATTR.SCENE)).toBe(DAY));
		earlier.resolve();
		await nextTask();
		expect([view.getAttribute(SHU_ATTR.SCENE), route()[SCENE_PARAM]]).toEqual([DAY, DAY]);
	});

	it("draws the refusal of a save under the scenes' target, and doesn't state that it shows the scene", async () => {
		refused = SAVE;
		await openScenes();
		saveAs(NIGHT);
		await vi.waitFor(() => expect(drawn<ShuRefusal>(SHU_TARGETS["polymorphic-scene-error"])?.refusal?.error).toContain(REFUSED));
		expect(view.hasAttribute(SHU_ATTR.SCENE)).toBe(false);
	});

	it("draws why it didn't return to the scene the address names while its settings are closed: no scene has the name, or the read was refused", async () => {
		arriveAt(`#?${SCENE_PARAM}=${BUILT_IN_SCENE.tasksGantt}`);
		document.body.append(view);
		const said = (): string | undefined => drawn<ShuRefusal>(SHU_TARGETS["polymorphic-scene-error"])?.refusal?.error;
		await vi.waitFor(() => expect(said()).toBe(sceneUnoffered(BUILT_IN_SCENE.tasksGantt).error));
		refused = QUERY;
		arriveAt(`#?${SCENE_PARAM}=${NIGHT}`);
		await vi.waitFor(() => expect(said()).toContain(REFUSED));
	});

	it("draws why it doesn't show a saved scene whose option its view doesn't take, or whose filter's option the filter doesn't, and keeps every option it shows", async () => {
		saved = [NIGHT, DAY];
		options = {
			[NIGHT]: { [SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType: "unlisted" } },
			[DAY]: { [SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType: VIEW.td }, [SHU_TAG.GRAPH_FILTER]: { overrides: "unlisted" } },
		};
		await mounted(view);
		const shownOptions = () => (view as unknown as Pick<ShuGraphFilter, "captureSceneState">).captureSceneState();
		const before = shownOptions();
		for (const [scene, option] of [
			[NIGHT, "viewType"],
			[DAY, "overrides"],
		] as const) {
			arriveAt(`#?${SCENE_PARAM}=${scene}`);
			await vi.waitFor(() => expect(drawn<ShuRefusal>(SHU_TARGETS["polymorphic-scene-error"])?.refusal?.error).toContain(option));
			expect(view.hasAttribute(SHU_ATTR.SCENE)).toBe(false);
			expect(shownOptions()).toEqual(before);
		}
	});

	describe("about a record", () => {
		const DELEGATION = { label: CAPABILITY_LABEL, id: "d1" };
		const about = (stated: Partial<TGraphShown> = {}) => navigate(graphRoute({ scene: BUILT_IN_SCENE.authority, focus: DELEGATION, ...stated }), { history: HISTORY.push });
		const goOnTo = (id: string) =>
			dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([{ kind: DENOTES.individual, persistedAs: CAPABILITY_LABEL, id }], AccessQuery.confidential) });
		let model: MockInstance<ShuGraphScene["setModel"]>;
		let marks: MockInstance<ShuGraphScene["setSelectedSubject"]>;

		beforeEach(async () => {
			declareDelegations();
			await mounted(view);
			const scene = view.querySelector(SHU_TAG.GRAPH_SCENE) as ShuGraphScene;
			[model, marks] = [vi.spyOn(scene, "setModel"), vi.spyOn(scene, "setSelectedSubject")];
		});
		const modelAbout = () => model.mock.lastCall?.[0].about;

		it("hands its scene the record a link marks over a scene, and stays about it as the reader goes on along its way", async () => {
			about();
			await vi.waitFor(() => expect(modelAbout()).toEqual({ id: DELEGATION.id }));
			goOnTo("parent");
			expect(marks.mock.lastCall, "the graph marks the record the reader is on").toEqual(["parent"]);
			expect([modelAbout(), graphShownBy(route()).focus]).toEqual([{ id: DELEGATION.id }, DELEGATION]);
		});

		it("is about who may read the record where the link states that, and about none once the address states another scene", async () => {
			about({ about: GRAPH_ABOUT.readers });
			await vi.waitFor(() => expect(modelAbout()).toEqual({ id: DELEGATION.id, readers: [] }));
			navigate(graphRoute({ scene: BUILT_IN_SCENE.authority }), { history: HISTORY.push });
			await vi.waitFor(() => expect(modelAbout()).toBeUndefined());
		});
	});

	describe("of the index's type", () => {
		const [TASK_TYPE, PLAIN, SCENED] = ["Action", "Email", "Message"];
		const site: TCatalogSpec = {
			types: [SCENE_LABEL, TASK_TYPE, PLAIN, SCENED],
			rels: { [TASK_TYPE]: { requires: "requires", actionStatus: "actionStatus" } },
			edgeRanges: { [TASK_TYPE]: { requires: [TASK_TYPE] } },
			ui: { [TASK_TYPE]: { scene: BUILT_IN_SCENE.tasksGantt }, [SCENED]: { scene: NIGHT } },
		};
		const filterOf = (shown: Element): ShuGraphFilter => {
			const filter = shown.querySelector<ShuGraphFilter>(SHU_TAG.GRAPH_FILTER);
			if (filter === null) throw new Error("the view has no filter");
			return filter;
		};
		const shows = (shown: Element = view) => ({
			scene: shown.getAttribute(SHU_ATTR.SCENE),
			viewType: (shown as unknown as Pick<ShuGraphFilter, "captureSceneState">).captureSceneState().viewType,
			overrides: filterOf(shown).captureSceneState().overrides,
			queries: filterOf(shown).captureSceneState().queries,
		});
		/** The choice of each type the site declares that draws `types` alone. */
		const only = (types: string[]): Record<string, boolean> => Object.fromEntries(site.types.map((type) => [type, types.includes(type)]));
		/** The index's type, as a reader chooses it. */
		const choose = (label: string): void => navigate({ label }, { history: HISTORY.replace });
		const CHOSEN = { [PLAIN]: true };

		beforeEach(() => {
			saved = [NIGHT];
			options = { [NIGHT]: { [SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType: VIEW.td }, [SHU_TAG.GRAPH_FILTER]: { overrides: { [PLAIN]: false } } } };
			declareRegistry(stepsShown([CLUSTERED_READ, "graphQuery", CREATES_A_RECORD].map(stepOf), {}, catalogOf(site)));
		});

		/** Opens the graph on the tasks, in the scene their type declares, after the reader chose to show another type. */
		const openOnTasks = async (): Promise<void> => {
			await mounted(view);
			filterOf(view).setTypeVisibility([PLAIN], true);
			choose(TASK_TYPE);
			await vi.waitFor(() => expect(shows()).toMatchObject({ scene: BUILT_IN_SCENE.tasksGantt, viewType: VIEW.gantt, overrides: { [PLAIN]: false } }));
		};

		it("opens in the scene the type declares, and in the reader's own choices for a type that declares none", async () => {
			await openOnTasks();
			expect(route()[SCENE_PARAM], "the address names a scene its reader chose alone").toBeNull();
			choose(PLAIN);
			await vi.waitFor(() => expect(shows()).toEqual({ scene: null, viewType: VIEW.force, overrides: CHOSEN, queries: {} }));
			choose(TASK_TYPE);
			await vi.waitFor(() => expect(shows().scene).toBe(BUILT_IN_SCENE.tasksGantt));
			choose(SCENED);
			await vi.waitFor(() => expect(shows()).toEqual({ scene: NIGHT, viewType: VIEW.td, overrides: { [PLAIN]: false }, queries: {} }));
		});

		it("keeps the reader's own choices stored, so a page read again opens the next type in them", async () => {
			await openOnTasks();
			view.remove();
			choose(PLAIN);
			const next = document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW) as LitElement;
			await mounted(next);
			expect(shows(next)).toEqual({ scene: null, viewType: VIEW.force, overrides: CHOSEN, queries: {} });
		});

		it("returns to the reader's own choices where the reader changed an option of the type's scene", async () => {
			await openOnTasks();
			filterOf(view).setTypeVisibility([SCENED], true);
			choose(PLAIN);
			await vi.waitFor(() => expect(shows()).toEqual({ scene: null, viewType: VIEW.force, overrides: CHOSEN, queries: {} }));
		});

		it("stays in a scene the reader chose as the type changes, and stores it as the reader's choice", async () => {
			await openOnTasks();
			navigate({ [SCENE_PARAM]: BUILT_IN_SCENE.tasksGantt }, { history: HISTORY.push });
			await vi.waitFor(() => expect(storedFields(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "")).toMatchObject({ viewType: VIEW.gantt }));
			choose(SCENED);
			await nextTask();
			expect(shows()).toMatchObject({ scene: BUILT_IN_SCENE.tasksGantt, viewType: VIEW.gantt });
			expect(route()[SCENE_PARAM]).toBe(BUILT_IN_SCENE.tasksGantt);
		});

		it("shows the layout, types and queries the address states without storing them, and the reader's own choices where it states nothing", async () => {
			await mounted(view);
			filterOf(view).setTypeVisibility([PLAIN], true);
			const hint = { layout: VIEW.lr, types: [SCENED], queries: { [SCENED]: "title value 'door'" } };
			navigate(graphRoute(hint), { history: HISTORY.push });
			await vi.waitFor(() => expect(shows()).toEqual({ scene: null, viewType: VIEW.lr, overrides: only([SCENED]), queries: hint.queries }));
			expect(storedFields(SHU_TAG.GRAPH_FILTER, ""), "the reader's own choices stay stored").toMatchObject({ overrides: CHOSEN });
			navigate(graphRoute({}), { history: HISTORY.push });
			await vi.waitFor(() => expect(shows()).toEqual({ scene: null, viewType: VIEW.force, overrides: CHOSEN, queries: {} }));
		});

		it("shows a query and a layout over the scene the address names, which keeps the scene's types", async () => {
			await mounted(view);
			navigate(graphRoute({ scene: NIGHT, layout: VIEW.lr, queries: { [SCENED]: "title value 'door'" } }), { history: HISTORY.push });
			await vi.waitFor(() =>
				expect(shows()).toEqual({ scene: NIGHT, viewType: VIEW.lr, overrides: { [PLAIN]: false, [SCENED]: true }, queries: { [SCENED]: "title value 'door'" } }),
			);
		});

		it("writes a type, a query and a layout the reader changes to the address that states them, and leaves the hint as the reader picks a scene", async () => {
			await openScenes();
			navigate(graphRoute({ layout: VIEW.lr, types: [SCENED] }), { history: HISTORY.push });
			await vi.waitFor(() => expect(shows().viewType).toBe(VIEW.lr));
			filterOf(view).setTypeVisibility([PLAIN], true);
			filterOf(view).setQueries({ [PLAIN]: "folder value 'in'" });
			expect(graphShownBy(route())).toEqual({ layout: VIEW.lr, types: [PLAIN, SCENED], queries: { [PLAIN]: "folder value 'in'" } });
			await vi.waitFor(() => expect(offered()).toContain(NIGHT));
			const picker = drawn<HTMLSelectElement>(SHU_TARGETS["polymorphic-scene-picker"]);
			if (picker === null) throw new Error("the view offers no scene to pick");
			picker.value = NIGHT;
			picker.dispatchEvent(new Event("change"));
			await vi.waitFor(() => expect([graphShownBy(route()), shows().viewType]).toEqual([{ scene: NIGHT }, VIEW.td]));
		});

		it("marks the record the address states, shows its type, and lets it go as the reader goes on to another", async () => {
			await mounted(view);
			const marks = vi.spyOn(view.querySelector(SHU_TAG.GRAPH_SCENE) as ShuGraphScene, "setSelectedSubject");
			navigate(graphRoute({ focus: { label: SCENED, id: "m1" } }), { history: HISTORY.push });
			await vi.waitFor(() => expect(marks).toHaveBeenLastCalledWith("m1"));
			expect(shows().overrides).toEqual({ [SCENED]: true });
			dispatchSubjectEvent({ type: "activate", scope: SCOPE.page, entry: entryOf([{ kind: DENOTES.individual, persistedAs: SCENED, id: "m2" }], AccessQuery.confidential) });
			expect([graphShownBy(route()), marks.mock.lastCall]).toEqual([{}, ["m2"]]);
			expect(shows().overrides, "and stays as it is otherwise").toEqual({ [SCENED]: true });
		});

		it("keeps the type's scene as the view leaves the page and returns to it", async () => {
			await openOnTasks();
			view.remove();
			asked = [];
			document.body.append(view);
			await vi.waitFor(() => expect(asked).toContain(stepOf(CLUSTERED_READ).method));
			expect(shows()).toMatchObject({ scene: BUILT_IN_SCENE.tasksGantt, viewType: VIEW.gantt, overrides: { [PLAIN]: false } });
			expect(reads.at(-1), "the graph reads what its filter states").toMatchObject({ selection: { queries: shows().queries } });
		});

		it("doesn't open a type's scene whose read ends after the reader chose another type", async () => {
			await mounted(view);
			const read = Promise.withResolvers<void>();
			waits = read.promise;
			choose(SCENED);
			await vi.waitFor(() => expect(waits, "the read of the type's scene is under way").toBeUndefined());
			choose(PLAIN);
			await view.updateComplete;
			read.resolve();
			await nextTask();
			expect(shows()).toMatchObject({ scene: null, viewType: VIEW.force });
		});
	});
});
