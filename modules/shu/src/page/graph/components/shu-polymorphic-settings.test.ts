// @vitest-environment jsdom
/**
 * Where the graph view's options are: each settings group renders its own controls and not another group's, the view
 * control offers every view the graph draws, a view that settles an option doesn't offer its control, and the actions stay on
 * the head with a settings icon for each group.
 */
import { mounted, setupShuTest, type TShuTestHandle } from "../../../test/setup.js";
import { pageConcern, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { html, render } from "lit";
import { SHU_TAG } from "../../../domains/elements.js";
import { BORDER_CHOICES, ISO_BORDERS, NO_BORDERS } from "../domains/borders.js";
import { DRAG_SCOPE, EDGE_STYLE, LAYERED_PLACEMENT, LAYOUT_SPACING, RADIAL_COMPACTION, TREE_DIRECTION } from "../domains/layout-options.js";
import { EQUAL_EARTH, EQUIRECTANGULAR, MAP_PROJECTIONS } from "../domains/projections.js";
import { VIEW, VIEW_TYPES } from "../domains/views.js";
import { SETTINGS_GROUP_NAMES, viewActions } from "./view-head.js";
import type { GraphSceneConfig } from "../domains/scene-model.js";
import type { TViewForces } from "../domains/scene-mode.js";
import { declareSpec } from "../../../test/catalog-fixture.js";
import "./shu-polymorphic-settings.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const OPTIONS: GraphSceneConfig = {
	viewType: VIEW.force,
	flatten: false,
	grouped: true,
	groupBy: "type",
	zBasis: "valid",
	labelAsZ: false,
	nodeLabels: true,
	edgeLabels: true,
	monochrome: false,
	borders: ISO_BORDERS,
	projection: EQUIRECTANGULAR,
	edgeStyle: EDGE_STYLE.auto,
	spacing: LAYOUT_SPACING.normal,
	dragScope: DRAG_SCOPE.component,
	layeredPlacement: LAYERED_PLACEMENT.balanced,
	treeDirection: TREE_DIRECTION.DOWN,
	radialCompaction: RADIAL_COMPACTION.wedge,
	follow: false,
	prune: false,
	readAsDocument: false,
};
/** Settings icons, toggles and actions on the head, and the controls of each group, by page target. */
const LAYOUT = [
	SHU_TARGETS["polymorphic-view-type"],
	SHU_TARGETS["polymorphic-grouped"],
	SHU_TARGETS["polymorphic-group-by"],
	SHU_TARGETS["polymorphic-flatten"],
	SHU_TARGETS["polymorphic-z-time"],
	SHU_TARGETS["polymorphic-label-z"],
	SHU_TARGETS["polymorphic-node-labels"],
	SHU_TARGETS["polymorphic-edge-labels"],
	SHU_TARGETS["polymorphic-edge-style"],
	SHU_TARGETS["polymorphic-spacing"],
	SHU_TARGETS["polymorphic-drag-scope"],
	SHU_TARGETS["polymorphic-monochrome"],
];
const SCENES = [SHU_TARGETS["polymorphic-scene-picker"], SHU_TARGETS["polymorphic-scene-name"], SHU_TARGETS["polymorphic-scene-save"]];

type TSettings = HTMLElement & {
	group: "layout" | "scenes";
	options: GraphSceneConfig;
	choices: readonly string[];
	forces: TViewForces;
	offersGrouping: boolean;
	offersBorders: boolean;
	offersProjection: boolean;
	offersEdgeStyle: boolean;
	offersSpacing: boolean;
	offersDragScope: boolean;
	offersLayeredPlacement: boolean;
	offersTreeDirection: boolean;
	offersRadialCompaction: boolean;
	groupByAxes: string[];
	onChange: () => void;
	onApplyScene: () => void;
	onSaveScene: () => void;
	updateComplete: Promise<boolean>;
};

function settings(group: "layout" | "scenes", forces: TViewForces = {}, offersGrouping = forces.grouped === undefined): Promise<TSettings> {
	return mounted(document.createElement(SHU_TAG.POLYMORPHIC_SETTINGS) as TSettings, {
		group,
		options: OPTIONS,
		choices: VIEW_TYPES,
		forces,
		offersGrouping,
		onChange: () => undefined,
		onApplyScene: () => undefined,
		onSaveScene: () => undefined,
	});
}
const shown = (root: ParentNode, ids: readonly string[]): string[] => ids.filter((id) => root.querySelector(targetSelector(id)) !== null);

describe("the graph view's settings groups", () => {
	let page: TShuTestHandle;
	beforeEach(() => {
		page = setupShuTest();
	});
	afterEach(() => page.teardown());

	it("holds every layout option under the layout group, without the scenes' controls", async () => {
		const el = await settings("layout");
		expect(shown(el, LAYOUT)).toEqual(LAYOUT);
		expect(shown(el, SCENES)).toEqual([]);
	});

	it("holds the scenes' controls under the scenes group, without the layout's", async () => {
		declareSpec({ types: ["Note"] });
		const el = await settings("scenes");
		expect(shown(el, SCENES)).toEqual(SCENES);
		expect(shown(el, LAYOUT)).toEqual([]);
	});

	it("offers every view the graph draws in the view control", async () => {
		const el = await settings("layout");
		expect([...el.querySelectorAll<HTMLOptionElement>(`${targetSelector(SHU_TARGETS["polymorphic-view-type"])} option`)].map((o) => o.value)).toEqual([...VIEW_TYPES]);
	});

	it("offers the ISO borders or none only where the view draws them, and reports the choice", async () => {
		const el = await settings("layout");
		const control = SHU_TARGETS["polymorphic-borders"];
		expect(shown(el, [control])).toEqual([]);
		const changes: Array<Partial<GraphSceneConfig>> = [];
		(el as unknown as { onChange: (c: Partial<GraphSceneConfig>) => void }).onChange = (c) => changes.push(c);
		el.offersBorders = true;
		await el.updateComplete;
		const select = el.querySelector(targetSelector(control)) as HTMLSelectElement;
		expect([...select.options].map((option) => option.value)).toEqual([...BORDER_CHOICES]);
		select.value = NO_BORDERS;
		select.dispatchEvent(new Event("change"));
		expect(changes).toEqual([{ borders: NO_BORDERS }]);
	});

	it("offers a flat map's projections only where the view draws one, and reports the choice", async () => {
		const el = await settings("layout");
		const control = SHU_TARGETS["polymorphic-projection"];
		el.offersBorders = true;
		await el.updateComplete;
		expect(shown(el, [control]), "a globe draws borders and has no projection").toEqual([]);
		const changes: Array<Partial<GraphSceneConfig>> = [];
		(el as unknown as { onChange: (c: Partial<GraphSceneConfig>) => void }).onChange = (c) => changes.push(c);
		el.offersProjection = true;
		await el.updateComplete;
		const select = el.querySelector(targetSelector(control)) as HTMLSelectElement;
		expect([...select.options].map((option) => option.value)).toEqual([...MAP_PROJECTIONS]);
		select.value = EQUAL_EARTH;
		select.dispatchEvent(new Event("change"));
		expect(changes).toEqual([{ projection: EQUAL_EARTH }]);
	});

	it("doesn't offer the grouping a lane view settles, whose lifelines are its grouping", async () => {
		const el = await settings("layout", { grouped: false, flatten: false, labelAsZ: false });
		expect(shown(el, [SHU_TARGETS["polymorphic-grouped"], SHU_TARGETS["polymorphic-group-by"], SHU_TARGETS["polymorphic-flatten"], SHU_TARGETS["polymorphic-label-z"]])).toEqual(
			[],
		);
		expect(
			shown(el, [SHU_TARGETS["polymorphic-view-type"], SHU_TARGETS["polymorphic-z-time"], SHU_TARGETS["polymorphic-node-labels"], SHU_TARGETS["polymorphic-edge-labels"]]),
		).toEqual([SHU_TARGETS["polymorphic-view-type"], SHU_TARGETS["polymorphic-z-time"], SHU_TARGETS["polymorphic-node-labels"], SHU_TARGETS["polymorphic-edge-labels"]]);
	});

	it("offers the grouping of a calendar, whose lanes it sections, though the calendar settles how its nodes are placed", async () => {
		const el = await settings("layout", { grouped: false, flatten: false, labelAsZ: false }, true);
		const grouping = [SHU_TARGETS["polymorphic-grouped"], SHU_TARGETS["polymorphic-group-by"]];
		expect(shown(el, grouping)).toEqual(grouping);
		expect(shown(el, [SHU_TARGETS["polymorphic-flatten"]])).toEqual([]);
	});

	it("reports nodeLabels and edgeLabels changes through onChange when toggled", async () => {
		const changes: Array<Partial<GraphSceneConfig>> = [];
		const el = await settings("layout");
		(el as unknown as { onChange: (c: Partial<GraphSceneConfig>) => void }).onChange = (c) => changes.push(c);
		const nodeBox = el.querySelector(targetSelector(SHU_TARGETS["polymorphic-node-labels"])) as HTMLInputElement;
		const edgeBox = el.querySelector(targetSelector(SHU_TARGETS["polymorphic-edge-labels"])) as HTMLInputElement;
		nodeBox.checked = false;
		nodeBox.dispatchEvent(new Event("change"));
		edgeBox.checked = false;
		edgeBox.dispatchEvent(new Event("change"));
		expect(changes).toEqual([{ nodeLabels: false }, { edgeLabels: false }]);
	});

	it("shows per-type layout controls only for their views and hides global edge/spacing/drag options when unsupported", async () => {
		const el = await settings("layout");
		const changes: Array<Partial<GraphSceneConfig>> = [];
		(el as unknown as { onChange: (c: Partial<GraphSceneConfig>) => void }).onChange = (c) => changes.push(c);
		const placement = SHU_TARGETS["polymorphic-layered-placement"];
		const treeDir = SHU_TARGETS["polymorphic-tree-direction"];
		const radial = SHU_TARGETS["polymorphic-radial-compaction"];
		expect(shown(el, [placement, treeDir, radial])).toEqual([]);

		el.offersLayeredPlacement = true;
		await el.updateComplete;
		expect(shown(el, [placement, treeDir, radial])).toEqual([placement]);

		el.offersLayeredPlacement = false;
		el.offersTreeDirection = true;
		await el.updateComplete;
		expect(shown(el, [placement, treeDir, radial])).toEqual([treeDir]);

		el.offersTreeDirection = false;
		el.offersRadialCompaction = true;
		await el.updateComplete;
		expect(shown(el, [placement, treeDir, radial])).toEqual([radial]);

		el.offersEdgeStyle = false;
		el.offersSpacing = false;
		el.offersDragScope = false;
		await el.updateComplete;
		expect(shown(el, [SHU_TARGETS["polymorphic-edge-style"], SHU_TARGETS["polymorphic-spacing"], SHU_TARGETS["polymorphic-drag-scope"]])).toEqual([]);

		el.offersEdgeStyle = true;
		el.offersSpacing = true;
		el.offersDragScope = true;
		await el.updateComplete;
		const edgeSel = el.querySelector(targetSelector(SHU_TARGETS["polymorphic-edge-style"])) as HTMLSelectElement;
		edgeSel.value = EDGE_STYLE.elbow;
		edgeSel.dispatchEvent(new Event("change"));
		const dragSel = el.querySelector(targetSelector(SHU_TARGETS["polymorphic-drag-scope"])) as HTMLSelectElement;
		dragSel.value = DRAG_SCOPE.hops1;
		dragSel.dispatchEvent(new Event("change"));
		expect(changes).toEqual([{ edgeStyle: EDGE_STYLE.elbow }, { dragScope: DRAG_SCOPE.hops1 }]);
	});
});

describe("the graph view's head", () => {
	it("keeps fit beside a settings icon for each group, whichever group is open", () => {
		for (const openGroup of [null, "layout", "filters", "scenes"] as const) {
			const head = document.createElement("div");
			render(
				html`${viewActions({ fitConcern: pageConcern("polymorphic-fit"), onFit: () => undefined, settings: { openGroup, concernFor: (group) => pageConcern("polymorphic-settings", group), onGroup: () => undefined } })}`,
				head,
			);
			const controls = [SHU_TARGETS["polymorphic-fit"], ...SETTINGS_GROUP_NAMES.map((group) => SHU_TARGETS["polymorphic-settings"](group))];
			expect(shown(head, controls), `with ${openGroup} open`).toEqual(controls);
			const expanded = [...head.querySelectorAll<HTMLElement>('[aria-expanded="true"]')].map((b) => b.dataset.concernKey);
			expect(expanded, "one group open at a time").toEqual(openGroup === null ? [] : [openGroup]);
		}
	});
});
