// @vitest-environment jsdom
/**
 * Arrival canonicalization: `open=` is the ADDITIVE link form a static document uses: it cannot
 * carry the live state, so it merges into the last canonical hash instead of replacing it. These
 * pin the merge (state kept, panes added, last named pane active) and its edges (flag suffix on
 * the active id, the boot self-base, non-open passthrough).
 */
import { describe, expect, it } from "vitest";
import { canonicalizeArrival, hashParams, panesLast } from "../derivations/address.js";
import { HASH_WRITE, hashParam, mergeHashParams, onHashChanged, pageAddress, changeHash } from "../controllers/hash-controller.js";
import { carryAnActuality, serveThePage } from "../../test/setup.js";
import { emptyHashParamRefusal } from "./page-hash.js";
import { SHU_TAG } from "../../domains/elements.js";

describe("canonicalizeArrival", () => {
	const base = "#?label=File&sort=dateModified&col=shu-monitor-column&active=shu-monitor-column";

	it("a hash without open= is already canonical and passes through untouched", () => {
		expect(canonicalizeArrival(base, "")).toBe(base);
		expect(canonicalizeArrival("", base)).toBe("");
	});

	it("merges open= panes into the base, keeping its state and activating the linked view", () => {
		const p = hashParams(canonicalizeArrival("#?open=shu-polymorphic-graph-view", base));
		expect(p.get("label")).toBe("File");
		expect(p.get("sort")).toBe("dateModified");
		expect(p.getAll("col")).toEqual([SHU_TAG.MONITOR_COLUMN, SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
		expect(p.get("active")).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		expect(p.get("open")).toBeNull();
	});

	it("several open= entries all become col= entries; the last one is active, its flag suffix stripped", () => {
		const p = hashParams(canonicalizeArrival("#?open=shu-polymorphic-graph-view&open=shu-document-column~min", ""));
		expect(p.getAll("col")).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "shu-document-column~min"]);
		expect(p.get("active")).toBe(SHU_TAG.DOCUMENT_COLUMN);
	});

	it("names the pane an entry that docks it opens as the active pane, whatever the order of its endings", () => {
		for (const entry of ["shu-document-column~dock~min", "shu-document-column~min~dock"]) {
			expect(hashParams(canonicalizeArrival(`#?open=${entry}`, "")).get("active"), entry).toBe(SHU_TAG.DOCUMENT_COLUMN);
		}
	});

	it("at boot the arrival is its own merge base: open= converts without duplicating itself", () => {
		const boot = "#?label=File&open=shu-polymorphic-graph-view";
		const p = hashParams(canonicalizeArrival(boot, boot));
		expect(p.get("label")).toBe("File");
		expect(p.getAll("col")).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
		expect(p.get("open")).toBeNull();
	});
});

describe("panesLast", () => {
	it("ends an address with its columns and then its active pane, keeping the order of every other parameter", () => {
		const params = new URLSearchParams("active=query&label=Note&col=a&sort=author&col=b&layout=cards");
		expect(panesLast(params).toString()).toBe("label=Note&sort=author&layout=cards&col=a&col=b&active=query");
	});
});

describe("pageAddress", () => {
	it("is the page address without its fragment when a server serves it, and empty when the page carries its own run", () => {
		serveThePage();
		expect(pageAddress()).toBe(location.origin + location.pathname + location.search);
		carryAnActuality();
		expect(pageAddress(), "a record of actuality doesn't have an address a site serves").toBeUndefined();
		serveThePage();
	});
});

describe("params a view writes into the hash", () => {
	it("keeps every parameter the merge doesn't name, and an undefined value removes one", () => {
		changeHash("#?label=File&u-goal=vc", HASH_WRITE.replacement);
		mergeHashParams({ "u-waypoint": "VC issued" }, HASH_WRITE.replacement);
		expect(hashParam("label"), "the rest of the view state is untouched").toBe("File");
		expect(hashParam("u-waypoint")).toBe("VC issued");
		mergeHashParams({ "u-goal": undefined, "u-waypoint": undefined }, HASH_WRITE.replacement);
		expect(hashParam("u-goal")).toBeUndefined();
		expect(hashParam("label"), "and removing a deep link is not a reset").toBe("File");
		expect(() => mergeHashParams({ "u-goal": "" }, HASH_WRITE.replacement), "an empty value is refused, since the hash doesn't distinguish it from a removed one").toThrow(
			emptyHashParamRefusal("u-goal"),
		);
	});

	it("calls each view that follows it, since a write through the history doesn't raise an event", () => {
		changeHash("#?", HASH_WRITE.replacement);
		let announced = 0;
		const heard = onHashChanged(() => announced++);
		mergeHashParams({ "u-goal": "vc" }, HASH_WRITE.replacement);
		expect(announced).toBe(1);
		mergeHashParams({ "u-goal": "vc" }, HASH_WRITE.replacement);
		expect(announced, "writing what is already there doesn't announce a change").toBe(1);
		changeHash("#?u-goal=second", HASH_WRITE.replacement);
		expect(announced, "a write of the whole hash calls them too").toBe(2);
		heard();
		mergeHashParams({ "u-goal": "other" }, HASH_WRITE.replacement);
		expect(announced, "and a view that stopped following it isn't called").toBe(2);
	});

	it("round-trips in a record of a run, where the page doesn't have an address to write to", () => {
		carryAnActuality();
		changeHash("#?", HASH_WRITE.replacement);
		let announced = 0;
		const heard = onHashChanged(() => announced++);
		mergeHashParams({ "u-goal": "vc" }, HASH_WRITE.replacement);
		expect(hashParam("u-goal"), "the report keeps its own view state").toBe("vc");
		expect(announced, "and its views are called for the deep link as well").toBe(1);
		heard();
		serveThePage();
	});
});

/** Waits for the next task, in which the navigation of the task before has closed its entry. */
const nextTask = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("the history entries a write of the hash makes", () => {
	it("adds an entry for a navigation and rewrites the current entry for a replacement", async () => {
		changeHash("#?", HASH_WRITE.replacement);
		await nextTask();
		const opened = history.length;
		changeHash("#?layout=cards", HASH_WRITE.navigation);
		expect(history.length).toBe(opened + 1);
		await nextTask();
		mergeHashParams({ q: "invoice" }, HASH_WRITE.replacement);
		expect(history.length, "a replacement keeps the entry count").toBe(opened + 1);
		expect(hashParam("q")).toBe("invoice");
	});

	it("adds one entry for the navigations of one task", async () => {
		await nextTask();
		const opened = history.length;
		changeHash("#?layout=table", HASH_WRITE.navigation);
		mergeHashParams({ col: SHU_TAG.MONITOR_COLUMN }, HASH_WRITE.navigation);
		expect(history.length, "the second navigation replaces the entry the first added").toBe(opened + 1);
		await nextTask();
		mergeHashParams({ active: SHU_TAG.MONITOR_COLUMN }, HASH_WRITE.navigation);
		expect(history.length, "a navigation of a later task adds its own entry").toBe(opened + 2);
	});

	it("doesn't write the history of a page that carries a record of actuality", async () => {
		carryAnActuality();
		await nextTask();
		const opened = history.length;
		changeHash("#?layout=thread", HASH_WRITE.navigation);
		expect(history.length).toBe(opened);
		serveThePage();
	});
});

/** The copy of this module another bundle on the page loads, as the graph view's bundle loads its own beside the app's. */
const BUNDLE_COPY = "../controllers/hash-controller.js?bundle=graph-view";
const anotherBundle = (): Promise<typeof import("../controllers/hash-controller.js")> => import(/* @vite-ignore */ BUNDLE_COPY);

describe("the page's hash, across its bundles", () => {
	it("reaches a view in another bundle, which reads the same hash and is called once for an arrival", async () => {
		const other = await anotherBundle();
		changeHash("#?", HASH_WRITE.replacement);
		let heard = 0;
		const stop = other.onHashChanged(() => heard++);
		mergeHashParams({ "u-goal": "vc" }, HASH_WRITE.replacement);
		expect(heard, "a hash one bundle writes reaches a view in the other").toBe(1);
		window.dispatchEvent(new HashChangeEvent("hashchange"));
		expect(heard, "the page follows an arrival once, whatever bundles it loads").toBe(2);
		stop();
		carryAnActuality();
		changeHash("#?u-goal=offline", HASH_WRITE.replacement);
		expect(other.hashParam("u-goal"), "a record of a run holds one hash for the page").toBe("offline");
		serveThePage();
	});
});
