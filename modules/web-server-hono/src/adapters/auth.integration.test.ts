import { afterEach, describe, expect, it } from "vitest";
import { listenHttpOn, type THttpHandler, type THttpListener } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { caveatRefusal, ELSEWHERE_AT, ELSEWHERE_URL, LOOPBACK_CAVEAT, underCaveat, unlistedHostRefusal, withReadsHosts } from "@haibun/core/lib/test/lib.js";
import { ASKS_TO_SIGN_IN, CHECK_ITS_PROXY, SET_BASIC_AUTH, unsignedRequest, whyNotSignedInOnly } from "./auth.js";

describe("the check that an address asks its visitors to sign in", () => {
	const listening: THttpListener[] = [];
	afterEach(() => Promise.all(listening.splice(0).map(({ close }) => close())));
	/** The address of a server that responds to each request with `handle`. */
	const served = async (handle: THttpHandler): Promise<string> => {
		const listener = await listenHttpOn("a test's site", 0, LOOPBACK_INTERFACE, handle);
		listening.push(listener);
		return `http://${LOOPBACK_INTERFACE}:${listener.port}/`;
	};
	const check = (address: string) => () => whyNotSignedInOnly(address, unsignedRequest);

	it("is refused for an address a host caveat of its call doesn't admit, as that caveat's refusal", async () => {
		await expect(underCaveat(LOOPBACK_CAVEAT, [], check(ELSEWHERE_URL))).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, ELSEWHERE_AT));
	});

	it("is refused for a host the config doesn't name, as the gate's refusal", async () => {
		await expect(withReadsHosts([], check(ELSEWHERE_URL))).rejects.toMatchObject(unlistedHostRefusal(ELSEWHERE_URL));
	});

	it("states what to change where nothing responds, or the address responds without asking for a sign-in", async () => {
		expect(await check("http://127.0.0.1:1/")()).toContain(CHECK_ITS_PROXY);
		expect(await check(await served((_request, response) => response.writeHead(200).end("a page")))()).toContain(SET_BASIC_AUTH);
		expect(await check(await served((_request, response) => response.writeHead(ASKS_TO_SIGN_IN).end()))()).toBeUndefined();
	});
});
