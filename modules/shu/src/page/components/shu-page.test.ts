// @vitest-environment jsdom
/**
 * The page a reader opens, by how it opened: its columns on actuality, its key where the reader may not read, and its refusal where it
 * didn't start. The page's main area is busy until actuality's events reach it or the site refuses its stream.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RELOAD } from "@haibun/core/lib/rpc-wire.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { INDEX_LABEL, INDEX_PANE_KEY, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { newPage, refusalsIn, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { STREAM_EVENT } from "../machines/event-stream.js";
import type { TPageOpening } from "../pipelines/open-page.js";
import { streamRefusal, streamStatus } from "../root.js";
import "./shu-actions-bar.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import { OPENING_UNSET_REFUSAL, ShuPage } from "./shu-page.js";

const CONTROLLER = "did:key:z6MkReader";
const BUILD = "haibun 4.0.0";

describe("the page a reader opens", () => {
	let handle: TShuTestHandle;
	let main: HTMLElement;
	beforeEach(() => {
		newPage();
		handle = setupShuTest({ dispatch: () => ({}) });
		declareSpec({ types: ["Note"] });
		main = document.body.appendChild(document.createElement("main"));
		main.setAttribute("data-concern", SHU_CONCERNS.main);
	});
	afterEach(() => {
		document.body.replaceChildren();
		handle.teardown();
	});

	/** The page as it opened, in the page's main area. */
	const opened = async (opening: TPageOpening | undefined): Promise<ShuPage> => {
		const page = main.appendChild(Object.assign(new ShuPage(), { opening }));
		await page.updateComplete;
		return page;
	};
	const at = (page: ShuPage, target: string) => page.querySelector(targetSelector(target));

	it("holds the index pane and the page strip, and shows that it started", async () => {
		const page = await opened({ status: "opened", shown: [] });
		expect(at(page, SHU_TARGETS["page-started"])).not.toBeNull();
		expect([...page.querySelectorAll<HTMLElement>(SHU_TAG.COLUMN_PANE)].map((pane) => pane.dataset.columnKey)).toContain(INDEX_PANE_KEY);
		expect(page.querySelector(SHU_TAG.PAGE_STRIP)).not.toBeNull();
		expect(refusalsIn(page)).toEqual([]);
	});

	it("names every pane it opens with, the index among them, in the pane's title and to assistive technology", async () => {
		const page = await opened({ status: "opened", shown: [] });
		const panes = [...page.querySelectorAll<ShuColumnPane>(SHU_TAG.COLUMN_PANE)];
		await Promise.all(panes.map((pane) => pane.updateComplete));
		const titles = panes.map((pane) => pane.titleControl?.textContent.trim());
		expect(titles).toContain(INDEX_LABEL);
		expect(
			titles.filter((title) => !title),
			"panes without a title",
		).toEqual([]);
		expect(
			panes.map((pane) => pane.getAttribute(SHU_ATTR.ARIA_LABEL)),
			"each region's name",
		).toEqual(titles);
	});

	it("shows the key to give where the reader may not read, without its columns", async () => {
		const page = await opened({ status: "keyed", controller: CONTROLLER });
		expect(page.querySelector(SHU_TAG.PAGE_KEY)?.getAttribute("controller")).toBe(CONTROLLER);
		expect(at(page, SHU_TARGETS["page-started"])).not.toBeNull();
		expect(page.querySelector(SHU_TAG.COLUMN_STRIP)).toBeNull();
	});

	it("shows why it didn't start and the build of its code, and doesn't state that it started", async () => {
		const refusal = { error: "This page didn't start.", remedy: RELOAD.client };
		const page = await opened({ status: "failed", refusal, build: BUILD });
		expect(refusalsIn(page)).toEqual([refusal]);
		expect(at(page, SHU_TARGETS["page-build"])?.textContent).toBe(BUILD);
		expect(at(page, SHU_TARGETS["page-started"])).toBeNull();
	});

	it("is busy while its stream reconnects, until the site refuses it, and hands one refusal to each redraw", async () => {
		streamStatus().dispatch({ type: STREAM_EVENT.BROKE });
		const page = await opened({ status: "opened", shown: [] });
		expect(main.getAttribute("aria-busy")).toBe("true");
		const refusal = { error: "the stream was refused", remedy: RELOAD.client };
		streamRefusal().set(refusal);
		streamStatus().dispatch({ type: STREAM_EVENT.REFUSED });
		await page.updateComplete;
		expect(main.getAttribute("aria-busy")).toBe("false");
		page.requestUpdate();
		await page.updateComplete;
		expect(refusalsIn(page)[0], "a redraw hands the refusal the stream was refused with, and builds no other").toBe(refusal);
	});

	it("can't be mounted before the page's start states how the page opened", () => {
		expect(() => new ShuPage().render()).toThrow(OPENING_UNSET_REFUSAL);
	});
});
