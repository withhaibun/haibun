import { afterEach, describe, expect, it, vi } from "vitest";
import { NamedActionSchema } from "@haibun/core/lib/domains/actions.js";
import { apartRefusal, runConfirming } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { caveatRefusal, inPrivateTurn, LOOPBACK_CAVEAT, turnRefusalFrom, underCaveat } from "@haibun/core/lib/test/lib.js";
import { unboundRoute } from "@haibun/core/lib/transport/domains/turn-header.js";
import { fetchInPage, PAGE_FETCH_BODY_BYTES, responseBodyTooLarge } from "./page-fetch.js";

const request = { endpoint: "http://localhost:9/body", method: "GET", headers: {}, postData: undefined };
/** Replaces the global fetch with one that returns `response` for each request. */
const answering = (response: Response) => vi.stubGlobal("fetch", () => Promise.resolve(response));
/** The most a piece of the streamed body holds, which a test shares among its pieces. */
const PIECE_BYTES = PAGE_FETCH_BODY_BYTES / 4;

afterEach(() => vi.unstubAllGlobals());

describe("a request step's address", () => {
	it("is refused where a host caveat of its call doesn't admit it, without stating the user or the password the address holds", async () => {
		const requesting = () => fetchInPage({ ...request, endpoint: "http://reader:held-password@localhost:9/body" });
		const refusal: unknown = await underCaveat(LOOPBACK_CAVEAT, [], requesting).catch((err: unknown) => err);
		expect(refusal).toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, "localhost:9"));
		expect(String(refusal)).not.toContain("held-password");
	});

	it("is refused in a model's turn that reads above unrestricted, before a request that holds what the turn read is sent", async () => {
		const sent = vi.fn(() => Promise.resolve(new Response("reached")));
		vi.stubGlobal("fetch", sent);
		await expect(inPrivateTurn(() => fetchInPage({ ...request, endpoint: "http://localhost:9/?private-words" }))).rejects.toMatchObject({ ...turnRefusalFrom("localhost") });
		expect(sent).not.toHaveBeenCalled();
		expect((await inPrivateTurn(() => fetchInPage(request), ["http://localhost:9"])).captured.text, "a request to this instance's own origin").toBe("reached");
	});

	it("is refused in such a turn at this instance's own origin where the request acts, since the route's handler acts outside the turn", async () => {
		const sent = vi.fn(() => Promise.resolve(new Response("reached")));
		vi.stubGlobal("fetch", sent);
		const acting = { ...request, method: "post", postData: "private-words" };
		await expect(inPrivateTurn(() => fetchInPage(acting), ["http://localhost:9"])).rejects.toMatchObject({ ...turnRefusalFrom(unboundRoute("POST", "/body")) });
		expect(sent).not.toHaveBeenCalled();
		expect((await fetchInPage(acting)).captured.text, "outside a turn").toBe("reached");
	});

	it("is sent in such a turn, where the request acts too, to a host and port that the deployment states its operator runs, and is refused another port of that host", async () => {
		const sent = vi.fn(() => Promise.resolve(new Response("reached")));
		vi.stubGlobal("fetch", sent);
		const acting = (endpoint: string) => inPrivateTurn(() => fetchInPage({ ...request, endpoint, method: "post", postData: "private-words" }), [], ["localhost:9"]);
		await expect(acting("http://localhost:10/body")).rejects.toMatchObject({ ...turnRefusalFrom("localhost") });
		expect(sent).not.toHaveBeenCalled();
		expect((await acting(request.endpoint)).captured.text).toBe("reached");
	});

	it("is refused where its statement states a person confirms an action and the request acts, since the request doesn't state that action", async () => {
		const sent = vi.fn(() => Promise.resolve(new Response("reached")));
		vi.stubGlobal("fetch", sent);
		const confirmed = NamedActionSchema.parse("Records:delete");
		const ruled = (method: string) => runConfirming([confirmed], async () => await fetchInPage({ ...request, method }));
		await expect(ruled("post")).rejects.toThrow(apartRefusal(unboundRoute("POST", "/body"), [confirmed]));
		expect(sent).not.toHaveBeenCalled();
		expect((await ruled("get")).captured.text, "a request that reads").toBe("reached");
	});
});

describe("a request step's response body", () => {
	it("is read whole where it is within the limit, as text", async () => {
		answering(new Response("hello", { headers: { "content-type": "text/plain" } }));
		expect((await fetchInPage(request)).captured.text).toBe("hello");
	});

	it("is refused where its stated length passes the limit, before a piece is read", async () => {
		answering(new Response("", { headers: { "content-length": String(PAGE_FETCH_BODY_BYTES + 1) } }));
		await expect(fetchInPage(request)).rejects.toThrow(responseBodyTooLarge(PAGE_FETCH_BODY_BYTES));
	});

	it("is refused where its pieces pass the limit without a stated length", async () => {
		const piece = new Uint8Array(PIECE_BYTES);
		let sent = 0;
		const body = new ReadableStream<Uint8Array>(
			{
				pull: (controller) => {
					controller.enqueue(piece);
					if (++sent > 8) controller.close();
				},
			},
			{ highWaterMark: 0 },
		);
		answering(new Response(body));
		await expect(fetchInPage(request)).rejects.toThrow(responseBodyTooLarge(PAGE_FETCH_BODY_BYTES));
		expect(sent, "the read ended at the first piece past the limit").toBe(5);
	});
});
