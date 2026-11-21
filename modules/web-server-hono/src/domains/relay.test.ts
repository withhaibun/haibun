import { describe, expect, it } from "vitest";
import { exchangeText, parsedRelays, RELAYS_FORMAT } from "./relay.js";

describe("the relays a config states", () => {
	it("are port=origin pairs, each its own port", () => {
		expect(parsedRelays("8411=http://127.0.0.1:8401, 8412=http://127.0.0.1:8402")).toEqual({
			result: [
				{ port: 8411, target: "http://127.0.0.1:8401" },
				{ port: 8412, target: "http://127.0.0.1:8402" },
			],
		});
	});

	it("are refused where a pair isn't a port and an origin, or two pairs state one port", () => {
		for (const text of ["8411", "x=http://127.0.0.1:8401", "8411=not an origin", "8411=http://a=b"])
			expect(parsedRelays(text), text).toEqual({ parseError: expect.stringContaining(RELAYS_FORMAT) });
		expect(parsedRelays("8411=http://127.0.0.1:8401,8411=http://127.0.0.1:8402")).toEqual({ parseError: expect.stringContaining("state a port twice") });
	});
});

describe("an exchange's text", () => {
	it("holds each part of the exchange, so a value anywhere in it reads in one field", () => {
		const text = exchangeText({
			relay: "http://127.0.0.1:8411",
			method: "POST",
			path: "/inbox",
			requestHeaders: { signature: "in-header" },
			requestBody: "in-request",
			status: 202,
			responseHeaders: { "x-held": "in-response-header" },
			responseBody: "in-response",
			at: 1,
		});
		for (const part of ["POST http://127.0.0.1:8411/inbox", "signature: in-header", "in-request", "202", "x-held: in-response-header", "in-response"]) expect(text).toContain(part);
	});
});
