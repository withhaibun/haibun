/** A response's JSON members as the `show JSON response of` step lists them. */
import { describe, expect, it } from "vitest";
import { Origin, VERDICT, verdictOf } from "@haibun/core/lib/domains/protocol.js";
import { authorityRefusal, RefusedCall } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TFeatureStep } from "@haibun/core/lib/astepper.js";
import { jsonResponse, request, type TRestContext } from "./rest.js";

const response = { status: 200, statusText: "OK", headers: {}, url: "http://localhost/items", text: "", json: [{ name: "ant" }, { name: "bee" }, { name: "anchor" }] };
const value = (json: unknown) => ({ term: "response", domain: "json", value: json, origin: Origin.var });

describe("the members of a JSON response", () => {
	it("are a counted list", async () => {
		expect(await jsonResponse(value(response.json))).toEqual({ ok: true, products: { members: response.json, total: 3, saturated: false } });
	});

	it("are refused where the response's body isn't a JSON list", async () => {
		expect(await jsonResponse(value({ name: "ant" }))).toMatchObject({ ok: false, errorMessage: expect.stringContaining("the response isn\'t a JSON list of members") });
	});
});

describe("a request the capability's caveat refuses", () => {
	// X-DECISION: the refusal ends the request before a response arrives, as an endpoint that doesn't respond does, so its verdict is unknown wherever the step runs, and a host sends the same verdict.
	it("is unknown, not refuted, so a host that runs it states the same verdict", async () => {
		const refused = new RefusedCall(authorityRefusal("the request GET http://localhost/ is refused by the capability's HostCaveat"));
		const context = { session: {}, world: {}, fetch: () => Promise.reject(refused) } as unknown as TRestContext;
		const result = await request(context, { seqPath: [0] } as unknown as TFeatureStep, "http://localhost/", "GET");
		expect(result.ok).toBe(false);
		expect(verdictOf(result)).toBe(VERDICT.unknown);
	});
});
