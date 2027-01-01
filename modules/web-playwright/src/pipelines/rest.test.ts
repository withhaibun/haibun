/** A response's JSON members as the `show JSON response of` step lists them. */
import { describe, expect, it } from "vitest";
import { Origin, VERDICT, verdictOf } from "@haibun/core/lib/domains/protocol.js";
import { refusalError, requestRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TFeatureStep } from "@haibun/core/lib/astepper.js";
import { inPrivateTurn, turnRefusalFrom } from "@haibun/core/lib/test/lib.js";
import type { BrowserSession } from "./browser-session.js";
import { AUTHORIZATION, jsonResponse, LATER_REQUESTS, NOT_A_LIST_OF_MEMBERS, request, setApiUserAgent, setExtraHTTPHeaders, type TRestContext } from "./rest.js";

const response = { status: 200, statusText: "OK", headers: {}, url: "http://localhost/items", text: "", json: [{ name: "ant" }, { name: "bee" }, { name: "anchor" }] };
const value = (json: unknown) => ({ term: "response", domain: "json", value: json, origin: Origin.var });

describe("the members of a JSON response", () => {
	it("are a counted list", async () => {
		expect(await jsonResponse(value(response.json))).toEqual({ ok: true, products: { members: response.json, total: 3, saturated: false } });
	});

	it("are refused where the response's body isn't a JSON list", async () => {
		expect(await jsonResponse(value({ name: "ant" }))).toMatchObject({ ok: false, errorMessage: expect.stringContaining(NOT_A_LIST_OF_MEMBERS) });
	});
});

describe("a request the capability's caveat refuses", () => {
	// X-DECISION: the refusal ends the request before a response arrives, as an endpoint that doesn't respond does, so its verdict is unknown wherever the step runs, and a host sends the same verdict.
	it("is unknown, not refuted, so a host that runs it states the same verdict", async () => {
		const refusal = {
			refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.hostCaveat, stated: "localhost:80", held: "127.0.0.1" },
			remedy: requestRemedy(CAVEATED_ACTION.egress),
		};
		const context = { session: {}, world: {}, fetch: () => Promise.reject(refusalError(refusal)) } as unknown as TRestContext;
		const result = await request(context, { seqPath: [0] } as unknown as TFeatureStep, "http://localhost/", "GET");
		expect(result.ok).toBe(false);
		expect(verdictOf(result)).toBe(VERDICT.unknown);
		expect(result, "the refusal's cause and remedy").toMatchObject(refusal);
	});
});

describe("a header a step sets for later requests", () => {
	const session = () => ({ extraHTTPHeaders: {}, apiUserAgent: undefined, tab: 0, hasPage: () => false }) as unknown as BrowserSession;
	const WORDS = "private-words";

	it("is refused in a model's turn that reads above unrestricted, since a later call's request to any host carries it", async () => {
		const held = session();
		await expect(inPrivateTurn(async () => setApiUserAgent(held, WORDS))).rejects.toMatchObject({ ...turnRefusalFrom(LATER_REQUESTS) });
		await expect(inPrivateTurn(() => setExtraHTTPHeaders(held, { [AUTHORIZATION]: WORDS }))).rejects.toMatchObject({ ...turnRefusalFrom(LATER_REQUESTS) });
		expect([held.apiUserAgent, held.extraHTTPHeaders]).toEqual([undefined, {}]);
	});

	it("is set outside a turn, and removed in one", async () => {
		const held = session();
		setApiUserAgent(held, WORDS);
		await setExtraHTTPHeaders(held, { [AUTHORIZATION]: WORDS });
		expect([held.apiUserAgent, held.extraHTTPHeaders]).toEqual([WORDS, { [AUTHORIZATION]: WORDS }]);
		await inPrivateTurn(() => setExtraHTTPHeaders(held, {}));
		expect(held.extraHTTPHeaders).toEqual({});
	});
});
