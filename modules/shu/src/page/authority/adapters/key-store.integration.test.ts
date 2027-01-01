import { afterAll, beforeAll, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { RemedySchema, remedySaid } from "@haibun/core/lib/rpc-wire.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { builtEntry, openTestPage, type TTestPage } from "../../../test/test-page.js";
import { instructionSaid } from "../../components/shu-refusal.js";
import { PAGE_OPENING } from "../../domains/page-opening.js";
import { insecureContextRefusal } from "./key-store.js";

/** An address over plain http that isn't this computer's, which the browser doesn't treat as secure. The browser isn't let out of this computer, so the test serves it. */
const PLAIN_ORIGIN = "http://plain.test";

let opened: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("../../../test/insecure-page-entry.ts", import.meta.url)));
	const served = (url: string): { contentType: string; body: string } =>
		url === "/entry.js"
			? { contentType: MEDIA_TYPE.javascript, body: entry }
			: { contentType: MEDIA_TYPE.html, body: '<!doctype html><script type="module" src="/entry.js"></script>' };
	opened = await openTestPage(
		(url, response) => {
			const { contentType, body } = served(url);
			response.writeHead(200, { "content-type": contentType }).end(body);
			return true;
		},
		{ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 },
	);
	await opened.page.route(`${PLAIN_ORIGIN}/**`, (route) => route.fulfill(served(new URL(route.request().url()).pathname)));
}, 30_000);
afterAll(() => opened.close());

test("tells a person who opens the page over plain http to open it over https, and offers no reload, which can't make its context secure", async () => {
	await opened.page.goto(`${PLAIN_ORIGIN}/`);
	await opened.page.waitForSelector(`main[data-state="${PAGE_OPENING.failed}"] ${targetSelector(SHU_TARGETS["refusal-remedy"])}`);
	const { error, remedy } = insecureContextRefusal(PLAIN_ORIGIN);
	expect(await opened.page.locator(targetSelector(SHU_TARGETS["refusal-cause"])).textContent()).toContain(error);
	expect(await opened.page.locator(targetSelector(SHU_TARGETS["refusal-remedy"])).textContent()).toBe(instructionSaid(remedySaid(RemedySchema.parse(remedy))));
	expect(await opened.page.locator("button").count()).toBe(0);
});

test("opens as far as the page's key on this computer, whose address the browser treats as secure", async () => {
	await opened.page.goto(opened.url);
	await opened.page.waitForSelector(`main[data-state="${PAGE_OPENING.keyed}"]`, { state: "attached" });
});
