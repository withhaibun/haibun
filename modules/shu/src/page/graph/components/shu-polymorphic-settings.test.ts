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
import { choicesOf, LAYOUT_OPTIONS, LAYOUT_OPTION_KEYS, type TLayoutOptionKey } from "../domains/layout-options.js";
import { VIEW_TYPES } from "../domains/views.js";
import { SETTINGS_GROUP_NAMES, viewActions } from "./view-head.js";
import { DEFAULT_CONFIG, type GraphSceneConfig } from "../domains/scene-model.js";
import type { TViewForces } from "../domains/scene-mode.js";
import { declareSpec } from "../../../test/catalog-fixture.js";
import "./shu-polymorphic-settings.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const OPTIONS: GraphSceneConfig = { ...DEFAULT_CONFIG, grouped: true };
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
	SHU_TARGETS["polymorphic-monochrome"],
];
const SCENES = [SHU_TARGETS["polymorphic-scene-picker"], SHU_TARGETS["polymorphic-scene-name"], SHU_TARGETS["polymorphic-scene-save"]];

type TSettings = HTMLElement & {
	group: "layout" | "scenes";
	options: GraphSceneConfig;
	choices: readonly string[];
	forces: TViewForces;
	offersGrouping: boolean;
	offered: readonly TLayoutOptionKey[];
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

	it("holds the view's controls under the layout group, and a control for each option of the table that the view offers, without the scenes' controls", async () => {
		const el = await settings("layout");
		expect(shown(el, LAYOUT)).toEqual(LAYOUT);
		expect(shown(el, SCENES)).toEqual([]);
		const controls = LAYOUT_OPTION_KEYS.map((key) => LAYOUT_OPTIONS[key].concern);
		expect(shown(el, controls), "no option is offered before the view states which").toEqual([]);
		for (const key of LAYOUT_OPTION_KEYS) {
			const changes: Array<Partial<GraphSceneConfig>> = [];
			(el as unknown as { onChange: (c: Partial<GraphSceneConfig>) => void }).onChange = (c) => changes.push(c);
			el.offered = [key];
			await el.updateComplete;
			expect(shown(el, controls)).toEqual([LAYOUT_OPTIONS[key].concern]);
			const select = el.querySelector(targetSelector(LAYOUT_OPTIONS[key].concern)) as HTMLSelectElement;
			const choices = choicesOf(key);
			expect([...select.options].map((option) => option.value)).toEqual(choices);
			select.value = choices.at(-1) as string;
			select.dispatchEvent(new Event("change"));
			expect(changes).toEqual([{ [key]: choices.at(-1) }]);
		}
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
