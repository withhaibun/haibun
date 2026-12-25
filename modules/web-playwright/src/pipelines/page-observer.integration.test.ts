/** The files a feature's pages load, as its trace takes them from the page's observer: each file a page requests, each bundle a document holds within itself, and every bundle where no one observed a page's loads. */
import nodeFS from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { FeatureEffects } from "@haibun/core/lib/actuality/pipelines/feature-effects.js";
import { bundleOutputKey, INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import type { THaibunEvent } from "@haibun/core/lib/domains/protocol.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { browserPorts, closeBrowsers } from "../root.js";
import { documentReads, pageObserver } from "./page-observer.js";

const launched = { options: {}, browserType: "chromium" as const, launchOptions: { headless: true, devtools: false, args: [] }, origins: [] };
const [PAGE, VIEW, REPORT] = [bundleOutputKey("build/page", "src/page.ts"), bundleOutputKey("build/page", "src/view.ts"), bundleOutputKey("build", "src/page.ts")];
const DIGEST = { src: "s1", [PAGE]: "p1", [VIEW]: "v1", [REPORT]: "r1" };

/** A world whose verification names three bundle outputs by their files, the trace of a feature in it, and its pages with their observer. */
function aFeature() {
	const world = getDefaultWorld();
	world.runtime.servedBundles = { "page.js": [PAGE], "view-ABC123.js": [VIEW], "report.js": [REPORT] };
	const effects = new FeatureEffects(world, "/features/a.feature", new Map());
	world.runtime.featureEffects = effects;
	const documents = documentReads();
	const pages = browserPorts(
		world,
		() => launched,
		(pageKey) => pageObserver(world, pageKey, documents),
		() => undefined,
	).openPages();
	return { effects, documents, pages };
}

/** Writes a document with `body` and the scripts it loads to a directory of its own, and returns the document's address. */
function aDocument(body: string): string {
	const dir = testTempDir("haibun-loaded-");
	nodeFS.mkdirSync(path.join(dir, "chunks"));
	for (const file of ["page.js", "chunks/view-ABC123.js"]) nodeFS.writeFileSync(path.join(dir, file), "void 0;\n");
	nodeFS.writeFileSync(path.join(dir, "index.html"), `<!doctype html><html><body>${body}</body></html>`);
	return pathToFileURL(path.join(dir, "index.html")).href;
}

describe("the files a feature's pages load", () => {
	afterAll(closeBrowsers);

	it("are each file a page requests, so the trace states the bundle outputs those files name", { timeout: 30_000 }, async () => {
		const { effects, documents, pages } = aFeature();
		const page = await pages.page(0, 0);
		await page.goto(aDocument('<script src="./page.js"></script>'));
		await documents.settled();
		expect(effects.trace([], DIGEST).sources, "a page that loaded its entry alone").toEqual({ src: "s1", [PAGE]: "p1" });
		await page.addScriptTag({ url: "./chunks/view-ABC123.js" });
		expect(effects.trace([], DIGEST).sources, "after it loaded a chunk").toEqual({ src: "s1", [PAGE]: "p1", [VIEW]: "v1" });
		await pages.closeContext(0);
	});

	it("are each bundle a document states it holds within itself", { timeout: 30_000 }, async () => {
		const { effects, documents, pages } = aFeature();
		const page = await pages.page(0, 0);
		await page.goto(aDocument(`<script type="application/json" ${INLINED_BUNDLES_ATTRIBUTE}="report.js other.js">{}</script>`));
		await documents.settled();
		expect(effects.trace([], DIGEST).sources).toEqual({ src: "s1", [REPORT]: "r1" });
		await pages.closeContext(0);
	});

	it("are every bundle where a page opened before its opener held it, as a popup does", { timeout: 30_000 }, async () => {
		const { effects, pages } = aFeature();
		const page = await pages.page(0, 0);
		const [popup] = await Promise.all([page.waitForEvent("popup"), page.evaluate(() => void window.open("about:blank"))]);
		pages.registerPopup(0, 1, popup);
		expect(effects.trace([], DIGEST).sources).toEqual(DIGEST);
		await pages.closeContext(0);
	});
});

describe("the trace of an exchange", () => {
	it("states a request's headers with each credential obscured by its header's name", () => {
		const world = getDefaultWorld();
		const events: THaibunEvent[] = [];
		world.eventLogger.subscribe((event) => void events.push(event));
		const url = "https://example.com/sent";
		const headers = { Authorization: "Bearer a-token", cookie: "session=1", signature: "keyId=1", accept: "*/*" };
		pageObserver(world, "0", documentReads()).request({ url, method: "POST", headers, postData: "{}", frameUrl: url, pageUrl: url });
		expect(events).toEqual([expect.objectContaining({ artifactType: "http-trace" })]);
		expect(events[0]).toHaveProperty("trace.headers", { Authorization: OBSCURED_VALUE, cookie: OBSCURED_VALUE, signature: OBSCURED_VALUE, accept: "*/*" });
	});
});
