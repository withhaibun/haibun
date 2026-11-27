import { describe, expect, it } from "vitest";
import { exchangeText, parsedRelays, RELAYS_FORMAT, resolveRelays } from "./relay.js";

describe("the relays a config states", () => {
	it("are port=origin (or self[+<offset>]) pairs, each its own port", () => {
		const parsed = parsedRelays("self+10=self, self+11=self+1, 8413=http://127.0.0.1:8403");
		expect(parsed).toEqual({
			result: [
				{ port: "self+10", target: "self" },
				{ port: "self+11", target: "self+1" },
				{ port: "8413", target: "http://127.0.0.1:8403" },
			],
		});
		if ("result" in parsed) {
			expect(resolveRelays(parsed.result, 5555)).toEqual([
				{ port: 5565, target: "http://127.0.0.1:5555" },
				{ port: 5566, target: "http://127.0.0.1:5556" },
				{ port: 8413, target: "http://127.0.0.1:8403" },
			]);
		}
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
