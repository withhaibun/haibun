/** What a turn's calls state in words, and which of its requests states the tokens an agent took. */
import { describe, expect, it } from "vitest";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import type { TCalled } from "@haibun/core/lib/domains/called.js";
import { CLOSED_CONVERSATION } from "../machines/conversation.js";
import { readBack } from "../components/chat-pane.test-fake.js";
import { callSaid, lastCounted, lastRequest } from "./turn-calls.js";

const LOCALE = "en-US";
const request = (agent: string, promptTokens?: number, contextSize?: number): TCalled => ({
	name: "POST /v1/chat/completions",
	ok: true,
	record: { persistedAs: "SeqPath", id: `${agent}-${promptTokens}` },
	performer: { persistedAs: "Kihan", id: agent },
	request: { method: "POST", path: "/v1/chat/completions", shape: "{}", contextSize, promptTokens },
});

describe("a call as a line", () => {
	it("states how it stands, and the tokens a request took of the most it may use where its endpoint states them", () => {
		expect(callSaid(request("a", 9346, 32768), LOCALE)).toBe(`${SYMBOLS.passed.glyph} POST /v1/chat/completions · 9,346 of 32,768 tokens`);
		expect(callSaid(request("a", 9346), LOCALE)).toBe(`${SYMBOLS.passed.glyph} POST /v1/chat/completions · 9,346 tokens`);
		expect(callSaid({ ...request("a"), ok: undefined }, LOCALE)).toBe(`${SYMBOLS.running.glyph} POST /v1/chat/completions`);
		expect(callSaid({ ...request("a"), ok: false }, LOCALE)).toBe(`${SYMBOLS.returnedToCaller.glyph} POST /v1/chat/completions`);
	});
});

describe("the last request", () => {
	it("is the newest an agent sent, and the newest its endpoint counted across the conversation's turns", () => {
		const [first, other, uncounted] = [request("a", 100), request("b", 200), request("a")];
		expect(lastRequest([first, other])).toBe(other);
		expect(lastRequest([first, other], "a")).toBe(first);
		const turns = [[first, other], [uncounted]].map((calls, at) => ({ ...readBack(String(at)), calls, progress: "", delegated: [], refused: [], requested: [], assuming: null }));
		expect(lastCounted({ ...CLOSED_CONVERSATION, turns }, "a")).toBe(first);
	});
});
