/**
 * What the pages of a browser an instance launches reach: this machine and the origins the deployment states. Each way a page has of requesting a
 * file from another host is tried against a server at another address of this machine, which the browser reads as another host, so nothing of the
 * test leaves the machine whether the browser is held or not.
 */
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, firefox, webkit } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { PAGE_ORIGINS_OPTION, POLICY_HEADER, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import { failWithDefaults, passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { WEB_SERVER_ORIGINS_OPTION } from "@haibun/web-server-hono/domains/web-server.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { launchHeld } from "./adapters/launching.js";
import { BrowserFactory } from "./adapters/browser-factory.js";

const [HERE, ELSEWHERE] = ["127.0.0.1", "127.0.0.2"];
/** What the server elsewhere was asked for, by the path of each request, and `UPGRADE` for a socket. */
const reached: string[] = [];
const UPGRADE = "/socket";

/** A page that requests `/<way>` of the origin `elsewhere` in one way, and shows `#tried` once it knows whether a response came. */
const WAYS: Record<string, (elsewhere: string) => string> = {
	fetch: (at) => `fetch("${at}/fetch", { mode: "no-cors" }).then(tried, tried)`,
	image: (at) => `Object.assign(new Image(), { onload: tried, onerror: tried, src: "${at}/image" })`,
	font: (at) => `new FontFace("other", "url(${at}/font)").load().then(tried, tried)`,
	script: (at) => `document.head.append(Object.assign(document.createElement("script"), { onload: tried, onerror: tried, src: "${at}/script" }))`,
	worker: (at) => `new Worker(URL.createObjectURL(new Blob(['fetch("${at}/worker", { mode: "no-cors" }).then(() => postMessage(1), () => postMessage(1))']))).onmessage = tried`,
	redirect: () => `fetch("/redirect", { mode: "no-cors" }).then(tried, tried)`,
	socket: (at) => `Object.assign(new WebSocket("${at.replace("http", "ws")}${UPGRADE}"), { onopen: tried, onerror: tried })`,
	frame: (at) => `document.body.append(Object.assign(document.createElement("iframe"), { onload: tried, src: "${at}/frame" }))`,
	popup: (at) => `{ window.open("${at}/popup"); setTimeout(tried, 1000); }`,
};

const listening = async (server: Server, host: string): Promise<string> => {
	await new Promise<void>((resolve) => server.listen(0, host, resolve));
	return `http://${host}:${(server.address() as AddressInfo).port}`;
};
const elsewhere = createServer((request, response) => {
	reached.push(String(request.url));
	response.writeHead(200, { "content-type": MEDIA_TYPE.html, "access-control-allow-origin": "*" }).end("<p id=there>there</p>");
});
elsewhere.on("upgrade", (_request, socket) => {
	reached.push(UPGRADE);
	socket.end();
});
let there: string;
/** A page whose policy holds it to its own site, and which shows a person's text that names an image elsewhere, in a frame of the text's own. */
const TEXT = "text";
const here = createServer((request, response) => {
	const way = String(request.url).slice(1);
	if (way === TEXT)
		return response
			.writeHead(200, { "content-type": MEDIA_TYPE.html, [POLICY_HEADER]: reachPolicy([]) })
			.end(
				`<body><iframe src="data:text/html,${encodeURIComponent(`<img src="${there}/image">`)}" onload="document.body.append(Object.assign(document.createElement('p'), { id: 'tried', textContent: 'tried' }))">`,
			);
	if (way === "redirect" && request.headers["sec-fetch-dest"] === "empty") return response.writeHead(302, { location: `${there}/redirect` }).end();
	const attempt = WAYS[way]?.(there);
	return response
		.writeHead(200, { "content-type": MEDIA_TYPE.html })
		.end(
			`<body><script>const tried = () => { document.body.append(Object.assign(document.createElement("p"), { id: "tried", textContent: "tried" })); }; ${attempt ?? "tried()"}</script></body>`,
		);
});
let home: string;
beforeAll(async () => {
	there = await listening(elsewhere, ELSEWHERE);
	home = await listening(here, HERE);
});
beforeEach(() => void (reached.length = 0));
afterAll(async () => {
	await BrowserFactory.closeBrowsers();
	for (const server of [here, elsewhere]) {
		server.closeAllConnections();
		server.close();
	}
});

const option = (name: string) => getStepperOptionName(WebPlaywright, name);
const STATED = { [option("STORAGE")]: "StorageMem", [option("HEADLESS")]: "true" };
const steppers = [WebPlaywright, StorageMem];
const features = (lines: string[]) => [{ path: "/features/reach.feature", content: lines.join("\n") }];
const opening = (address: string) => `go to the "${address}" webpage`;
const TRIED = 'wait for page-locator:"#tried"';

describe("the pages of a launched browser", () => {
	for (const way of Object.keys(WAYS))
		it(`request nothing of another host by a ${way}, and the line it happens in fails with the host's name`, { timeout: 30_000 }, async () => {
			const lines = [opening(`${home}/${way}`), TRIED];
			const run = await failWithDefaults(features(lines), steppers, { options: TEST_BASE_OPTIONS, moduleOptions: STATED });
			expect(reached).toEqual([]);
			expect(run.featureResults[0]?.stepResults.map(({ errorMessage }) => errorMessage).join()).toContain(there.replace("http:", ""));
		});

	it("show a person's text that names a file elsewhere, which the page's policy refuses and no line fails for", { timeout: 30_000 }, async () => {
		await passWithDefaults(features([opening(`${home}/${TEXT}`), TRIED]), steppers, { options: TEST_BASE_OPTIONS, moduleOptions: STATED });
		expect(reached).toEqual([]);
	});

	it.for([firefox, webkit])("are held where another browser is launched, which only a machine it is installed on runs", { timeout: 60_000 }, async (browser, { skip }) => {
		skip(!existsSync(browser.executablePath()), `${browser.name()} isn't installed`);
		for (const way of Object.keys(WAYS))
			await failWithDefaults(features([`using ${browser.name()} browser`, opening(`${home}/${way}`), TRIED]), steppers, { options: TEST_BASE_OPTIONS, moduleOptions: STATED });
		expect(reached).toEqual([]);
	});

	it("ask no proxy that the environment names on this machine for another host's file", { timeout: 30_000 }, async () => {
		const asked: string[] = [];
		const proxy = createServer((request, response) => {
			asked.push(String(request.url));
			response.writeHead(200, { "content-type": MEDIA_TYPE.html }).end("<p>there</p>");
		});
		const env = { ...process.env, http_proxy: await listening(proxy, HERE) };
		const browser = await launchHeld("chromium", [], { env }, (held) => chromium.launch(held));
		try {
			await expect((await browser.newPage()).goto("http://elsewhere.example/page")).rejects.toThrow();
			expect(asked).toEqual([]);
		} finally {
			await browser.close();
			proxy.close();
		}
	});

	it.each([
		{ states: "for the browser", name: option("PAGE_ORIGINS") },
		{ states: "for the web server's pages", name: PAGE_ORIGINS_OPTION },
		{ states: "as an address the web server is reached at", name: WEB_SERVER_ORIGINS_OPTION },
	])("reach an origin the deployment states $states, and a server of this machine", { timeout: 30_000 }, async ({ name }) => {
		const moduleOptions = { ...STATED, [name]: there };
		await passWithDefaults(features([opening(`${home}/fetch`), TRIED, opening(there), 'wait for page-locator:"#there"']), steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
		expect(reached).toContain("/fetch");
	});
});
