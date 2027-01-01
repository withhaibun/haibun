/**
 * What a page of an instance reaches, tested in a browser: the page the instance serves, a report opened from its file, and the frame of an
 * HTML body, each made to request something of another origin in every way a page has. The other origins are servers of this test on this
 * machine, which state what they receive, and the browser's requests to every other host are aborted.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { listenOn } from "@haibun/core/lib/adapters/listen.js";
import { RECORDS_PATH } from "@haibun/core/lib/domains/resource-identity.js";
import { PAGE_ORIGINS_OPTION } from "@haibun/core/lib/domains/page-reach.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { launchHeld } from "@haibun/web-playwright/adapters/launching.js";
import { isLoopback } from "@haibun/web-server-hono/domains/web-server.js";
import { servingInstance, type TServingInstance } from "@haibun/web-server-hono/test/serving-instance.js";
import { PAGE_KEY_DB, SHU_TAG } from "../domains/elements.js";
import { PHRASE } from "../domains/guide.js";
import { buildReportHtml } from "../derivations/page-html.js";
import { bodyFrameSource } from "../page/derivations/body-frame.js";
import GraphSourceStepper from "../graph-source-stepper.js";
import ShuStepper from "../shu-stepper.js";

const LOOPBACK = "127.0.0.1";
/** Where a server of this test redirects a request to, under its own origin. */
const REDIRECTS = "/redirects";
/** The page's global that holds what a refused request reported. */
const REFUSED = "refusedHere";

/** A server of this test: its origin, and the path of each request it received. */
type TElsewhere = { server: Server; origin: string; received: string[] };
async function elsewhere(redirectsTo?: () => string): Promise<TElsewhere> {
	const received: string[] = [];
	const server = createServer((request, response) => {
		received.push(String(request.url));
		response.setHeader("access-control-allow-origin", "*");
		if (redirectsTo !== undefined && request.url === REDIRECTS) return void response.writeHead(302, { location: redirectsTo() }).end();
		response.setHeader("content-type", String(request.url).startsWith("/script") ? "text/javascript" : "text/html").end("");
	});
	server.on("upgrade", (request, socket) => {
		received.push(String(request.url));
		socket.destroy();
	});
	await listenOn(server, "another origin of a test", 0, LOOPBACK);
	return { server, origin: `http://${LOOPBACK}:${(server.address() as AddressInfo).port}`, received };
}

/** Each way a page requests `to`, as an expression of a page, which resolves once the request has ended or been refused. */
const settles = (element: string, attribute: string, to: string, more = "") =>
	`new Promise((ended) => { const it = document.createElement("${element}"); it.onload = it.onerror = ended; ${more} it.setAttribute("${attribute}", "${to}"); document.head.append(it); })`;
const WAYS = {
	script: (to: string) => settles("script", "src", to),
	image: (to: string) => settles("img", "src", to),
	style: (to: string) => settles("link", "href", to, `it.rel = "stylesheet";`),
	media: (to: string) => settles("video", "src", to),
	fetch: (to: string) => `fetch("${to}", { mode: "no-cors" }).catch(() => undefined)`,
	font: (to: string) => `new FontFace("other", "url(${to})").load().catch(() => undefined)`,
	beacon: (to: string) => `navigator.sendBeacon("${to}", "sent")`,
	events: (to: string) => `new Promise((ended) => { const source = new EventSource("${to}"); source.onerror = () => { source.close(); ended(); }; })`,
	socket: (to: string) => `new Promise((ended) => { try { new WebSocket("${to.replace("http", "ws")}").onerror = ended; } catch { ended(); } })`,
	worker: (to: string) =>
		`new Promise((ended) => { new Worker(URL.createObjectURL(new Blob(['fetch("${to}", { mode: "no-cors" }).catch(() => undefined).then(() => postMessage(""))']))).onmessage = ended; })`,
	frame: (to: string) => `new Promise((ended) => { const it = document.createElement("iframe"); it.onload = ended; it.src = "${to}"; document.body.append(it); })`,
} satisfies Record<string, (to: string) => string>;
type TWay = keyof typeof WAYS;
const EVERY_WAY = Object.keys(WAYS) as TWay[];
/** The ways a stated origin doesn't serve: a script runs as the page's own code, and a socket is of a scheme the origin doesn't state. */
const NEVER_ELSEWHERE: readonly TWay[] = ["script", "socket"];

let browser: Browser;
let other: TElsewhere;
let stated: TElsewhere;
let served: TServingInstance;

/** A page of a context of its own at `address`, once its request has ended, whose requests to another machine are aborted. */
async function opened(address: string): Promise<Page> {
	const page = await browser.newPage();
	await page.route(
		(url) => url.protocol.startsWith("http") && !isLoopback(url.hostname),
		(route) => route.abort(),
	);
	await page.addInitScript(`globalThis.${REFUSED} = []; document.addEventListener("securitypolicyviolation", ({ blockedURI }) => globalThis.${REFUSED}.push(blockedURI));`);
	await page.goto(address, { waitUntil: "domcontentloaded" });
	return page;
}

/** Requests something of `origin` in each of `ways` from `page`, and returns the ways whose request it received. */
async function reached(page: Page, { origin, received }: TElsewhere, ways: readonly TWay[]): Promise<TWay[]> {
	for (const way of ways) await page.evaluate(WAYS[way](`${origin}/${way}`));
	return ways.filter((way) => received.includes(`/${way}`));
}

beforeAll(async () => {
	other = await elsewhere();
	stated = await elsewhere(() => `${other.origin}/redirected`);
	browser = await launchHeld("chromium", [], {}, (held) => chromium.launch(held));
	served = await servingInstance({
		steppers: [Haibun, ResourcesStepper, LogicStepper, ShuStepper, AuthorityStepper, GraphSourceStepper],
		options: { [PAGE_ORIGINS_OPTION]: stated.origin },
		lines: ['serve shu app at "/app"'],
	});
}, 60_000);
afterEach(() => {
	for (const { received } of [other, stated]) received.length = 0;
});
afterAll(async () => {
	await browser.close();
	await served.stop();
	await Promise.all([other, stated].map(({ server }) => new Promise((resolve) => server.close(resolve))));
});

describe("what a page of an instance reaches", () => {
	it("is its own origin and none that the deployment doesn't state, and the page is told of each request refused", async () => {
		const page = await opened(`${served.origin}/app`);
		expect(await reached(page, other, EVERY_WAY)).toEqual([]);
		const refused = await page.evaluate<string[]>(`globalThis.${REFUSED}`);
		expect(refused.filter((address) => address.startsWith(other.origin) || address.startsWith(other.origin.replace("http", "ws"))).length).toBeGreaterThanOrEqual(
			EVERY_WAY.length - 1,
		);
		expect(await page.evaluate("fetch(location.href).then(({ ok }) => ok)"), "the page's own origin").toBe(true);
	});

	it("runs its own bundle, which the script its policy names by a hash loads, and no other script of its document", async () => {
		const page = await opened(`${served.origin}/app`);
		await page.waitForFunction((tag) => customElements.get(tag) !== undefined, SHU_TAG.PAGE_STRIP);
		await page.evaluate(() => {
			const added = document.createElement("div");
			added.innerHTML = '<img src="/absent" onerror="globalThis.ranInline = true">';
			document.body.append(added);
		});
		await page.waitForFunction(`globalThis.${REFUSED}.length > 0`);
		expect(await page.evaluate<string[]>(`globalThis.${REFUSED}`)).toEqual(["inline"]);
		expect(await page.evaluate("globalThis.ranInline")).toBeUndefined();
	});

	it("is its own document alone at the address of a record, a list or a source, until the browser opens the app, which the document links", async () => {
		const context = await browser.newContext();
		try {
			const page = await context.newPage();
			const requested: string[] = [];
			page.on("request", (request) => requested.push(new URL(request.url()).pathname));
			const address = `${served.origin}${RECORDS_PATH}note/absent`;
			await page.goto(address, { waitUntil: "networkidle" });
			expect(requested.filter((path) => path !== "/favicon.ico")).toEqual([new URL(address).pathname]);
			await page.getByText(PHRASE.openInApp.said).click();
			await page.waitForFunction((tag) => customElements.get(tag) !== undefined, SHU_TAG.PAGE_STRIP);
			expect(new URL(page.url()).pathname).toBe("/app");
			await page.waitForFunction((name) => indexedDB.databases().then((kept) => kept.some((each) => each.name === name)), PAGE_KEY_DB);
			await page.goto(address);
			await page.waitForFunction((tag) => customElements.get(tag) !== undefined, SHU_TAG.PAGE_STRIP);
		} finally {
			await context.close();
		}
	});

	it("includes an origin the deployment states, for what a page reads and neither a script nor a socket, and not where that origin redirects to another", async () => {
		const page = await opened(`${served.origin}/app`);
		expect(await reached(page, stated, EVERY_WAY)).toEqual(EVERY_WAY.filter((way) => !NEVER_ELSEWHERE.includes(way)));
		await page.evaluate(WAYS.fetch(`${stated.origin}${REDIRECTS}`));
		expect([stated.received.includes(REDIRECTS), other.received]).toEqual([true, []]);
	});

	it("is none for a report opened from its file, whose own scripts run", async () => {
		const page = await browser.newPage();
		await page.setContent(buildReportHtml({ plain: JSON.stringify({ bundle: "globalThis.ran = true;", hydration: "{}", documents: undefined }) }, "shu-bundle.js", "a-nonce"));
		await page.waitForFunction("globalThis.ran === true");
		expect(await reached(page, other, EVERY_WAY)).toEqual([]);
	});

	it("is none for the frame of an HTML body, such as an email's images", async () => {
		const page = await opened(`${served.origin}/app`);
		const body = `<img src="${other.origin}/image"><link rel="stylesheet" href="${other.origin}/style"><p>words</p>`;
		await page.evaluate(
			(src) => new Promise((ended) => document.body.append(Object.assign(document.createElement("iframe"), { onload: ended, src }))),
			bodyFrameSource(body, `${served.origin}/app`),
		);
		expect(other.received).toEqual([]);
	});
});
