import { afterEach, describe, expect, it, vi } from "vitest";
import { listenHttpOn, type THttpHandler, type THttpListener } from "@haibun/core/lib/adapters/listen.js";
import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import {
	caveatRefusal,
	ELSEWHERE,
	ELSEWHERE_AT,
	ELSEWHERE_URL,
	inPrivateTurn,
	LOOPBACK_CAVEAT,
	turnRefusalFrom,
	underCaveat,
	unlistedHostRefusal,
	withReadsHosts,
} from "@haibun/core/lib/test/lib.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { actionRefuted, actionUnresponsive } from "@haibun/core/lib/domains/util.js";
import { ASKS_TO_SIGN_IN, CHECK_ITS_PROXY, SET_BASIC_AUTH, SIGN_IN_CHECK_MS, unsignedRequest, signInRequired } from "./auth.js";

describe("the check that an address asks its visitors to sign in", () => {
	const listening: THttpListener[] = [];
	afterEach(async () => {
		vi.restoreAllMocks();
		await Promise.all(listening.splice(0).map(({ close }) => close()));
	});
	/** The address of a server that responds to each request with `handle`. */
	const served = async (handle: THttpHandler): Promise<string> => {
		const listener = await listenHttpOn("a test's site", 0, LOOPBACK_INTERFACE, handle);
		listening.push(listener);
		return `http://${LOOPBACK_INTERFACE}:${listener.port}/`;
	};
	const check = (address: string) => () => signInRequired(address, unsignedRequest);

	it("is refused for an address a host caveat of its call doesn't admit, as that caveat's refusal", async () => {
		await expect(underCaveat(LOOPBACK_CAVEAT, [], check(ELSEWHERE_URL))).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, ELSEWHERE_AT));
	});

	it("is refused in a model's turn that reads above unrestricted, since the model wrote the address it requests", async () => {
		await expect(inPrivateTurn(check(`${ELSEWHERE_URL}?private-words`))).rejects.toMatchObject({ ...turnRefusalFrom(ELSEWHERE) });
	});

	it("is refused for a host the config doesn't name, as the gate's refusal", async () => {
		await expect(withReadsHosts([], check(ELSEWHERE_URL))).rejects.toMatchObject(unlistedHostRefusal(ELSEWHERE_URL));
	});

	it("states what to change where nothing responds, or the address responds without asking for a sign-in", async () => {
		expect(await check("http://127.0.0.1:1/")()).toMatchObject({ ...actionUnresponsive(""), errorMessage: expect.stringContaining(CHECK_ITS_PROXY) });
		expect(await check(await served((_request, response) => response.writeHead(200).end("a page")))()).toMatchObject({
			...actionRefuted(""),
			errorMessage: expect.stringContaining(SET_BASIC_AUTH),
		});
		expect(await check(await served((_request, response) => response.writeHead(ASKS_TO_SIGN_IN).end()))()).toEqual(OK);
	});

	it("ends the response's connection once its status is read, where its body goes on", async () => {
		let closed: () => void = () => undefined;
		const ended = new Promise<void>((resolve) => {
			closed = resolve;
		});
		const address = await served((_request, response) => void response.writeHead(ASKS_TO_SIGN_IN).on("close", closed).write("a body that goes on"));
		expect(await check(address)()).toEqual(OK);
		await ended;
	});

	it("is unknown where the address accepts the request and doesn't respond within the check's time limit", async () => {
		const limits: number[] = [];
		const withinOneTick = AbortSignal.timeout(0);
		vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => (limits.push(ms), withinOneTick));
		expect(await check(await served(() => undefined))()).toMatchObject({ ...actionUnresponsive(""), errorMessage: expect.stringContaining(CHECK_ITS_PROXY) });
		expect(limits).toEqual([SIGN_IN_CHECK_MS]);
	});
});
