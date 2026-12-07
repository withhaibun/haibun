import { describe, expect, it } from "vitest";
import { availableLayouts, resolveLayout } from "./index-layout.js";

/** A type that threads by a reply edge to its own records, and one without a thread edge. */
const THREADED = { label: "Post", edges: { inReplyTo: { term: "inReplyTo", rel: "inReplyTo", targets: ["Post"], open: false } } };
const FLAT = { label: "Ledger", edges: {} };

describe("the layouts of the index", () => {
	it("shows every type as a table and as cards, and as a thread where it threads", () => {
		expect(availableLayouts(THREADED)).toEqual(["table", "cards", "thread"]);
		expect(availableLayouts(FLAT)).toEqual(["table", "cards"]);
		expect(availableLayouts(undefined), "a text query across every type").toEqual(["table", "cards"]);
	});

	it("resolves the layout an address names, else the one the type opens in, else the table", () => {
		expect(resolveLayout("thread", THREADED)).toEqual({ ok: true, layout: "thread" });
		expect(resolveLayout(null, { ...THREADED, index: { defaultLayout: "thread" } })).toEqual({ ok: true, layout: "thread" });
		expect(resolveLayout(null, FLAT)).toEqual({ ok: true, layout: "table" });
	});

	it("refuses a layout the type doesn't have, naming each layout it shows", () => {
		expect(resolveLayout("thread", FLAT)).toEqual({
			ok: false,
			reason: "The index doesn't show Ledger records as thread. It shows them as table or cards.",
			remedies: ["table", "cards"],
		});
		expect(resolveLayout("thread", undefined)).toEqual({
			ok: false,
			reason: "The index doesn't show these records as thread. It shows them as table or cards.",
			remedies: ["table", "cards"],
		});
	});
});
