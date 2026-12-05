/**
 * Which features run again, from each feature's trace and what holds now, one complexity to a test. The store of each case is a
 * mail index: `index` generates `Email` from the source `mailbox`, `search` and `digest` each used the `Email` that `index` wrote,
 * `report` used the `Summary` that `digest` wrote, and `lone` read the source `clock` alone.
 */
import { describe, expect, it } from "vitest";
import { featuresToRun, outputRead, readsOutputOf } from "./feature-currency.js";
import { READ_AS_STARTED, RERUN, type TFeatureTrace, type TPresent } from "../domains/feature-trace.js";

const LISTED = ["index", "search", "digest", "report", "lone"];
const SOURCE = "source-1";

/** The trace of a feature at `path` that read `sources` and the store keys `used`, each with the feature that wrote what it read. */
const trace = (path: string, sources: Record<string, string>, used: Record<string, string>, generated: string[] = [], passed = true): TFeatureTrace => ({
	path,
	passed,
	source: SOURCE,
	sources,
	used,
	generated,
	recorded: true,
});
const TRACES = [
	trace("index", { mailbox: "m1" }, {}, ["Email"]),
	trace("search", {}, { Email: "index" }),
	trace("digest", {}, { Email: "index" }, ["Summary"]),
	trace("report", {}, { Summary: "digest" }),
	trace("lone", { clock: "c1" }, {}),
];

/** What holds now: every listed feature's source and every input as the traces read them, and a store that holds what was generated,
 *  each replaced by what `changed` states. */
const present = (changed: Partial<TPresent> = {}): TPresent => ({
	sources: Object.fromEntries(LISTED.map((path) => [path, SOURCE])),
	fingerprints: { mailbox: "m1", clock: "c1" },
	held: new Set(["Email", "Summary"]),
	...changed,
});
const sourcesWith = (path: string) => ({ sources: { ...present().sources, [path]: "source-2" } });
const paths = (reruns: { path: string }[]) => reruns.map(({ path }) => path);

describe("the features that run again", () => {
	it("runs every feature as listed where traces are yet to be recorded", () => {
		expect(featuresToRun(LISTED, [], present())).toEqual(LISTED.map((path) => ({ path, why: RERUN.untraced })));
	});

	it("leaves every feature unrun where each source and each input holds the fingerprint its feature read", () => {
		expect(featuresToRun(LISTED, TRACES, present())).toEqual([]);
	});

	it("runs a feature whose own source changed, alone where its output stayed unread", () => {
		expect(featuresToRun(LISTED, TRACES, present(sourcesWith("lone")))).toEqual([{ path: "lone", why: RERUN.source }]);
	});

	it("runs a feature that last failed, though its source and inputs hold", () => {
		const traces = TRACES.map((one) => (one.path === "lone" ? { ...one, passed: false } : one));
		expect(featuresToRun(LISTED, traces, present())).toEqual([{ path: "lone", why: RERUN.failed }]);
	});

	it("runs a feature whose input changed, or is gone, and names the input", () => {
		expect(featuresToRun(LISTED, TRACES, present({ fingerprints: { mailbox: "m1", clock: "c2" } }))).toEqual([{ path: "lone", why: RERUN.input, of: "clock" }]);
		expect(featuresToRun(LISTED, TRACES, present({ fingerprints: { mailbox: "m1" } }))).toEqual([{ path: "lone", why: RERUN.input, of: "clock" }]);
	});

	it("runs each feature a rerunning feature informed, along the whole chain, and leaves a feature apart from the chain", () => {
		expect(featuresToRun(LISTED, TRACES, present({ fingerprints: { mailbox: "m2", clock: "c1" } }))).toEqual([
			{ path: "index", why: RERUN.input, of: "mailbox" },
			{ path: "search", why: RERUN.informed, of: "index" },
			{ path: "digest", why: RERUN.informed, of: "index" },
			{ path: "report", why: RERUN.informed, of: "digest" },
		]);
	});

	it("reads a key the store held as actuality started as the sources derive it, so it holds while they hold", () => {
		const traces = TRACES.map((one) => (one.path === "search" ? trace("search", {}, { Email: READ_AS_STARTED }) : one));
		expect(featuresToRun(LISTED, traces, present())).toEqual([]);
	});

	it("leaves a current generator unrun where the store still holds what a rerunning feature reads of it", () => {
		expect(featuresToRun(LISTED, TRACES, present(sourcesWith("search")))).toEqual([{ path: "search", why: RERUN.source }]);
	});

	it("runs a current generator first where the store lost its output, and leaves that generator's other readers current", () => {
		expect(featuresToRun(LISTED, TRACES, present({ ...sourcesWith("search"), held: new Set(["Summary"]) }))).toEqual([
			{ path: "index", why: RERUN.provides, of: "search" },
			{ path: "search", why: RERUN.source },
		]);
	});

	it("provides up the chain where the store lost each generator's output", () => {
		expect(featuresToRun(LISTED, TRACES, present({ ...sourcesWith("report"), held: new Set() }))).toEqual([
			{ path: "index", why: RERUN.provides, of: "digest" },
			{ path: "digest", why: RERUN.provides, of: "report" },
			{ path: "report", why: RERUN.source },
		]);
	});

	it("provides the lost output of each feature listed before a feature without a whole trace, which may read any of it", () => {
		const listed = [...LISTED, "added"];
		expect(featuresToRun(listed, TRACES, present({ sources: { ...present().sources, added: SOURCE }, held: new Set(["Email"]) }))).toEqual([
			{ path: "digest", why: RERUN.provides, of: "added" },
			{ path: "added", why: RERUN.untraced },
		]);
	});

	it("runs a generator before its reader though the reader is listed first", () => {
		const listed = ["report", "search", "digest", "index", "lone"];
		expect(paths(featuresToRun(listed, TRACES, present({ fingerprints: { mailbox: "m2", clock: "c1" } })))).toEqual(["index", "search", "digest", "report"]);
	});

	it("runs a reader where either of two generators listed before it of what it used runs again", () => {
		const traces = [...TRACES, trace("import", { archive: "a1" }, {}, ["Email"])];
		const listed = ["index", "import", "search", "digest", "report", "lone"];
		const now = present({ sources: { ...present().sources, import: SOURCE }, fingerprints: { mailbox: "m1", clock: "c1", archive: "a2" } });
		expect(paths(featuresToRun(listed, traces, now))).toEqual(["import", "search", "digest", "report"]);
	});

	it("reads what a feature that is listed no longer generated as an input, so its readers run where the store lost it", () => {
		const listed = LISTED.filter((path) => path !== "index");
		expect(featuresToRun(listed, TRACES, present({ held: new Set(["Summary"]) }))).toEqual([
			{ path: "search", why: RERUN.input, of: "Email" },
			{ path: "digest", why: RERUN.input, of: "Email" },
			{ path: "report", why: RERUN.informed, of: "digest" },
		]);
	});

	it("reads a key a feature read as actuality started, before writing it, through the sources that derive it", () => {
		const counter = trace("counter", { roots: "r1" }, { Count: READ_AS_STARTED }, ["Count"]);
		const now = (roots: string): TPresent => ({ sources: { counter: SOURCE }, fingerprints: { roots }, held: new Set() });
		expect(featuresToRun(["counter"], [counter], now("r1"))).toEqual([]);
		expect(featuresToRun(["counter"], [counter], now("r2"))).toEqual([{ path: "counter", why: RERUN.input, of: "roots" }]);
	});

	it("reruns every feature, in listed order, where a change reaches a config whose traces record their inputs alone", () => {
		const inputsAlone = (path: string): TFeatureTrace => ({ path, passed: true, source: SOURCE, sources: { roots: "r1" }, used: {}, generated: [], recorded: false });
		const listed = ["first", "second", "third"];
		const now = (sources: Record<string, string>, roots: string): TPresent => ({ sources, fingerprints: { roots }, held: new Set() });
		const unchanged = Object.fromEntries(listed.map((path) => [path, SOURCE]));
		expect(featuresToRun(listed, listed.map(inputsAlone), now(unchanged, "r1")), "a config whose sources and inputs hold stays unrun").toEqual([]);
		expect(featuresToRun(listed, listed.map(inputsAlone), now({ ...unchanged, second: "source-2" }, "r1"))).toEqual([
			{ path: "first", why: RERUN.provides, of: "second" },
			{ path: "second", why: RERUN.source },
			{ path: "third", why: RERUN.informed, of: "second" },
		]);
		expect(paths(featuresToRun(listed, listed.map(inputsAlone), now(unchanged, "r2"))), "a changed input reruns each feature").toEqual(listed);
	});

	it("leaves a reader listed before the generator uninformed, where its trace names another writer", () => {
		const traces = [trace("first", {}, {}, ["Note"]), trace("reader", {}, { Note: "first" }), trace("later", { roots: "r1" }, {}, ["Note"])];
		const now: TPresent = { sources: { first: SOURCE, reader: SOURCE, later: SOURCE }, fingerprints: { roots: "r2" }, held: new Set(["Note"]) };
		expect(featuresToRun(["first", "reader", "later"], traces, now)).toEqual([{ path: "later", why: RERUN.input, of: "roots" }]);
	});

	it("informs a reader of a label by each generator listed before it, though its trace names the last writer alone", () => {
		const traces = [trace("one", { roots: "r1" }, {}, ["Note"]), trace("two", {}, {}, ["Note"]), trace("reader", {}, { Note: "two" })];
		const now: TPresent = { sources: { one: SOURCE, two: SOURCE, reader: SOURCE }, fingerprints: { roots: "r2" }, held: new Set(["Note"]) };
		expect(featuresToRun(["one", "two", "reader"], traces, now)).toEqual([
			{ path: "one", why: RERUN.input, of: "roots" },
			{ path: "reader", why: RERUN.informed, of: "one" },
		]);
	});

	it("leaves a reader that read a key as actuality started uninformed by a generator listed before it", () => {
		const traces = [trace("writer", { roots: "r1" }, {}, ["Note"]), trace("reader", {}, { Note: READ_AS_STARTED })];
		const now: TPresent = { sources: { writer: SOURCE, reader: SOURCE }, fingerprints: { roots: "r2" }, held: new Set(["Note"]) };
		expect(featuresToRun(["writer", "reader"], traces, now)).toEqual([{ path: "writer", why: RERUN.input, of: "roots" }]);
	});

	it("keeps the listed order of features that each used what the other generated", () => {
		const traces = [trace("ping", {}, { Pong: READ_AS_STARTED }, ["Ping"]), trace("pong", {}, { Ping: "ping" }, ["Pong"])];
		const now: TPresent = { sources: { ping: "source-2", pong: SOURCE }, fingerprints: {}, held: new Set(["Ping", "Pong"]) };
		expect(featuresToRun(["ping", "pong"], traces, now)).toEqual([
			{ path: "ping", why: RERUN.source },
			{ path: "pong", why: RERUN.informed, of: "ping" },
		]);
	});
});

describe("a feature that may read a failed feature's output", () => {
	const traceAt = (path: string): TFeatureTrace => {
		const found = TRACES.find((one) => one.path === path);
		if (found === undefined) throw new Error(`the traces don't hold ${path}`);
		return found;
	};

	it("is a reader of a recorded generator's key, and isn't where it reads none of its keys", () => {
		expect(outputRead(traceAt("index"), traceAt("search"))).toEqual(["Email"]);
		expect(readsOutputOf(traceAt("index"), traceAt("lone")), "lone reads only the source clock").toBe(false);
	});

	it("is any reader where the generator's writes, or the reader's reads, aren't recorded whole", () => {
		expect(readsOutputOf({ ...traceAt("index"), recorded: false }, traceAt("lone")), "an unrecorded generator may have written what any feature reads").toBe(true);
		expect(readsOutputOf(traceAt("index"), undefined), "a reader without a trace may read anything").toBe(true);
		expect(readsOutputOf(traceAt("index"), { ...traceAt("search"), passed: false }), "a reader that failed partway may have read anything").toBe(true);
	});
});
