// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { dispatchAffordanceFromResponse } from "./affordance-dispatch.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { stepNames, setupShuTest, type TShuTestHandle, arriveAt } from "../../test/setup.js";
import { activePane } from "../root.js";
import { IMPORTED_VIEWS } from "../../test/pane-requests.js";
import { aStrip, stubViews } from "../../test/pane-strip.js";
import { SHU_TAG } from "../../domains/elements.js";
import { openStrip, shownPanes, showsPane, unfollowedLinkRefusal } from "./pane-controller.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { SCENE_PARAM } from "../domains/route.js";
import { route } from "./route-controller.js";
import { DOMAIN_VIEW_LINK } from "../../domains/view-link.js";
import { declareSpec } from "../../test/catalog-fixture.js";

describe("dispatchAffordanceFromResponse", () => {
	let page: TShuTestHandle;
	afterEach(() => page.teardown());
	beforeEach(() => {
		page = setupShuTest();
		activePane.set(null);
		arriveAt("#?");
		stubViews(SHU_TAG.UNIFICATION, SHU_TAG.MONITOR_COLUMN);
		openStrip(aStrip(), IMPORTED_VIEWS, []);
	});

	const flush = async () => {
		for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => queueMicrotask(resolve));
	};

	it("opens a component pane when products carry _component markers", async () => {
		const response = {
			forward: [{ ...stepNames("X", "y"), inputDomains: [], outputDomains: [], readyToRun: true }],
			goals: [{ domain: "g", resolution: { verdict: "proved", goal: "g", factIds: ["f"], plans: [] } }],
			[HYPERMEDIA.TYPE]: SHU_TAG.UNIFICATION,
			[HYPERMEDIA.COMPONENT]: SHU_TAG.UNIFICATION,
			[HYPERMEDIA.SUMMARY]: "Unification",
			[HYPERMEDIA.VIEW]: "unification",
		};
		const action = dispatchAffordanceFromResponse(response, document.body);
		expect(action.kind).toBe("open-component");
		await flush();
		expect(showsPane(SHU_TAG.UNIFICATION)).toBe(true);
	});

	it("opens a monitor pane when products carry shu-monitor-column markers (a view's step run from the Unification view)", async () => {
		const response = {
			[HYPERMEDIA.TYPE]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.COMPONENT]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.SUMMARY]: "Monitor",
			[HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN,
		};
		const action = dispatchAffordanceFromResponse(response, document.body);
		expect(action.kind).toBe("open-component");
		await flush();
		expect(showsPane(SHU_TAG.MONITOR_COLUMN)).toBe(true);
		const pane = document.querySelector(SHU_TAG.COLUMN_PANE) as HTMLElement | null;
		expect(pane?.dataset.columnKey).toBe(SHU_TAG.MONITOR_COLUMN);
	});

	it("opens the pane of the record products are about, whose view presents them", async () => {
		const presented: Array<Record<string, unknown>> = [];
		if (!customElements.get(SHU_TAG.ENTITY_COLUMN))
			customElements.define(
				SHU_TAG.ENTITY_COLUMN,
				class extends HTMLElement {
					presentAbout(products: Record<string, unknown>) {
						presented.push(products);
					}
				},
			);
		declareSpec({ types: ["Email"] });
		const response = { annotations: [], kinds: [], total: 0, [HYPERMEDIA.TYPE]: "annotations", [HYPERMEDIA.ABOUT]: { persistedAs: "Email", id: "e1" } };
		const action = dispatchAffordanceFromResponse(response, document.body);
		expect(action.kind).toBe("present-about");
		await flush();
		expect(document.querySelector<HTMLElement>(SHU_TAG.COLUMN_PANE)?.dataset.columnKey).toBe("e:Email:e1");
		expect(presented).toEqual([response]);
	});

	it("follows the address a step returns for a view, which opens the view with what the address states beside it, and refuses an address that names no pane", async () => {
		const href = paneHref({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: "Monitor" }, { [SCENE_PARAM]: "proof" });
		const response = { href, [HYPERMEDIA.TYPE]: DOMAIN_VIEW_LINK, [HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN };
		expect(dispatchAffordanceFromResponse(response, document.body)).toEqual({ kind: "follow-link", view: SHU_TAG.MONITOR_COLUMN, href });
		await flush();
		expect(showsPane(SHU_TAG.MONITOR_COLUMN)).toBe(true);
		expect(route()[SCENE_PARAM]).toBe("proof");
		const unnamed = "#section-2";
		expect(() => dispatchAffordanceFromResponse({ ...response, href: unnamed }, document.body)).toThrow(unfollowedLinkRefusal(unnamed));
	});

	it("returns kind:none for an empty product (without markers) and doesn't open a pane", async () => {
		const action = dispatchAffordanceFromResponse({}, document.body);
		expect(action.kind).toBe("none");
		await flush();
		expect(shownPanes()).toHaveLength(0);
	});
});
