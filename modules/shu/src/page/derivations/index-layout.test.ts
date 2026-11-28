import { describe, expect, it } from "vitest";
import { INDEX_LAYOUTS } from "@haibun/core/lib/domains/resources.js";
import { availableLayouts, resolveLayout } from "./index-layout.js";

/** A type that threads by a reply edge to its own records, and one without a thread edge. */
const THREADED = { label: "Post", edges: { inReplyTo: { term: "inReplyTo", rel: "inReplyTo", targets: ["Post"] } } };
const FLAT = { label: "Ledger", edges: {} };

describe("the layouts of the index", () => {
	it("shows every type as a table and as cards, and as a thread where it threads, of the layouts the page renders", () => {
		expect(availableLayouts(THREADED, INDEX_LAYOUTS)).toEqual(["table", "cards", "thread"]);
		expect(availableLayouts(FLAT, INDEX_LAYOUTS)).toEqual(["table", "cards"]);
		expect(availableLayouts(undefined, INDEX_LAYOUTS), "a text query across every type").toEqual(["table", "cards"]);
		expect(availableLayouts(THREADED, ["table"]), "a layout the page doesn't render isn't offered").toEqual(["table"]);
	});

	it("resolves the layout an address names, else the one the type opens in, else the table", () => {
		expect(resolveLayout("thread", THREADED, INDEX_LAYOUTS)).toEqual({ ok: true, layout: "thread" });
		expect(resolveLayout(null, { ...THREADED, index: { defaultLayout: "thread" } }, INDEX_LAYOUTS)).toEqual({ ok: true, layout: "thread" });
		expect(resolveLayout(null, FLAT, INDEX_LAYOUTS)).toEqual({ ok: true, layout: "table" });
	});

	it("refuses a layout the type doesn't have, or the page doesn't render, naming each layout it shows", () => {
		expect(resolveLayout("thread", FLAT, INDEX_LAYOUTS)).toEqual({
			ok: false,
			reason: "The index doesn't show Ledger records as thread. It shows them as table or cards.",
			remedies: ["table", "cards"],
		});
		expect(resolveLayout("cards", undefined, ["table"])).toEqual({
			ok: false,
			reason: "The index doesn't show these records as cards. It shows them as table.",
			remedies: ["table"],
		});
	});
});
