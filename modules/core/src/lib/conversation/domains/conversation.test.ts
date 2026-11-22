import { TurnContextSchema } from "./conversation.js";
import { describe, it, expect } from "vitest";

import { anIndividual, aType } from "./context-patterns.js";

describe("the context a turn takes", () => {
	/** A context as the step reads it, from what a page sends or a feature line writes. */
	const read = (context: string) => TurnContextSchema.parse(context);

	it("refuses a reply that doesn't name a session, and a key it does not declare, rather than dropping either", () => {
		expect(() => read('{"patterns":[],"viewLd":[],"inReplyTo":"cmt-ask-0.1.1"}')).toThrow("a reply names the session it replies in");
		expect(() => read('{"patterns":[],"viewLd":[],"sessionSeqPath":"0.1.1"}'), "a key a sender renamed").toThrow(/the page sent sessionSeqPath, which actuality does not read/);
		expect(() => read('{"patterns":'), "text that opens as JSON and isn't").toThrow(/is text that isn't JSON/);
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
