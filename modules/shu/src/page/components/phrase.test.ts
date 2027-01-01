// @vitest-environment jsdom
/** A phrase of the page leads to the paragraph of the guide that explains it, at the instance that serves the page. */
import { render } from "lit";
import { expect, it } from "vitest";
import { guideAnchor, PHRASE } from "../../domains/guide.js";
import { GUIDE_ID, GUIDE_LABEL } from "../../domains/guide-record.js";
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";
import { setPageBundleUrl } from "../domains/view-script.js";
import { phraseTpl, saidTpl } from "./phrase.js";

it("shows the words alone in a saved page, which no instance serves, and links them where one does", () => {
	expect(phraseTpl("visitor")).toBe(PHRASE.visitor.said);
	setPageBundleUrl(new URL(`under/${PAGE_BUNDLE_JS}`.replace("//", "/"), "https://site.example/").href);
	const shown = document.createElement("p");
	render(phraseTpl("visitor"), shown);
	expect(shown.textContent.trim()).toBe(PHRASE.visitor.said);
	expect(decodeURIComponent(shown.querySelector("a")?.getAttribute("href") ?? ""), "it opens the guide in a pane, at its paragraph").toMatch(
		new RegExp(`^#.*:${GUIDE_LABEL}:${GUIDE_ID}:.*${guideAnchor("visitor")}$`),
	);
	render(saidTpl("Each step returns a fact, and a step is recorded."), shown);
	expect(shown.textContent).toBe("Each step returns a fact, and a step is recorded.");
	expect(
		[...shown.querySelectorAll("a")].map((link) => link.textContent),
		"each term at its first use",
	).toEqual(["step", "fact"]);
});
