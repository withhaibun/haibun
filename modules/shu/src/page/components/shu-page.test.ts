// @vitest-environment jsdom
/**
 * The page a reader opens, by how it opened: its columns on actuality, its key where the reader may not read, and its refusal where it
 * didn't start. The page's main area is busy until actuality's events reach it or the site refuses its stream.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILE_PARAM } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { drag } from "../../test/drag.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { PageRefused } from "../domains/refusal.js";
import { pageRefusal } from "../derivations/refusal.js";
import { getAvailableSteps } from "../controllers/registry-controller.js";
import { CHAT_STEP, chatDispatch } from "../ask/components/chat-pane.test-fake.js";
import { RELOAD } from "@haibun/core/lib/rpc-wire.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { INDEX_LABEL, INDEX_PANE_KEY, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { catalogOf, declareSpec } from "../../test/catalog-fixture.js";
import { arriveAt, newPage, refusalsIn, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { HISTORY, navigate } from "../controllers/route-controller.js";
import { STREAM_EVENT } from "../machines/event-stream.js";
import type { TPageOpening } from "../pipelines/open-page.js";
import { PAGE_OPENING } from "../domains/page-opening.js";
import { streamRefusal, streamStatus } from "../root.js";
import "./shu-actions-bar.js";
import "./shu-entity-column.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import { fileNotKeptSaid, OPENING_UNSET_REFUSAL, ShuPage } from "./shu-page.js";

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
		const page = await opened({ status: PAGE_OPENING.opened, shown: [] });
		expect(at(page, SHU_TARGETS["page-started"])).not.toBeNull();
		expect([...page.querySelectorAll<HTMLElement>(SHU_TAG.COLUMN_PANE)].map((pane) => pane.dataset.columnKey)).toContain(INDEX_PANE_KEY);
		expect(page.querySelector(SHU_TAG.PAGE_STRIP)).not.toBeNull();
		expect(refusalsIn(page)).toEqual([]);
	});

	it("names every pane it opens with, the index among them, in the pane's title and to assistive technology", async () => {
		const page = await opened({ status: PAGE_OPENING.opened, shown: [] });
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

	describe("the index pane a reader minimized", () => {
		const minimizedIndex = async (): Promise<ShuColumnPane> => {
			const page = await opened({ status: PAGE_OPENING.opened, shown: [] });
			const index = page.querySelector<ShuColumnPane>(`${SHU_TAG.COLUMN_PANE}[data-column-key="${INDEX_PANE_KEY}"]`);
			if (index === null) throw new Error("the page has no index pane");
			index.setMinimized(true);
			return index;
		};

		it("opens where the page arrives at another type or search, and stays minimized where the address names neither", async () => {
			const index = await minimizedIndex();
			arriveAt("#?access=unrestricted");
			expect(index.isCollapsed, "an address without a type or a search").toBe(true);
			arriveAt("#?label=Note");
			expect(index.isCollapsed, "an address that names a type").toBe(false);
		});

		it("opens for a search, and stays minimized while the type and the search stay the same", async () => {
			const index = await minimizedIndex();
			navigate({ q: "crumb" }, { history: HISTORY.replace });
			expect(index.isCollapsed, "the reader's search").toBe(false);
			index.setMinimized(true);
			navigate({ offset: 50 }, { history: HISTORY.push });
			expect(index.isCollapsed, "a later page of the same search").toBe(true);
		});

		it("opens where the last column beside it closes, so the page isn't left blank", async () => {
			const index = await minimizedIndex();
			arriveAt("#?col=t:Note");
			expect(index.isCollapsed).toBe(true);
			arriveAt("#?");
			expect(index.isCollapsed).toBe(false);
		});
	});

	it("shows the key to give where the reader may not read, without its columns", async () => {
		const page = await opened({ status: PAGE_OPENING.keyed, controller: CONTROLLER });
		expect(page.querySelector(SHU_TAG.PAGE_KEY)?.getAttribute("controller")).toBe(CONTROLLER);
		expect(at(page, SHU_TARGETS["page-started"])).not.toBeNull();
		expect(page.querySelector(SHU_TAG.COLUMN_STRIP)).toBeNull();
	});

	it("shows why it didn't start and the build of its code, and doesn't state that it started", async () => {
		const refusal = { error: "This page didn't start.", remedy: RELOAD.client };
		const page = await opened({ status: PAGE_OPENING.failed, refusal, build: BUILD });
		expect(refusalsIn(page)).toEqual([refusal]);
		expect(at(page, SHU_TARGETS["page-build"])?.textContent).toBe(BUILD);
		expect(at(page, SHU_TARGETS["page-started"])).toBeNull();
	});

	it("is busy while its stream reconnects, until the site refuses it, and hands one refusal to each redraw", async () => {
		streamStatus().dispatch({ type: STREAM_EVENT.BROKE });
		const page = await opened({ status: PAGE_OPENING.opened, shown: [] });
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

/** The longest a dropped file takes to be read, kept and opened, on a machine that runs other tests. */
const OPENS_MS = 4000;

describe("files dropped on the page", () => {
	const kept: string[] = [];
	const refused = new Set<string>();
	const KEEP_REFUSED = pageRefusal(fieldRefusal("file", "is larger than actuality keeps"));
	const respond = (_step: string, params: Record<string, unknown>) => {
		const name = String(params[FILE_PARAM.name]);
		if (refused.has(name)) throw new PageRefused(KEEP_REFUSED);
		kept.push(name);
		return { persistedAs: "Note", id: name };
	};
	let handle: TShuTestHandle;
	beforeEach(() => {
		newPage();
		handle = setupShuTest({
			dispatch: chatDispatch(respond, {
				steps: [CHAT_STEP.keepFile],
				concerns: catalogOf({ types: ["Note"], ui: { Note: { component: SHU_TAG.ENTITY_COLUMN, js: "data:text/javascript," } } }),
			}),
		});
	});
	afterEach(() => {
		document.body.replaceChildren();
		handle.teardown();
		kept.length = 0;
		refused.clear();
	});

	it("keeps each through the step that keeps a file, opens its record, and states why a file isn't kept", async () => {
		await getAvailableSteps();
		const main = document.body.appendChild(document.createElement("main"));
		main.setAttribute("data-concern", SHU_CONCERNS.main);
		const page = main.appendChild(Object.assign(new ShuPage(), { opening: { status: PAGE_OPENING.opened, shown: [] } satisfies TPageOpening }));
		await page.updateComplete;
		const { requested, stop } = followPaneRequests();
		refused.add("large.bin");
		drag(
			page,
			"drop",
			["large.bin", "door.txt"].map((name) => new File([name], name)),
		);
		await vi.waitFor(() => expect(requested).toMatchObject([{ paneType: "entity", persistedAs: "Note", id: "door.txt" }]), { timeout: OPENS_MS });
		stop();
		expect(kept).toEqual(["door.txt"]);
		await vi.waitFor(() => expect(refusalsIn(page)).toContainEqual(KEEP_REFUSED));
		expect(page.textContent).toContain(fileNotKeptSaid("large.bin"));
	});
});
