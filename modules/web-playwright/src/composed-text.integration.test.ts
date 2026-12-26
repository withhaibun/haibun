/**
 * An element's text as the page composes it, which a line's `.text` reads and compares: a shadow tree's text stands in place of its host's
 * children, a slot shows what is assigned to it or else its own text, and a style and a script are no text of the element that holds them.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { DOMAIN_PAGE_LOCATOR, type TBrowserPages } from "./domains/web-playwright.js";
import { pickLocator } from "./derivations/locators.js";
import { browserPages } from "./pipelines/browser-pages.js";
import { BrowserSession } from "./pipelines/browser-session.js";
import { browserPorts, closeBrowsers } from "./root.js";

const PAGE = `<main>before <x-card><b slot="name">given name</b><i>unassigned</i></x-card> after<style>.style-word {}</style><script>"script-word"</script></main>
<x-closed>light words</x-closed><style id="sheet">.own {}</style>`;
/** The shadow trees of the page: one nested in another, with a slot that is filled and one that shows its own text, and a closed one. */
const SHADOWS = `
document.querySelector("x-card").attachShadow({ mode: "open" }).innerHTML = '<style>.shadow-style {}</style>[<slot name="name">no name</slot>, <slot name="role">no role</slot>, <x-inner></x-inner>]';
document.querySelector("x-card").shadowRoot.querySelector("x-inner").attachShadow({ mode: "open" }).innerHTML = "<p>nested words</p>";
document.querySelector("x-closed").attachShadow({ mode: "closed" }).innerHTML = "closed words";`;
const COMPOSED = "before [given name, no role, nested words] after";

const world = getDefaultWorld();
const AT = pickLocator([DOMAIN_PAGE_LOCATOR]);
let session: BrowserSession;
let pages: TBrowserPages;
const asLine = <T>(act: () => Promise<T>): Promise<T> => runAuthorizedWith(RUN_AUTHORITY, act);

beforeAll(async () => {
	const options = { options: {}, browserType: "chromium" as const, launchOptions: { headless: true, devtools: false, args: [] }, origins: [], defaultTimeout: 5000 };
	const unobserved = { request: () => undefined, response: () => undefined, navigated: () => undefined, document: () => undefined, unobserved: () => undefined };
	const { openPages } = browserPorts(
		world,
		() => options,
		() => unobserved,
		() => undefined,
	);
	session = new BrowserSession({ world, openPages, captureVideo: false, relayed: () => false, twin: () => undefined });
	pages = browserPages(session, world);
	await asLine(() =>
		session.withPage(async (page) => {
			await page.setContent(PAGE);
			await page.evaluate(SHADOWS);
		}),
	);
}, 30_000);
afterAll(async () => {
	await session.close();
	await closeBrowsers();
});

it("reads the text of shadow trees in their place, with what their slots show", async () => {
	expect(await asLine(() => pages.textOf(AT, "main"))).toBe(COMPOSED);
	expect(await asLine(() => pages.checkText(AT, "main", "eq", COMPOSED))).toEqual({ holds: true, byteLength: COMPOSED.length });
});

it.each([
	["nested words", true],
	["given name", true],
	["no role", true],
	["no name", false],
	["unassigned", false],
	["shadow-style", false],
	["style-word", false],
	["script-word", false],
])("states of the page's text whether it contains %j: %s", async (words, holds) => {
	expect(await asLine(() => pages.checkText(AT, "main", "contains", words))).toMatchObject({ holds });
	expect(await asLine(() => pages.checkText(AT, "main", "matches", `*${words}*`))).toMatchObject({ holds });
});

it("reads a style that is itself the target, and the children of a host whose shadow tree is closed, which no reader of the page reaches", async () => {
	expect(await asLine(() => pages.textOf(AT, "#sheet"))).toBe(".own {}");
	expect(await asLine(() => pages.textOf(AT, "x-closed"))).toBe("light words");
});
