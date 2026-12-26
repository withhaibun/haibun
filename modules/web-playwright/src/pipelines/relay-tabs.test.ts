import { describe, expect, it } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import type { TBrowserRelay } from "../ports.js";
import { PageOpening, UNSERVED_PAGE, unopenedSchemeRefusal } from "./page-opening.js";
import { RelayTabs } from "./relay-tabs.js";

const FILE = "file:///srv/held.html";
const SITE = "https://example.org/";

describe("a tab of the browser a person attached", () => {
	const tabAt = (url: string) => ({ id: 1, title: `the title at ${url}`, url });
	/** The tabs of a browser that shows `url` in its one tab. */
	const showing = (url: string) => {
		const [tab, text] = [tabAt(url), "what it shows"];
		const relay = {
			readTab: () => Promise.resolve({ ...tab, text }),
			listTabs: () => Promise.resolve([tab]),
			attachment: () => ({ attached: true, tabs: [{ ...tab, attached: true }] }),
		};
		return new RelayTabs(relay as unknown as TBrowserRelay);
	};

	it.each([FILE, "blob:null/6f9d", "about:blank"])("isn't read at %s, and is listed by its id alone", async (url) => {
		await expect(showing(url).read(1)).rejects.toThrow(UNSERVED_PAGE);
		expect(await showing(url).list()).toEqual({ tabs: [{ id: 1 }] });
		expect(showing(url).attachment()).toEqual({ attached: true, tabs: [{ id: 1, attached: true }] });
	});

	it("is read and listed whole where a web address served its page", async () => {
		expect(await showing(SITE).read(1)).toMatchObject({ text: "what it shows" });
		expect(await showing(SITE).list()).toEqual({ tabs: [tabAt(SITE)] });
		expect(showing(SITE).attachment()).toEqual({ attached: true, tabs: [{ ...tabAt(SITE), attached: true }] });
	});

	it("opens no file for any line, before the session holds a page of that browser either", async () => {
		const opens = async () => new PageOpening(getDefaultWorld(), () => false).requireInTab(new URL(FILE));
		await expect(runAuthorizedWith(RUN_AUTHORITY, opens)).rejects.toThrow(unopenedSchemeRefusal("file:"));
	});
});
