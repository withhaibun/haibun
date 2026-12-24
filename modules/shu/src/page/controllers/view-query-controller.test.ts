// @vitest-environment jsdom
/**
 * The viewQuery store is the single hash-backed source of truth for the query params, so a reload must
 * restore the exact view. These pin the two invariants that guarantee it: (1) object round-trip:
 * parse(serialize(q)) deep-equals q for any valid query; (2) canonical string round-trip:
 * serialize(parse(h)) === h for a canonical hash. Plus fail-fast: a malformed param throws, never
 * silently resets (the code doesn't write `|| default` or `parseInt || 0`).
 */
import { newPage } from "../../test/setup.js";
import { describe, expect, it, beforeEach } from "vitest";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { viewQuery, appAccessLevel, selectAccessLevel } from "./view-query-controller.js";
import { HASH_WRITE } from "./hash-controller.js";
import { ViewQuerySchema, type TViewQuery } from "../domains/view-query.js";
import { parseViewQuery, serializeViewQuery } from "../derivations/view-query.js";
import { canonicalizeArrival } from "../derivations/address.js";

const DEFAULTS: TViewQuery = ViewQuerySchema.parse({});

beforeEach(newPage);

describe("viewQuery serialize/parse", () => {
	it("empty hash yields all defaults, which serialize back to empty", () => {
		expect(parseViewQuery("")).toEqual(DEFAULTS);
		expect(serializeViewQuery(DEFAULTS)).toBe("");
	});

	it("object round-trips: parse(serialize(q)) deep-equals q", () => {
		const queries: TViewQuery[] = [
			{ ...DEFAULTS, label: "Email" },
			{ ...DEFAULTS, label: "Email", q: "INBOX" },
			{ ...DEFAULTS, sort: "dateSent", order: "asc" },
			{ ...DEFAULTS, offset: 40 },
			{ ...DEFAULTS, access: "public" },
			{ ...DEFAULTS, label: "Email", x: 'folder value "INBOX"' },
			{ ...DEFAULTS, x: 'size some xsd:integer[>= "1"^^xsd:integer, <= "9"^^xsd:integer]' },
			{ ...DEFAULTS, label: "Note", layout: "thread" },
			{ ...DEFAULTS, group: "actionStatus" },
			{ label: "Person", q: "ada", sort: "name", group: "city", order: "asc", offset: 10, access: "opened", x: 'city some xsd:string[pattern "lon"]', layout: "cards" },
		];
		for (const q of queries) expect(parseViewQuery(serializeViewQuery(q))).toEqual(q);
	});

	it("canonical string round-trips: serialize(parse(h)) === h (pipe-free params)", () => {
		for (const h of [
			"#?label=Email",
			"#?label=Email&q=INBOX",
			"#?order=asc",
			"#?offset=20",
			"#?access=public",
			"#?label=Email&order=asc&offset=5",
			"#?label=Note&layout=thread",
			"#?label=Action&group=actionStatus",
		]) {
			expect(serializeViewQuery(parseViewQuery(h))).toBe(h);
		}
	});

	it("omits defaults from the canonical hash", () => {
		expect(serializeViewQuery({ ...DEFAULTS, order: "desc", offset: 0, access: "all" })).toBe("");
		expect(serializeViewQuery({ ...DEFAULTS, access: "private" }), "a narrowing is not a default, so it is written").toBe("#?access=private");
		expect(serializeViewQuery({ ...DEFAULTS, label: "Email", order: "desc" })).toBe("#?label=Email");
	});

	it("fail-fast: a malformed param throws rather than silently resetting", () => {
		expect(() => parseViewQuery("#?order=sideways")).toThrow();
		expect(() => parseViewQuery("#?offset=abc")).toThrow();
		expect(() => parseViewQuery("#?offset=-3")).toThrow();
		expect(() => parseViewQuery("#?access=root")).toThrow();
		expect(() => parseViewQuery("#?layout=grid")).toThrow();
	});
});

describe("the level a reader chose survives a reload", () => {
	// A reload reads the level from the hash, and what the hash omits it reads back as the level at which a reader opens.
	// Written for one level and read back as another, a deliberate narrowing was replaced by every level on reload.
	it.each(["private", "public", "opened", "all"])("round-trips %s", (access) => {
		const parsed = parseViewQuery(serializeViewQuery(ViewQuerySchema.parse({ access })));
		expect(parsed.access).toBe(access);
	});

	it("reads an absent level as the one at which appAccessLevel opens, so the two match", () => {
		expect(parseViewQuery("").access).toBe(appAccessLevel());
	});
});

describe("viewQuery store", () => {
	it("hydrate(hash) loads the signals; current reflects it", () => {
		viewQuery.hydrate("#?label=Email&q=INBOX&offset=20&order=asc");
		expect(viewQuery.current).toEqual({ ...DEFAULTS, label: "Email", q: "INBOX", offset: 20, order: "asc" });
		viewQuery.hydrate("");
		expect(viewQuery.current).toEqual(DEFAULTS);
	});

	it("keeps the live query when an open= fragment arrives (a document's view link doesn't name a query state)", () => {
		const live = "#?label=File&sort=dateModified&col=shu-monitor-column";
		viewQuery.hydrate(live);
		expect(viewQuery.current.label).toBe("File");
		// The link's fragment carries only the pane request; view-hash canonicalizes it against the live
		// address at its ingress, so what hydrate reads keeps label and sort, assigning from the raw
		// fragment would drop them, and every SSE retrigger would then re-issue a query the server
		// rejects (one 422 per event).
		viewQuery.hydrate(canonicalizeArrival("#?open=shu-polymorphic-graph-view", live));
		expect(viewQuery.current.label).toBe("File");
		expect(viewQuery.current.sort).toBe("dateModified");
	});

	it("set() validates, applies, and round-trips through the live hash", () => {
		viewQuery.hydrate("");
		viewQuery.set({ label: "Email", q: "widgets" }, HASH_WRITE.replacement);
		expect(viewQuery.current.label).toBe("Email");
		expect(viewQuery.current.q).toBe("widgets");
		// What set() wrote must hydrate back to the same query.
		expect(parseViewQuery(serializeViewQuery(viewQuery.current))).toEqual(viewQuery.current);
		expect(() => viewQuery.set({ offset: -1 }, HASH_WRITE.replacement)).toThrow();
	});

	it("keeps the level a reader chose where no view has read the address into the store", () => {
		viewQuery.hydrate("");
		viewQuery.set({ offset: 40 }, HASH_WRITE.replacement);
		selectAccessLevel(Access.private);
		viewQuery.set({ q: "widgets" }, HASH_WRITE.replacement);
		expect([viewQuery.current.access, viewQuery.current.offset, viewQuery.current.q], "read from its first page").toEqual([Access.private, 0, "widgets"]);
		selectAccessLevel(AccessQuery.all);
		expect(appAccessLevel()).toBe(AccessQuery.all);
	});
});
