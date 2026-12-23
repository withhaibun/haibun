// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import "./shu-live-region.js";
import "./shu-refusal.js";
import type { ShuLiveRegion } from "./shu-live-region.js";
import type { ShuRefusal } from "./shu-refusal.js";
import { announce } from "../controllers/announce-controller.js";
import { POLITENESS } from "../../domains/announcement.js";
import { SHU_TAG } from "../../domains/elements.js";

/** The page's two live regions, as the page renders them. */
async function regions(): Promise<{ polite: ShuLiveRegion; assertive: ShuLiveRegion }> {
	const make = (politeness: string) => {
		const region = document.createElement(SHU_TAG.LIVE_REGION) as ShuLiveRegion;
		region.setAttribute("politeness", politeness);
		return document.body.appendChild(region);
	};
	const polite = make(POLITENESS.polite);
	const assertive = make(POLITENESS.assertive);
	await Promise.all([polite.updateComplete, assertive.updateComplete]);
	return { polite, assertive };
}

describe("the page's live regions (review A5)", () => {
	it("speak each announcement in the region of its politeness alone", async () => {
		document.body.replaceChildren();
		const { polite, assertive } = await regions();
		announce({ text: "3 records arrived", politeness: POLITENESS.polite });
		await polite.updateComplete;
		expect([polite.state.text, assertive.state.text]).toEqual(["3 records arrived", ""]);
	});

	it("change the document at each announcement, so a reader speaks the same text again", async () => {
		document.body.replaceChildren();
		const { assertive } = await regions();
		const spoken = async () => {
			announce({ text: "the site refused the call", politeness: POLITENESS.assertive });
			await assertive.updateComplete;
			return assertive.shadowRoot?.querySelector("span");
		};
		const [first, second] = [await spoken(), await spoken()];
		expect(second?.textContent).toBe("the site refused the call");
		expect(second).not.toBe(first);
	});

	it("speak a refusal at once as the page shows it", async () => {
		document.body.replaceChildren();
		const { assertive } = await regions();
		const refusal = document.createElement(SHU_TAG.REFUSAL) as ShuRefusal;
		refusal.refusal = { error: "the site refused the read" };
		document.body.appendChild(refusal);
		await refusal.updateComplete;
		await assertive.updateComplete;
		expect(assertive.state.text).toBe("the site refused the read");
	});
});
