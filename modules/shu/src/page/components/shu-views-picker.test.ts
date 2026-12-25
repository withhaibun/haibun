// @vitest-environment jsdom
/**
 * The list of views a deployment declares, read from its Domain records. It draws a row per view, titled by the title the view
 * declares and linked to the view's pane; whoever declares the views determines what they are.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { newPage } from "../../test/setup.js";
import { SHU_TAG } from "../../domains/elements.js";
import { ShuViewsPicker } from "./shu-views-picker.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";

const views = [
	{ title: "Monitor", description: "actuality as it happens", component: SHU_TAG.MONITOR_COLUMN },
	{ title: "Client cache", description: "what this page holds", component: SHU_TAG.CLIENT_CACHE_COLUMN },
];

const pickerOf = async (offered = views): Promise<ShuViewsPicker> => {
	const picker = document.body.appendChild(new ShuViewsPicker());
	picker.views = offered;
	await picker.updateComplete;
	return picker;
};
const rowsOf = (picker: ShuViewsPicker): HTMLElement[] => [...(picker.shadowRoot?.querySelectorAll(concernSelector(pageConcern("views-picker-row"))) ?? [])] as HTMLElement[];

describe("the views a deployment offers", () => {
	beforeEach(() => {
		newPage();
	});

	it("draws a row per view, named by the view that row opens", async () => {
		const picker = await pickerOf();
		expect(rowsOf(picker).map((row) => row.dataset.concernKey)).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.CLIENT_CACHE_COLUMN]);
	});

	it("titles each row by the view's declared title, as a link to the view's pane, with its description beside it", async () => {
		const picker = await pickerOf();
		const links = rowsOf(picker).map((row) => row.querySelector("a"));
		expect(links.map((link) => link?.textContent)).toEqual(["Monitor", "Client cache"]);
		expect(links.map((link) => link?.getAttribute("href"))).toEqual(views.map(({ component, title }) => paneHref({ paneType: "component", tag: component, label: title })));
		expect(rowsOf(picker).map((row) => row.querySelector(".view-desc")?.textContent)).toEqual(views.map(({ description }) => description));
	});

	it("copies the views it lists, each with the address of its pane, and nothing before it lists one", async () => {
		const copied = async (picker: ShuViewsPicker) => (await picker.copied())?.text;
		expect(JSON.parse((await copied(await pickerOf())) ?? "")).toMatchObject({
			totalItems: 2,
			items: views.map(({ title, description, component }) => ({ name: title, description, url: paneHref({ paneType: "component", tag: component, label: title }) })),
		});
		expect(await copied(await pickerOf([]))).toBeUndefined();
	});
});
