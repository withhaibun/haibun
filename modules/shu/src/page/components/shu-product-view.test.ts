// @vitest-environment jsdom
/** A product view mounts the component its product names, and draws why one didn't load in its place, until the next product. */
import { beforeEach, expect, it, vi } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { newPage, serveThePage } from "../../test/setup.js";
import type { ShuRefusal } from "./shu-refusal.js";
import { ShuProductView } from "./shu-product-view.js";

beforeEach(() => {
	newPage();
	serveThePage();
	declareSpec({ types: [] });
});

it("shows why a product's component didn't load, and the next product in its place", async () => {
	const UNDECLARED = "x-undeclared";
	const view = document.body.appendChild(new ShuProductView());
	const refusal = () => view.shadowRoot?.querySelector<ShuRefusal>(SHU_TAG.REFUSAL);
	view.openProducts({ _component: UNDECLARED });
	await vi.waitFor(() => expect(refusal()?.refusal?.error).toContain(UNDECLARED));
	view.openProducts({ _component: SHU_TAG.PRODUCT_VIEW });
	await view.updateComplete;
	expect([refusal(), view.firstElementChild?.localName]).toEqual([null, SHU_TAG.PRODUCT_VIEW]);
});
