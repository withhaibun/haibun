// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { dispatchAffordanceFromResponse } from "./affordance-dispatch.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { HASH_WRITE, writeHash } from "./hash-controller.js";
import { installConduit } from "../root.js";
import { TestConduit, newPage } from "../../test/setup.js";
import { activePane } from "../root.js";
import { IMPORTED_VIEWS } from "../../test/pane-requests.js";
import { openStrip, shownPanes, showsPane } from "./pane-controller.js";
import { declareSpec } from "../../test/catalog-fixture.js";

describe("dispatchAffordanceFromResponse", () => {
	beforeEach(() => {
		newPage();
		activePane.set(null);
		document.body.innerHTML = "";
		installConduit(
			new TestConduit(() => {
				throw new Error("affordance-dispatch test: the conduit received a call, and this test doesn't define a fixture for one");
			}),
		);
		writeHash("#?", HASH_WRITE.replacement);
		if (!customElements.get("shu-column-pane"))
			customElements.define(
				"shu-column-pane",
				class extends HTMLElement {
					setMinimized(m: boolean) {
						this.toggleAttribute("data-minimized", m);
					}
					setMaximized(m: boolean) {
						this.toggleAttribute("data-maximized", m);
					}
					get docked(): boolean {
						return this.hasAttribute("data-docked");
					}
					setDocked(d: boolean) {
						this.toggleAttribute("data-docked", d);
					}
					setPinned(p: boolean) {
						this.toggleAttribute("data-pinned", p);
					}
					close() {
						this.remove();
					}
				},
			);
		if (!customElements.get("shu-column-strip")) {
			customElements.define(
				"shu-column-strip",
				class extends HTMLElement {
					get panes(): HTMLElement[] {
						return Array.from(this.querySelectorAll("shu-column-pane"));
					}
					addPane(p: HTMLElement) {
						this.appendChild(p);
					}
					activatePane(_i: number) {
						/* no-op */
					}
					updateAccordion() {
						/* no-op */
					}
					applyActive() {
						/* no-op */
					}
					applyMaximize(_p: HTMLElement, _max: boolean) {
						/* no-op */
					}
				},
			);
		}
		if (!customElements.get("shu-affordances-panel")) customElements.define("shu-affordances-panel", class extends HTMLElement {});
		const strip = document.createElement("shu-column-strip");
		document.body.appendChild(strip);
		// biome-ignore lint/suspicious/noExplicitAny: the test's strip implements a subset of ShuColumnStrip.
		openStrip(strip as any, IMPORTED_VIEWS, []);
	});

	const flush = async () => {
		for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => queueMicrotask(resolve));
	};

	it("opens a component pane when products carry _component markers", async () => {
		const response = {
			forward: [{ method: "X-y", stepperName: "X", stepName: "y", inputDomains: [], outputDomains: [], readyToRun: true }],
			goals: [{ domain: "g", resolution: { verdict: "proved", goal: "g", factIds: ["f"], plans: [] } }],
			[HYPERMEDIA.TYPE]: "shu-affordances-panel",
			[HYPERMEDIA.COMPONENT]: "shu-affordances-panel",
			[HYPERMEDIA.SUMMARY]: "Affordances",
			[HYPERMEDIA.VIEW]: "affordances",
		};
		const action = dispatchAffordanceFromResponse(response);
		expect(action.kind).toBe("open-component");
		await flush();
		expect(showsPane("shu-affordances-panel")).toBe(true);
	});

	it("opens a monitor pane when products carry shu-monitor-column markers (regression: show monitor from affordances panel)", async () => {
		if (!customElements.get("shu-monitor-column")) customElements.define("shu-monitor-column", class extends HTMLElement {});
		const response = {
			[HYPERMEDIA.TYPE]: "shu-monitor-column",
			[HYPERMEDIA.COMPONENT]: "shu-monitor-column",
			[HYPERMEDIA.SUMMARY]: "Monitor",
			[HYPERMEDIA.VIEW]: "shu-monitor-column",
		};
		const action = dispatchAffordanceFromResponse(response);
		expect(action.kind).toBe("open-component");
		await flush();
		expect(showsPane("shu-monitor-column")).toBe(true);
		const pane = document.querySelector("shu-column-pane") as HTMLElement | null;
		expect(pane?.dataset.columnKey).toBe("shu-monitor-column");
	});

	it("opens the pane of the record products are about, whose view presents them", async () => {
		const presented: Array<Record<string, unknown>> = [];
		if (!customElements.get("shu-entity-column"))
			customElements.define(
				"shu-entity-column",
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
		expect(document.querySelector<HTMLElement>("shu-column-pane")?.dataset.columnKey).toBe("e:Email:e1");
		expect(presented).toEqual([response]);
	});

	it("returns kind:none for an empty product (without markers) and doesn't open a pane", async () => {
		const action = dispatchAffordanceFromResponse({});
		expect(action.kind).toBe("none");
		await flush();
		expect(shownPanes()).toHaveLength(0);
	});
});
