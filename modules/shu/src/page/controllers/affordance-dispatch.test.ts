// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { dispatchAffordanceFromResponse } from "./affordance-dispatch.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { HASH_WRITE, changeHash } from "./hash-controller.js";
import { installConduit } from "../root.js";
import { TestConduit, newPage } from "../../test/setup.js";
import { activePane } from "../root.js";
import { IMPORTED_VIEWS } from "../../test/pane-requests.js";
import { aStrip, stubViews } from "../../test/pane-strip.js";
import { SHU_TAG } from "../../domains/elements.js";
import { openStrip, shownPanes, showsPane } from "./pane-controller.js";
import { declareSpec } from "../../test/catalog-fixture.js";

describe("dispatchAffordanceFromResponse", () => {
	beforeEach(() => {
		newPage();
		activePane.set(null);
		installConduit(
			new TestConduit(() => {
				throw new Error("affordance-dispatch test: the conduit received a call, and this test doesn't define a fixture for one");
			}),
		);
		changeHash("#?", HASH_WRITE.replacement);
		stubViews(SHU_TAG.UNIFICATION, SHU_TAG.MONITOR_COLUMN);
		openStrip(aStrip(), IMPORTED_VIEWS, []);
	});

	const flush = async () => {
		for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => queueMicrotask(resolve));
	};

	it("opens a component pane when products carry _component markers", async () => {
		const response = {
			forward: [{ method: "X-y", stepperName: "X", stepName: "y", inputDomains: [], outputDomains: [], readyToRun: true }],
			goals: [{ domain: "g", resolution: { verdict: "proved", goal: "g", factIds: ["f"], plans: [] } }],
			[HYPERMEDIA.TYPE]: SHU_TAG.UNIFICATION,
			[HYPERMEDIA.COMPONENT]: SHU_TAG.UNIFICATION,
			[HYPERMEDIA.SUMMARY]: "Unification",
			[HYPERMEDIA.VIEW]: "unification",
		};
		const action = dispatchAffordanceFromResponse(response);
		expect(action.kind).toBe("open-component");
		await flush();
		expect(showsPane(SHU_TAG.UNIFICATION)).toBe(true);
	});

	it("opens a monitor pane when products carry shu-monitor-column markers (regression: show monitor from the Unification view)", async () => {
		const response = {
			[HYPERMEDIA.TYPE]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.COMPONENT]: SHU_TAG.MONITOR_COLUMN,
			[HYPERMEDIA.SUMMARY]: "Monitor",
			[HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN,
		};
		const action = dispatchAffordanceFromResponse(response);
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
		const action = dispatchAffordanceFromResponse(response);
		expect(action.kind).toBe("present-about");
		await flush();
		expect(document.querySelector<HTMLElement>(SHU_TAG.COLUMN_PANE)?.dataset.columnKey).toBe("e:Email:e1");
		expect(presented).toEqual([response]);
	});

	it("returns kind:none for an empty product (without markers) and doesn't open a pane", async () => {
		const action = dispatchAffordanceFromResponse({});
		expect(action.kind).toBe("none");
		await flush();
		expect(shownPanes()).toHaveLength(0);
	});
});
