/**
 * What a page of the browser sends while a model's turn that reads above unrestricted acts on it, in a browser over two sites: this instance's own, and
 * another one that notes each request that reaches it. An input is refused where a frame of the page is at the other site, and the page's requests
 * are held to the instance's own origins from the turn's first act on the page until a call outside such a turn opens an address in it.
 */
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { NamedActionSchema, type TAction } from "@haibun/core/lib/domains/actions.js";
import { callerAt, inStep, runConfirming, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import type { TReaderLimit } from "@haibun/core/lib/domains/readable.js";
import { OK, Origin, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { aTurn, callOfTest, getDefaultWorld, inPrivateTurn, TURN_MODEL, turnRefusalFrom } from "@haibun/core/lib/test/lib.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { TURN_HEADER, turnOfHeader } from "@haibun/core/lib/transport/domains/turn-header.js";
import { CLICK_MODE, DOMAIN_PAGE_LOCATOR, REQUEST_STATE, USER_VERIFICATION_OUTCOME } from "./domains/web-playwright.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";
import { BrowserSession } from "./pipelines/browser-session.js";
import { browserPages } from "./pipelines/browser-pages.js";
import { goBack, goForward, goTo, noPageSaid, reload, settle } from "./pipelines/navigation.js";
import * as input from "./pipelines/page-input.js";
import { unheldReceiver } from "./pipelines/page-hold.js";
import { readThePage } from "./pipelines/page-reads.js";
import { documentReads, pageObserver } from "./pipelines/page-observer.js";
import { virtualAuthenticator } from "./pipelines/virtual-authenticator.js";
import { pickLocator } from "./derivations/locators.js";
import { browserPorts, closeBrowsers } from "./root.js";

const WORDS = "private-words";
/** What the other site notes of a socket's opening, before its path. */
const SOCKET = "socket ";
/** What a page writes to its console where a request it made without the browser's report of it ended. */
const ENDED = "the request ended";
/** Why a browser without DevTools sessions refuses one. */
const WITHOUT_SESSION = "this browser has no session";
const [LINKED, REDIRECTED, FRAMED] = ["/linked", "/redirected", "/framed"];
/** A file the browser saves, so asking for it opens no document in the page. */
const SAVED = "/saved";
const FORM = (action: string) =>
	`<form action="${action}"><input id="field" name="q"><select id="choice"><option>${WORDS}</option></select><input id="file" type="file"><button id="go">go</button></form>`;

const world = getDefaultWorld();
const servers: Server[] = [];
let [own, other] = ["", ""];
let received: string[] = [];
/** What each request the own site received states of its turn, by the address it asks. */
let turnsOf: Record<string, unknown> = {};
let session: BrowserSession;

/** The address of a server that responds to each request with `handle`, and that server. */
async function serving(handle: RequestListener): Promise<{ at: string; server: Server }> {
	const server = createServer(handle);
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, LOOPBACK_INTERFACE, resolve));
	return { at: `http://${LOOPBACK_INTERFACE}:${(server.address() as AddressInfo).port}`, server };
}

/** The script of a worker of the page, as an expression of its address. */
const workerOf = (script: string) => `URL.createObjectURL(new Blob([${JSON.stringify(script)}]))`;
/** Each way a page of the instance's own makes a request to the other site, as the script a click on the page runs. */
const WAYS: Record<string, (to: string) => string> = {
	fetch: (to) => `fetch("${to}").catch(() => undefined)`,
	"a kept request": (to) => `fetch("${to}", { keepalive: true, mode: "no-cors" }).catch(() => undefined)`,
	image: (to) => `new Image().src = "${to}"`,
	beacon: (to) => `navigator.sendBeacon("${to}", "${WORDS}")`,
	events: (to) => `new EventSource("${to}")`,
	socket: (to) => `new WebSocket("${to.replace("http", "ws")}").onerror = () => console.log("${ENDED}")`,
	"a worker's fetch": (to) => `new Worker(${workerOf(`fetch("${to}").catch(() => undefined)`)})`,
	"a worker's socket": (to) => `new Worker(${workerOf(`new WebSocket("${to.replace("http", "ws")}").onerror = () => postMessage("")`)}).onmessage = () => console.log("${ENDED}")`,
	frame: (to) => `document.body.append(Object.assign(document.createElement("iframe"), { src: "${to}" }))`,
	window: (to) => `window.open("${to}")`,
	"a window without an opener": (to) => `window.open("${to}", "_blank", "noopener")`,
	"a form's post": (to) =>
		`(() => { const form = Object.assign(document.createElement("form"), { action: "${to}", method: "post" }); document.body.append(form); form.submit(); })()`,
	"a redirect of its own site": () => `location.href = "${REDIRECTED}"`,
	"a timer that ends after the call": (to) => `setTimeout(() => { location.href = "${to}"; }, 500)`,
};

beforeAll(async () => {
	const elsewhere = await serving((request, response) => {
		received.push(String(request.url));
		response.setHeader("content-type", "text/html").end(FORM("/got"));
	});
	elsewhere.server.on("upgrade", (request, socket) => {
		received.push(`${SOCKET}${request.url}`);
		socket.destroy();
	});
	other = elsewhere.at;
	const here = await serving((request, response) => {
		const { pathname, searchParams } = new URL(String(request.url), own);
		turnsOf[String(request.url)] = turnOfHeader(request.headers[TURN_HEADER]?.toString());
		if (pathname === REDIRECTED) return void response.writeHead(302, { location: `${other}/?${WORDS}` }).end();
		if (pathname === SAVED) return void response.setHeader("content-disposition", "attachment").end();
		const way = searchParams.get("way");
		const script = way === null ? "" : WAYS[way]?.(`${other}/?${WORDS}`);
		const body =
			pathname === LINKED
				? `<a id="go" href="${other}/?${WORDS}">go</a>`
				: pathname === FRAMED
					? `${FORM("/got")}<iframe src="${other}/"></iframe>`
					: `${FORM("/got")}<p id="act">act</p>`;
		response
			.setHeader("content-type", "text/html")
			.end(`<title>own</title>${body}<script>document.getElementById("act")?.addEventListener("click", () => { ${script} });</script>`);
	});
	own = here.at;
});
afterAll(async () => {
	await closeBrowsers();
	await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
});
afterEach(async () => {
	vi.restoreAllMocks();
	await session.close();
});

/** Runs `act` in a call of a person who acts on pages, outside a turn. */
const asPerson = <T>(act: () => T): T =>
	runInCall(inStep(callerAt({ principal: undefined, held: Object.values(WEB_PLAYWRIGHT_ACTIONS) }), { seqPath: "0.1", reportsAt: undefined, servedAt: [own] }), act);
/** Runs `act` in a model's turn that reads at confidential, on the instance that serves the own site. */
const inTurn = <T>(act: () => T): T => inPrivateTurn(act, [own]);

/** Opens `address` in a page of a session of its own, outside a turn, and forgets the requests the other site received for it. */
async function openedAt(address: string): Promise<Page> {
	const options = { options: {}, browserType: "chromium" as const, launchOptions: { headless: true, devtools: false, args: [] }, origins: [], defaultTimeout: 5000 };
	const { openPages } = browserPorts(
		world,
		() => options,
		(pageKey) => pageObserver(world, pageKey, documentReads()),
		() => undefined,
	);
	session = new BrowserSession({ world, openPages, captureVideo: false, relayed: () => false, twin: () => undefined });
	expect(await asPerson(() => goTo(session, address))).toEqual(OK);
	received = [];
	turnsOf = {};
	return await session.page();
}

const element = (selector: string): TStepValue => ({ term: selector, value: selector, domain: DOMAIN_PAGE_LOCATOR, origin: Origin.quoted });
const [DELETES, SENDS] = [NamedActionSchema.parse("Records:delete"), NamedActionSchema.parse("Mail:send")];
const AT = { across: 0.5, down: 0.5 };
/** Each input a step makes in a page, over the page of a form. */
const INPUTS: Record<string, () => Promise<unknown>> = {
	press: () => input.press(session, "Enter"),
	type: () => input.typeText(session, WORDS),
	"enter into a field": () => input.enterInto(session, WORDS, element("#field")),
	"select an option": () => input.selectOption(session, WORDS, element("#choice")),
	click: () => input.click(session, element("#go")),
	"click twice": () => input.click(session, element("#go"), CLICK_MODE.double),
	"click by activation": () => input.click(session, element("#go"), CLICK_MODE.accessibility),
	"click by a way": () => input.clickBy(session, "go", "text"),
	hover: () => input.hoverOver(session, element("#go")),
	wheel: () => input.wheelOver(session, element("#go"), 10, AT),
	drag: () => input.dragOver(session, element("#go"), AT, 5, 5),
	scroll: () => input.scrollUpAScreen(session, element("#go")),
	blur: () => input.blur(session, element("#field")),
	upload: () => input.uploadFile(session, import.meta.filename, element("#file")),
	resize: () => input.resizeWindow(session, 640, 480),
	"hold requests": () => input.routeRequests(session, `**/${WORDS}`, REQUEST_STATE.blocked),
	"accept dialogs": () => input.acceptDialogs(session, () => undefined),
	"add an authenticator": () => virtualAuthenticator(session, new WeakMap(), USER_VERIFICATION_OUTCOME.passes),
	"compare a text in the page": () => browserPages(session, world).checkText(pickLocator([DOMAIN_PAGE_LOCATOR]), "#go", "contains", WORDS),
};

describe("an input of a model's turn that reads above unrestricted", () => {
	it("is refused in a page open at another host, for each step that makes one, and nothing is sent", { timeout: 60_000 }, async () => {
		await openedAt(`${other}/`);
		for (const [name, act] of Object.entries(INPUTS)) await expect(inTurn(act), name).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		expect(received).toEqual([]);
	});

	it("is refused in a page open at a host that the deployment states its operator runs, as the opening of that host's address is, since a page stays held to the instance's own origins", {
		timeout: 30_000,
	}, async () => {
		const stating = <T>(act: () => T): T => inPrivateTurn(act, [own], [new URL(other).host]);
		await openedAt(`${other}/`);
		await expect(stating(() => input.typeText(session, WORDS))).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		await expect(stating(() => goTo(session, `${other}/?${WORDS}`))).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		expect(received).toEqual([]);
	});

	it("is refused in a page of the instance's own that shows a frame of another host", { timeout: 30_000 }, async () => {
		await openedAt(`${own}${FRAMED}`);
		await expect(inTurn(() => input.typeText(session, WORDS))).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
	});

	it("is made in a page of the instance's own, whose own requests are sent", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${own}/`);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await inTurn(() => input.press(session, "Enter"))).toEqual(OK);
		await page.waitForURL(`${own}/got?q=${WORDS}`);
	});

	it("is made in a page at another host outside a turn", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${other}/`);
		expect(await asPerson(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await asPerson(() => input.press(session, "Enter"))).toEqual(OK);
		await page.waitForURL(`${other}/got?q=${WORDS}`);
	});
});

describe("a read of a model's turn that reads above unrestricted", () => {
	it("is made in a page open at another host", { timeout: 30_000 }, async () => {
		await openedAt(`${other}/`);
		await inTurn(() => settle(session));
		expect(await inTurn(() => input.waitFor(session, element("#go")))).toEqual(OK);
		expect(await inTurn(() => readThePage(session, {}))).toMatchObject({ url: `${other}/` });
		expect(await inTurn(() => browserPages(session, world).textOf(pickLocator([DOMAIN_PAGE_LOCATOR]), "#go"))).toBe("go");
	});
});

describe("the requests of a page a model's turn that reads above unrestricted acts on", () => {
	/** Resolves once the browser reports that a request to the other site failed, the page writes that one ended, or one reaches the site. */
	const settledRequest = (page: Page): Promise<unknown> =>
		Promise.race([
			page.context().waitForEvent("requestfailed", { predicate: (request) => request.url().startsWith(other), timeout: 10_000 }),
			page.context().waitForEvent("console", { predicate: (message) => message.text() === ENDED, timeout: 10_000 }),
			vi.waitUntil(() => received.length > 0, { timeout: 10_000 }),
		]);

	it.each(Object.keys(WAYS))("don't reach another host: %s", { timeout: 30_000 }, async (way) => {
		const page = await openedAt(`${own}/?way=${encodeURIComponent(way)}`);
		const settled = settledRequest(page);
		// A click whose request opens another address in the page returns the refusal where the request starts before the click ends.
		await inTurn(() => input.click(session, element("#act"))).catch((refused: unknown) => expect(refused).toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) }));
		await settled;
		expect(received).toEqual([]);
	});

	it("are refused as the step's own where the step opens another host's address in the page", { timeout: 30_000 }, async () => {
		await openedAt(`${own}${LINKED}`);
		await expect(inTurn(() => input.click(session, element("#go")))).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		expect(received).toEqual([]);
	});

	it("are held as the turn opens a page again or moves through its history", { timeout: 30_000 }, async () => {
		await openedAt(`${other}/?before`);
		await expect(inTurn(() => reload(session))).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		expect(received).toEqual([]);
		// The person's next move ends the hold, and with it the history before it.
		for (const address of [`${own}/`, `${other}/?after`, `${own}/`]) expect(await asPerson(() => goTo(session, address))).toEqual(OK);
		received = [];
		await expect(inTurn(() => goBack(session))).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		expect(received).toEqual([]);
	});

	it("are sent again once a call outside such a turn opens an address in the page", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${own}/`);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await asPerson(() => goTo(session, `${other}/`))).toEqual(OK);
		expect(await asPerson(() => input.press(session, "Tab"))).toEqual(OK);
		expect(page.url()).toBe(`${other}/`);
	});

	it.each<{ name: string; before: () => Promise<unknown>; move: () => Promise<unknown> }>([
		{ name: "to a part of the document", before: () => Promise.resolve(), move: () => goTo(session, "#part") },
		{ name: "back within the document", before: () => goTo(session, "#part"), move: () => goBack(session) },
		{ name: "forward within the document", before: async () => [await goTo(session, "#part"), await goBack(session)], move: () => goForward(session) },
	])("stay held as a person moves $name, which still holds what the turn put in it", { timeout: 30_000 }, async ({ before, move }) => {
		const page = await openedAt(`${own}/?way=fetch`);
		await asPerson(before);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await asPerson(move)).toEqual(OK);
		expect(await page.locator("#field").inputValue()).toBe(WORDS);
		const settled = settledRequest(page);
		expect(await asPerson(() => input.click(session, element("#act")))).toEqual(OK);
		await settled;
		expect(received).toEqual([]);
	});

	it("stay held where the address a person asks for opens no document in the page", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${own}/?way=fetch`);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect((await asPerson(() => goTo(session, SAVED))).ok).toBe(false);
		expect(await page.locator("#field").inputValue()).toBe(WORDS);
		const settled = settledRequest(page);
		expect(await asPerson(() => input.click(session, element("#act")))).toEqual(OK);
		await settled;
		expect(received).toEqual([]);
	});

	it("aren't sent from what the turn put in a page a person left, which the tab's history doesn't open again", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${own}/`);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await asPerson(() => goTo(session, `${own}/again`))).toEqual(OK);
		expect(await asPerson(() => goBack(session))).toMatchObject({ ok: false, errorMessage: expect.stringContaining(noPageSaid("back")) });
		expect(page.url()).toBe(`${own}/again`);
	});

	it("state to this instance what the turn opened at, so its routes run them in the turn, and state it no more once the page is let go", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${own}/`);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await inTurn(() => input.press(session, "Enter"))).toEqual(OK);
		await page.waitForURL(`${own}/got?q=${WORDS}`);
		expect(await asPerson(() => goTo(session, `${own}/again`))).toEqual(OK);
		expect(turnsOf).toMatchObject({ [`/got?q=${WORDS}`]: aTurn(Access.confidential), "/again": undefined });
	});

	it.each([
		{
			then: { ceiling: Access.confidential, audience: "urn:group:two" },
			states: { ceiling: Access.confidential },
			name: "no audience, where the turns read confidential records of different ones",
		},
		{ then: { ceiling: Access.unrestricted }, states: { ceiling: Access.confidential, audience: "urn:group:one" }, name: "the first turn's limit, where the second reads less" },
	])("state the limit and the models of every turn that acted on the page: $name", { timeout: 30_000 }, async ({ then, states }) => {
		const page = await openedAt(`${own}/`);
		const inTurnAt = <T>(limit: TReaderLimit, agent: string, act: () => T): T => inTurn(() => runInCall({ ...callOfTest(), turn: { ...limit, agents: [agent] } }, act));
		expect(await inTurnAt({ ceiling: Access.confidential, audience: "urn:group:one" }, TURN_MODEL, () => input.click(session, element("#field")))).toEqual(OK);
		expect(await inTurnAt(then, "example:other", () => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await inTurnAt(then, "example:other", () => input.press(session, "Enter"))).toEqual(OK);
		await page.waitForURL(`${own}/got?q=${WORDS}`);
		expect(turnsOf[`/got?q=${WORDS}`]).toEqual({ ...states, agents: [TURN_MODEL, "example:other"] });
	});

	it.each([
		{ name: "those a statement inside the turn states", before: [], then: [DELETES], states: [DELETES] },
		{ name: "those of a later act of the turn beside an earlier one's", before: [DELETES], then: [SENDS], states: [DELETES, SENDS] },
		{ name: "those of an earlier act, where a later one states none", before: [DELETES], then: [], states: [DELETES] },
	])("state the actions that a person confirms: $name", { timeout: 30_000 }, async ({ before, then, states }) => {
		const page = await openedAt(`${own}/`);
		const inTurnConfirming = (actions: TAction[], act: () => Promise<unknown>) => inTurn(() => (actions.length === 0 ? act() : runConfirming(actions, act)));
		expect(await inTurnConfirming(before, () => input.click(session, element("#field")))).toEqual(OK);
		expect(await inTurnConfirming(then, () => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		expect(await inTurn(() => input.press(session, "Enter"))).toEqual(OK);
		await page.waitForURL(`${own}/got?q=${WORDS}`);
		expect(turnsOf[`/got?q=${WORDS}`]).toEqual({ ...aTurn(Access.confidential), confirming: states });
	});

	it("are held in the page alone, and another tab opens another host", { timeout: 30_000 }, async () => {
		await openedAt(`${own}/`);
		expect(await inTurn(() => input.enterInto(session, WORDS, element("#field")))).toEqual(OK);
		session.newTab();
		expect(await asPerson(() => goTo(session, `${other}/`))).toEqual(OK);
	});

	it("aren't held by a browser without the means, so the turn's act on the page is refused", { timeout: 30_000 }, async () => {
		const page = await openedAt(`${own}/`);
		vi.spyOn(page.context(), "newCDPSession").mockRejectedValue(new Error(WITHOUT_SESSION));
		await expect(inTurn(() => input.enterInto(session, WORDS, element("#field")))).rejects.toMatchObject({ ...turnRefusalFrom(unheldReceiver(WITHOUT_SESSION)) });
		expect(await page.locator("#field").inputValue()).toBe("");
	});
});
