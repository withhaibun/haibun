/** A segmented group as a real browser draws it: the button of the chosen value looks chosen in any component, with no styles of the component's own. */
import { beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "segmented-group-page-entry.ts");
const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/page.js"></script></body></html>`;

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": MEDIA_TYPE.html }).end(PAGE);
			else if (url === "/page.js") res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 400, height: 200 }, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	return () => opened.close();
}, 60_000);

test("fills the button of the chosen value alone, and joins the buttons in one outline", async () => {
	const looks = (name: string) => opened.page.getByRole("button", { name }).evaluate((button) => [getComputedStyle(button).backgroundColor, getComputedStyle(button).borderRadius]);
	const [[small, smallCorner], [large, largeCorner]] = [await looks("Small"), await looks("Large")];
	expect(large).not.toBe(small);
	expect([smallCorner, largeCorner]).toEqual(["0px", "0px"]);
});
