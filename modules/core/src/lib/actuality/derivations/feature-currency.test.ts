/**
 * Which features run again, from each feature's trace and what holds now, one complexity to a test. The store of each case is a
 * mail index: `index` generates `Email` from the source `mailbox`, `search` and `digest` each used the `Email` that `index` wrote,
 * `report` used the `Summary` that `digest` wrote, and `lone` read the source `clock` alone.
 */
import { describe, expect, it } from "vitest";
import { featuresToRun, outputRead, readsOutputOf } from "./feature-currency.js";
import { CAUSE, CauseSchema, READ_AS_STARTED, RERUN, type TFeatureTrace, type TPresent } from "../domains/feature-trace.js";

const AGE = 1000;
/** The features that run again with each one's cause kind as `why` and the address a cause states as `of`. */
const plan = (...args: [readonly string[], readonly TFeatureTrace[], TPresent]) =>
	featuresToRun(...args, AGE).map(({ path, cause }) => ({ path, why: cause.kind, of: "of" in cause && cause.kind !== RERUN.source ? cause.of : undefined }));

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
	untested: undefined,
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
		expect(plan(LISTED, [], present())).toEqual(LISTED.map((path) => ({ path, why: RERUN.untraced })));
	});

	it("leaves every feature unrun where each source and each input holds the fingerprint its feature read", () => {
		expect(plan(LISTED, TRACES, present())).toEqual([]);
	});

	it("runs a feature whose own source changed, alone where its output stayed unread", () => {
		expect(plan(LISTED, TRACES, present(sourcesWith("lone")))).toEqual([{ path: "lone", why: RERUN.source }]);
	});

	it("runs a feature that last failed, though its source and inputs hold", () => {
		const traces = TRACES.map((one) => (one.path === "lone" ? { ...one, passed: false } : one));
		expect(plan(LISTED, traces, present())).toEqual([{ path: "lone", why: RERUN.failed }]);
	});

	it("runs a feature whose input changed, or is gone, and names the input", () => {
		expect(plan(LISTED, TRACES, present({ fingerprints: { mailbox: "m1", clock: "c2" } }))).toEqual([{ path: "lone", why: RERUN.input, of: "clock" }]);
		expect(plan(LISTED, TRACES, present({ fingerprints: { mailbox: "m1" } }))).toEqual([{ path: "lone", why: RERUN.input, of: "clock" }]);
	});

	it("runs each feature a rerunning feature informed, along the whole chain, and leaves a feature apart from the chain", () => {
		expect(plan(LISTED, TRACES, present({ fingerprints: { mailbox: "m2", clock: "c1" } }))).toEqual([
			{ path: "index", why: RERUN.input, of: "mailbox" },
			{ path: "search", why: RERUN.informed, of: "index" },
			{ path: "digest", why: RERUN.informed, of: "index" },
			{ path: "report", why: RERUN.informed, of: "digest" },
		]);
	});

	it("reads a key the store held as actuality started as the sources derive it, so it holds while they hold", () => {
		const traces = TRACES.map((one) => (one.path === "search" ? trace("search", {}, { Email: READ_AS_STARTED }) : one));
		expect(plan(LISTED, traces, present())).toEqual([]);
	});

	it("leaves a current generator unrun where the store still holds what a rerunning feature reads of it", () => {
		expect(plan(LISTED, TRACES, present(sourcesWith("search")))).toEqual([{ path: "search", why: RERUN.source }]);
	});

	it("runs a current generator first where the store lost its output, and leaves that generator's other readers current", () => {
		expect(plan(LISTED, TRACES, present({ ...sourcesWith("search"), held: new Set(["Summary"]) }))).toEqual([
			{ path: "index", why: RERUN.provides, of: "search" },
			{ path: "search", why: RERUN.source },
		]);
	});

	it("provides up the chain where the store lost each generator's output", () => {
		expect(plan(LISTED, TRACES, present({ ...sourcesWith("report"), held: new Set() }))).toEqual([
			{ path: "index", why: RERUN.provides, of: "digest" },
			{ path: "digest", why: RERUN.provides, of: "report" },
			{ path: "report", why: RERUN.source },
		]);
	});

	it("provides the lost output of each feature listed before a feature without a whole trace, which may read any of it", () => {
		const listed = [...LISTED, "added"];
		expect(plan(listed, TRACES, present({ sources: { ...present().sources, added: SOURCE }, held: new Set(["Email"]) }))).toEqual([
			{ path: "digest", why: RERUN.provides, of: "added" },
			{ path: "added", why: RERUN.untraced },
		]);
	});

	it("runs a generator before its reader though the reader is listed first", () => {
		const listed = ["report", "search", "digest", "index", "lone"];
		expect(paths(plan(listed, TRACES, present({ fingerprints: { mailbox: "m2", clock: "c1" } })))).toEqual(["index", "search", "digest", "report"]);
	});

	it("runs a reader where either of two generators listed before it of what it used runs again", () => {
		const traces = [...TRACES, trace("import", { archive: "a1" }, {}, ["Email"])];
		const listed = ["index", "import", "search", "digest", "report", "lone"];
		const now = present({ sources: { ...present().sources, import: SOURCE }, fingerprints: { mailbox: "m1", clock: "c1", archive: "a2" } });
		expect(paths(plan(listed, traces, now))).toEqual(["import", "search", "digest", "report"]);
	});

	it("reads what a feature that is listed no longer generated as an input, so its readers run where the store lost it", () => {
		const listed = LISTED.filter((path) => path !== "index");
		expect(plan(listed, TRACES, present({ held: new Set(["Summary"]) }))).toEqual([
			{ path: "search", why: RERUN.read, of: "Email" },
			{ path: "digest", why: RERUN.read, of: "Email" },
			{ path: "report", why: RERUN.informed, of: "digest" },
		]);
	});

	it("reads a key a feature read as actuality started, before writing it, through the sources that derive it", () => {
		const counter = trace("counter", { roots: "r1" }, { Count: READ_AS_STARTED }, ["Count"]);
		const now = (roots: string): TPresent => ({ sources: { counter: SOURCE }, fingerprints: { roots }, held: new Set() });
		expect(plan(["counter"], [counter], now("r1"))).toEqual([]);
		expect(plan(["counter"], [counter], now("r2"))).toEqual([{ path: "counter", why: RERUN.input, of: "roots" }]);
	});

	it("reruns every feature, in listed order, where a change reaches a config whose traces record their inputs alone", () => {
		const inputsAlone = (path: string): TFeatureTrace => ({
			path,
			passed: true,
			source: SOURCE,
			sources: { roots: "r1" },
			used: {},
			generated: [],
			recorded: false,
			untested: undefined,
		});
		const listed = ["first", "second", "third"];
		const now = (sources: Record<string, string>, roots: string): TPresent => ({ sources, fingerprints: { roots }, held: new Set() });
		const unchanged = Object.fromEntries(listed.map((path) => [path, SOURCE]));
		expect(plan(listed, listed.map(inputsAlone), now(unchanged, "r1")), "a config whose sources and inputs hold stays unrun").toEqual([]);
		expect(plan(listed, listed.map(inputsAlone), now({ ...unchanged, second: "source-2" }, "r1"))).toEqual([
			{ path: "first", why: RERUN.provides, of: "second" },
			{ path: "second", why: RERUN.source },
			{ path: "third", why: RERUN.informed, of: "second" },
		]);
		expect(paths(plan(listed, listed.map(inputsAlone), now(unchanged, "r2"))), "a changed input reruns each feature").toEqual(listed);
	});

	it("leaves a reader listed before the generator uninformed, where its trace names another writer", () => {
		const traces = [trace("first", {}, {}, ["Note"]), trace("reader", {}, { Note: "first" }), trace("later", { roots: "r1" }, {}, ["Note"])];
		const now: TPresent = { sources: { first: SOURCE, reader: SOURCE, later: SOURCE }, fingerprints: { roots: "r2" }, held: new Set(["Note"]) };
		expect(plan(["first", "reader", "later"], traces, now)).toEqual([{ path: "later", why: RERUN.input, of: "roots" }]);
	});

	it("informs a reader of a label by each generator listed before it, though its trace names the last writer alone", () => {
		const traces = [trace("one", { roots: "r1" }, {}, ["Note"]), trace("two", {}, {}, ["Note"]), trace("reader", {}, { Note: "two" })];
		const now: TPresent = { sources: { one: SOURCE, two: SOURCE, reader: SOURCE }, fingerprints: { roots: "r2" }, held: new Set(["Note"]) };
		expect(plan(["one", "two", "reader"], traces, now)).toEqual([
			{ path: "one", why: RERUN.input, of: "roots" },
			{ path: "reader", why: RERUN.informed, of: "one" },
		]);
	});

	it("leaves a reader that read a key as actuality started uninformed by a generator listed before it", () => {
		const traces = [trace("writer", { roots: "r1" }, {}, ["Note"]), trace("reader", {}, { Note: READ_AS_STARTED })];
		const now: TPresent = { sources: { writer: SOURCE, reader: SOURCE }, fingerprints: { roots: "r2" }, held: new Set(["Note"]) };
		expect(plan(["writer", "reader"], traces, now)).toEqual([{ path: "writer", why: RERUN.input, of: "roots" }]);
	});

	it("keeps the listed order of features that each used what the other generated", () => {
		const traces = [trace("ping", {}, { Pong: READ_AS_STARTED }, ["Ping"]), trace("pong", {}, { Ping: "ping" }, ["Pong"])];
		const now: TPresent = { sources: { ping: "source-2", pong: SOURCE }, fingerprints: {}, held: new Set(["Ping", "Pong"]) };
		expect(plan(["ping", "pong"], traces, now)).toEqual([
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

describe("the cause of each feature that runs again", () => {
	const causes = (traces: readonly TFeatureTrace[], now: TPresent, listed: readonly string[] = LISTED) => featuresToRun(listed, traces, now, AGE);

	it("states the age of the actuality it compared against for an untraced feature and a feature that failed", () => {
		expect(causes([], present(), ["lone"])).toEqual([{ path: "lone", cause: { kind: CAUSE.untraced, age: AGE } }]);
		const failed = TRACES.map((one) => (one.path === "lone" ? { ...one, passed: false } : one));
		expect(causes(failed, present())).toEqual([{ path: "lone", cause: { kind: CAUSE.failed, age: AGE } }]);
	});

	it("states a changed feature source with its old and new digest, and null where a side holds none", () => {
		expect(causes(TRACES, present(sourcesWith("lone")))).toEqual([{ path: "lone", cause: { kind: CAUSE.source, of: "lone", was: SOURCE, now: "source-2", age: AGE } }]);
		const gone = TRACES.map((one) => (one.path === "lone" ? { ...one, source: undefined } : one));
		expect(causes(gone, present())).toEqual([{ path: "lone", cause: { kind: CAUSE.source, of: "lone", was: null, now: SOURCE, age: AGE } }]);
	});

	it("states a changed source's key with the digest the feature read and the digest that holds now, null where it is gone", () => {
		expect(causes(TRACES, present({ fingerprints: { mailbox: "m1", clock: "c2" } }))).toEqual([
			{ path: "lone", cause: { kind: CAUSE.input, of: "clock", was: "c1", now: "c2", age: AGE } },
		]);
		expect(causes(TRACES, present({ fingerprints: { mailbox: "m1" } }))).toEqual([{ path: "lone", cause: { kind: CAUSE.input, of: "clock", was: "c1", now: null, age: AGE } }]);
	});

	it("states the store key whose writer isn't listed, the feature that informed a feature, and the feature that reads output the store lost", () => {
		const unlisted = LISTED.filter((path) => path !== "index");
		expect(causes(TRACES, present({ held: new Set(["Summary"]) }), unlisted)[0]).toEqual({ path: "search", cause: { kind: CAUSE.read, of: "Email", age: AGE } });
		expect(causes(TRACES, present({ fingerprints: { mailbox: "m2", clock: "c1" } })).find(({ path }) => path === "search")).toEqual({
			path: "search",
			cause: { kind: CAUSE.informed, of: "index", age: AGE },
		});
		expect(causes(TRACES, present({ ...sourcesWith("search"), held: new Set(["Summary"]) })).find(({ path }) => path === "index")).toEqual({
			path: "index",
			cause: { kind: CAUSE.provides, of: "search", age: AGE },
		});
	});

	it("parses each cause kind through the schema that records it", () => {
		for (const { cause } of [...causes([], present()), ...causes(TRACES, present({ fingerprints: { mailbox: "m2", clock: "c2" } }))])
			expect(CauseSchema.parse(cause)).toEqual(cause);
		for (const cause of [{ kind: CAUSE.unchanged, age: AGE }, { kind: CAUSE.requested }]) expect(CauseSchema.parse(cause)).toEqual(cause);
	});
});
