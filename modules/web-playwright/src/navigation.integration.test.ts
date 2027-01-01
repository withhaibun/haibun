/** The redirects of a page a step opens, in a browser: a redirect is an opening of its own, held to what bounds the call as the stated address is. */
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { CAVEAT_TYPE, CAVEATED_ACTION, type TOpeningCaveat } from "@haibun/core/lib/domains/caveats.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { caveatRefusal, getDefaultWorld, inPrivateTurn, turnRefusalFrom, underCaveat } from "@haibun/core/lib/test/lib.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";
import type { BrowserSession } from "./pipelines/browser-session.js";
import { PageOpening } from "./pipelines/page-opening.js";
import { goTo } from "./pipelines/navigation.js";

const [WITHIN, AWAY, ARRIVED] = ["/within", "/away", "/arrived"];
let browser: Browser;
const servers: Server[] = [];
beforeAll(async () => {
	browser = await chromium.launch({ headless: true });
}, 30_000);
afterAll(async () => {
	await browser.close();
	await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
});

/** The port of a server that responds to each request with `handle`. */
async function serving(handle: RequestListener): Promise<number> {
	const server = createServer(handle);
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, LOOPBACK_INTERFACE, resolve));
	return (server.address() as AddressInfo).port;
}
const at = (port: number) => `http://${LOOPBACK_INTERFACE}:${port}`;

/** A site that redirects within itself and to another one, and the addresses of the requests the other one received. */
async function twoSites() {
	const received: string[] = [];
	const other = await serving((request, response) => {
		received.push(String(request.url));
		response.end("<p>elsewhere</p>");
	});
	const own = await serving((request, response) => {
		const location = request.url === WITHIN ? ARRIVED : request.url === AWAY ? `${at(other)}/?private-words` : undefined;
		return location === undefined ? response.end("<p>arrived</p>") : response.writeHead(302, { location }).end();
	});
	return { own, other, received };
}

/** Goes to `address` in a page of its own, and returns the step's result and the address the page shows. */
async function going(address: string) {
	const page = await browser.newPage();
	try {
		const session = {
			withPage: (act: (shown: typeof page) => unknown) => Promise.resolve(act(page)),
			opening: new PageOpening(getDefaultWorld(), () => false),
		} as unknown as BrowserSession;
		return { result: await goTo(session, address), shows: page.url() };
	} finally {
		await page.close();
	}
}

describe("a redirect of the page a step opens", () => {
	it("is followed to another host where the call isn't bounded", { timeout: 30_000 }, async () => {
		const { own, other, received } = await twoSites();
		expect(await going(`${at(own)}${AWAY}`)).toMatchObject({ result: OK, shows: `${at(other)}/?private-words` });
		expect(received).toContain("/?private-words");
	});

	it("is refused to another origin in a model's turn that reads above unrestricted, before a request reaches it, and followed within the instance's own", {
		timeout: 30_000,
	}, async () => {
		const { own, received } = await twoSites();
		const inTurn = (path: string) => inPrivateTurn(() => going(`${at(own)}${path}`), [at(own)]);
		expect(await inTurn(WITHIN)).toMatchObject({ result: OK, shows: `${at(own)}${ARRIVED}` });
		await expect(inTurn(AWAY)).rejects.toMatchObject({ ...turnRefusalFrom(LOOPBACK_INTERFACE) });
		expect(received).toEqual([]);
	});

	it("is refused where a caveat of the call doesn't admit where it leads", { timeout: 30_000 }, async () => {
		const { own, other, received } = await twoSites();
		const ownPort: TOpeningCaveat = { type: CAVEAT_TYPE.portRange, from: own, to: own };
		const under = (path: string) => underCaveat(ownPort, [WEB_PLAYWRIGHT_ACTIONS.act], () => going(`${at(own)}${path}`));
		expect(await under(WITHIN)).toMatchObject({ result: OK, shows: `${at(own)}${ARRIVED}` });
		await expect(under(AWAY)).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, ownPort, String(other)));
		expect(received).toEqual([]);
	});
});
