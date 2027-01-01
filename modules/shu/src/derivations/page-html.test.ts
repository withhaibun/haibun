// @vitest-environment jsdom
// A report's document states the bundle its payload holds, so a browser that opens the report reads the bundle as loaded.
import { describe, it, expect } from "vitest";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import { CODE_UNLOADED_SAID, MAIN_ID, OPENING_ID, OPENING_SAID } from "../domains/elements.js";
import { buildReportHtml, pageLoader } from "./page-html.js";

describe("a report's document", () => {
	it("states the file name of the bundle its payload holds, whether or not the payload is gzipped", () => {
		for (const payload of [{ plain: "{}" }, { gzipped: "H4sI" }])
			expect(buildReportHtml(payload, "shu-report-bundle.js", "a-nonce")).toContain(`${INLINED_BUNDLES_ATTRIBUTE}="shu-report-bundle.js"`);
	});
});

describe("the loader of a served page", () => {
	const opening = () => document.getElementById(OPENING_ID)?.textContent;
	const runs = (script: string) => {
		document.head.innerHTML = "";
		document.body.innerHTML = `<main id="${MAIN_ID}"><p>the record</p></main>`;
		new Function(script)();
	};

	it("states that the page opens, in place of the links for a browser without scripts, before the page's code arrives, and states that the code didn't load where it didn't", () => {
		runs(pageLoader("", "opened"));
		expect(document.getElementById(MAIN_ID)?.textContent).toBe(OPENING_SAID);
		document.head.querySelector("script")?.dispatchEvent(new Event("error"));
		expect(opening()).toBe(CODE_UNLOADED_SAID);
	});

	it("states nothing at the address of a record to a browser without a key, which opens no page there", () => {
		runs(pageLoader("", "keyed"));
		expect(opening()).toBeUndefined();
	});
});
