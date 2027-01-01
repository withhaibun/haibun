import { REPLY_WITHOUT_SESSION, StatedGrantsSchema, TurnContextSchema, unreadKeysSaid } from "./conversation.js";
import { describe, it, expect } from "vitest";

import { anIndividual, aType } from "./context-patterns.js";
import { TRACE_SEQ_PATH } from "../../domains/protocol.js";
import { NOT_JSON_TEXT_SAID } from "../../domains/json-text.js";

describe("the context a turn takes", () => {
	/** A context as the step reads it, from what a page sends or a feature line writes. */
	const read = (context: string) => TurnContextSchema.parse(context);

	it("refuses a reply that doesn't name a session, and a key it does not declare, rather than dropping either", () => {
		expect(() => read('{"patterns":[],"viewLd":[],"inReplyTo":"cmt-ask-0.1.1"}')).toThrow(REPLY_WITHOUT_SESSION);
		expect(() => read('{"patterns":[],"viewLd":[],"sessionSeqPath":"0.1.1"}'), "a key a sender renamed").toThrow(unreadKeysSaid("sessionSeqPath"));
		expect(() => read('{"patterns":'), "text that opens as JSON and isn't").toThrow(NOT_JSON_TEXT_SAID);
	});

	it("reads an envelope already read as it is, as a call's input is read again where the step runs", () => {
		const envelope = read('{"patterns":[{"kind":"individual","persistedAs":"TestRun","id":"one"}],"viewLd":[],"maxToolCalls":3}');
		expect(TurnContextSchema.parse(envelope)).toEqual(envelope);
	});

	it("takes the envelope when it is given one", () => {
		const envelope = read('{"patterns":[{"kind":"individual","persistedAs":"TestRun","id":"one"}],"viewLd":[],"maxToolCalls":3}');
		expect(envelope.patterns).toEqual([anIndividual("TestRun", "one")]);
		expect(envelope.maxToolCalls).toBe(3);
	});

	it("takes record types named on a feature line, which cannot write JSON", () => {
		expect(read("TestRun, Principal").patterns).toEqual([aType("TestRun"), aType("Principal")]);
	});

	it("carries only its prompt when the context is empty, written either way", () => {
		expect(read("").patterns).toEqual([]);
		expect(read('""').patterns, "a feature line writes an empty argument as a quoted empty string").toEqual([]);
	});

	it("takes a quoted type name, which is how a feature line writes one", () => {
		expect(read('"TestRun"').patterns).toEqual([aType("TestRun")]);
	});
});

describe("the grants a line states", () => {
	const SIGNED = { id: "urn:zcap:one", proof: { type: "DataIntegrityProof" } };

	it("are a list of signed documents, or the one a step returned as it was signed, and never none", () => {
		expect(StatedGrantsSchema.parse([SIGNED, SIGNED])).toEqual([SIGNED, SIGNED]);
		expect(StatedGrantsSchema.parse(JSON.stringify({ ...SIGNED, [TRACE_SEQ_PATH]: [1, 2] })), "the trace isn't part of what was signed").toEqual([SIGNED]);
		expect(StatedGrantsSchema.safeParse([]).success).toBe(false);
	});
});
