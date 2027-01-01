// @vitest-environment jsdom
/** A pane stands at once and states the wait for its view where the view will stand, each component around a wait states it, and a view that doesn't load leaves its refusal there. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { mounted, setupShuTest } from "../../test/setup.js";
import { ShuColumnPane } from "./shu-column-pane.js";

let teardown: () => void;
beforeEach(() => {
	teardown = setupShuTest({ dispatch: () => ({}) }).teardown;
});
afterEach(() => teardown());

const paneAwaiting = async (loading: Promise<unknown>): Promise<ShuColumnPane> => {
	const pane = new ShuColumnPane();
	pane.setAttribute("label", "Lanes");
	document.body.append(pane);
	pane.awaitView(loading);
	await mounted(pane);
	return pane;
};
const waiting = (pane: ShuColumnPane) => pane.renderRoot.querySelector(SHU_TAG.WAITING);

it("states the wait until the view stands, and marks the pane with what it waits for", async () => {
	const load = Promise.withResolvers<void>();
	const pane = await paneAwaiting(load.promise);
	expect(waiting(pane)?.textContent).toContain("Lanes");
	expect(pane.getAttribute(SHU_ATTR.LOADING)).toBe(waiting(pane)?.textContent);
	load.resolve();
	pane.append(document.createElement("div"));
	await expect.poll(() => waiting(pane)).toBeNull();
	expect(pane.hasAttribute(SHU_ATTR.LOADING)).toBe(false);
});

it("states the refusal of a view that doesn't load", async () => {
	const pane = await paneAwaiting(Promise.reject(new Error("the site doesn't serve it")));
	await expect.poll(() => pane.renderRoot.querySelector(SHU_TAG.REFUSAL)).not.toBeNull();
	expect(pane.hasAttribute(SHU_ATTR.LOADING)).toBe(false);
});
