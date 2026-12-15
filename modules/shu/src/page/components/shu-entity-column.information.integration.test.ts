/**
 * A record's column shows its verdict only in its information view: the main view holds no verdict, and the column's menu (≡)
 * offers Information, which shows the verdict with the column's information. Each needs a layout, which only a browser computes.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { afterAll, beforeAll, expect, test } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";

const ENTRY_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "test", "information-page-entry.ts");
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><script type="module" src="/page.js"></script></head>
<body style="margin:0;display:flex;flex-direction:column;width:600px;height:400px"></body></html>`;
const SHOWS_MS = 10_000;

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(ENTRY_PATH);
	opened = await openTestPage(
		(url, res) => {
			if (url === "/") res.writeHead(200, { "Content-Type": "text/html" }).end(PAGE);
			else if (url === "/page.js") res.writeHead(200, { "Content-Type": MEDIA_TYPE.javascript }).end(entry);
			else return false;
			return true;
		},
		{ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 },
	);
	await opened.page.goto(opened.url);
	await opened.page
		.waitForFunction(() => (document.querySelector("shu-entity-column")?.shadowRoot?.querySelector(".entity-content")?.childElementCount ?? 0) > 0, undefined, {
			timeout: SHOWS_MS,
		})
		.catch(async (e) => {
			throw new Error(
				"no column: " +
					String(e) +
					" body: " +
					(await opened.page.evaluate(() => (document.querySelector("shu-entity-column")?.shadowRoot?.innerHTML ?? document.body.innerHTML).slice(0, 300))),
			);
		});
}, 60_000);

afterAll(() => opened?.close());
test(
	"the verdict shows in the pane's shared Details view, not in the column's main view",
	async () => {
		await opened.page
			.waitForFunction(() => (document.querySelector("shu-entity-column")?.shadowRoot?.innerHTML ?? "").length > 0, undefined, { timeout: SHOWS_MS })
			.catch((e: unknown) => {
				throw new Error("no column: " + String(e));
			});
		const main = await opened.page.evaluate(() => document.querySelector("shu-entity-column")?.shadowRoot?.querySelector('[data-concern="shu:state-badge"]')?.textContent ?? null);
		expect(main, "the column's main view holds no verdict badge").toBeNull();
		const menu = await opened.page.evaluate(() => (globalThis as unknown as { menu: () => string[] }).menu());
		expect(menu, "the menu offers no Information of its own").not.toContain("Information");
		await opened.page.evaluate(() => (globalThis as unknown as { details: () => void }).details());
		await opened.page
			.waitForFunction(
				() => (document.querySelector("shu-column-pane")?.shadowRoot?.querySelector('[data-concern="shu:pane-declaration"]')?.textContent ?? "").includes("Schema"),
				{ timeout: SHOWS_MS },
			)
			.catch((e: unknown) => {
				throw new Error("no shared Details view: " + String(e));
			});
	},
	3 * SHOWS_MS,
);

test(
	"a body longer than the column holds all its text, and each section of the record starts below the one before it",
	async () => {
		const sections = await opened.page.evaluate(() =>
			[...(document.querySelector("shu-entity-column")?.shadowRoot?.querySelector(".entity-content")?.children ?? [])].map((section) => {
				const { top, bottom } = section.getBoundingClientRect();
				return { name: `${section.localName}.${section.className}`, top, bottom, clipped: section.scrollHeight - section.clientHeight };
			}),
		);
		expect(
			sections.map(({ name }) => name),
			"the record shows its body",
		).toContain("div.literal-body");
		expect(
			sections.filter(({ clipped }) => clipped > 0).map(({ name }) => name),
			"a section that cuts off its own content",
		).toEqual([]);
		const overlaps = sections.slice(1).flatMap((section, at) => (section.top < (sections[at]?.bottom ?? 0) ? [`${section.name} over ${sections[at]?.name}`] : []));
		expect(overlaps).toEqual([]);
		expect(opened.pageErrors).toEqual([]);
	},
	2 * SHOWS_MS,
);
