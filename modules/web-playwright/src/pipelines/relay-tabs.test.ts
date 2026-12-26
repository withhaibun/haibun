import { describe, expect, it } from "vitest";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import type { TBrowserRelay } from "../ports.js";
import { PageOpening, UNHELD_FILE_PAGE } from "./page-opening.js";
import { RelayTabs } from "./relay-tabs.js";

describe("a file of the host in a tab of the browser a person attached", () => {
	const readsFrom = (url: string) => new RelayTabs({ readTab: () => Promise.resolve({ id: 1, title: "a tab", url, text: "what it shows" }) } as unknown as TBrowserRelay).read(1);
	it("isn't read, and a web page there is", async () => {
		await expect(readsFrom("file:///srv/held.html")).rejects.toThrow(UNHELD_FILE_PAGE);
		expect(await readsFrom("https://example.org/")).toMatchObject({ text: "what it shows" });
	});
	it("isn't opened by any line, before the session holds a page of that browser either", async () => {
		const opens = async () => new PageOpening(getDefaultWorld(), () => false).requireInTab(new URL("file:///srv/held.html"));
		await expect(runAuthorizedWith(RUN_AUTHORITY, opens)).rejects.toThrow(UNHELD_FILE_PAGE);
	});
});
