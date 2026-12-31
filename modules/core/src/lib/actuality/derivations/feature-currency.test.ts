/**
 * Which features run again, from each feature's trace and what holds now, one complexity to a test. The store of each case is a
 * mail index: `index` generates `Email` from the source `mailbox`, `search` and `digest` each used the `Email` that `index` wrote,
 * `report` used the `Summary` that `digest` wrote, and `lone` read the source `clock` alone.
 */
import { describe, expect, it } from "vitest";
import { featureOrder, featuresToRun, HeldReaders, lackedBy, readsOutputOf } from "./feature-currency.js";
import { CAUSE, CauseSchema, OUTSIDE_STORE, placedSaid, RERUN, type TFeatureTrace, type TPresent } from "../domains/feature-trace.js";
import { NO_TYPES } from "../../test/reached-types.js";

const AGE = 1000;
/** The features that run again with each one's cause kind as `why` and the address a cause states as `of`. */
const plan = (...args: [readonly string[], readonly TFeatureTrace[], TPresent]) =>
	featuresToRun(...args, AGE).map(({ path, cause }) => ({ path, why: cause.kind, of: "of" in cause && cause.kind !== RERUN.source ? cause.of : undefined }));

/** A read that no feature had written before. */
const AS_STARTED = "";
/** The digest of what each generator wrote. */
const CONTENT = "content-1";
const writing = (keys: readonly string[], content = CONTENT) => Object.fromEntries(keys.map((key) => [key, content]));

const LISTED = ["index", "search", "digest", "report", "lone"];
const SOURCE = "source-1";

/** The trace of a feature at `path` that read `sources` and the store keys `used`, each with the feature that wrote what it read. */
const trace = (path: string, sources: Record<string, string>, used: Record<string, string>, generated: string[] = [], passed = true): TFeatureTrace => ({
	path,
	passed,
	source: SOURCE,
	sources,
	used: Object.fromEntries(Object.entries(used).map(([key, writer]) => [key, writer === AS_STARTED ? {} : { [writer]: CONTENT }])),
	generated: writing(generated),
	types: NO_TYPES,
	untested: undefined,
});
const TRACES = [
	trace("index", { mailbox: "m1" }, {}, ["Email"]),
	trace("search", {}, { Email: "index" }),
	trace("digest", {}, { Email: "index" }, ["Summary"]),
	trace("report", {}, { Summary: "digest" }),
	trace("lone", { clock: "c1" }, {}),
];

/** What holds now: every listed feature's source and every input as the traces read them, each
 *  replaced by what `changed` states. */
const present = (changed: Partial<TPresent> = {}): TPresent => ({
	sources: Object.fromEntries(LISTED.map((path) => [path, SOURCE])),
	fingerprints: { mailbox: "m1", clock: "c1" },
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

	it("runs a feature that last failed, though its source and inputs hold, after each feature that wrote what it may read", () => {
		const traces = TRACES.map((one) => (one.path === "lone" ? { ...one, passed: false } : one));
		expect(plan(LISTED, traces, present())).toEqual([
			{ path: "index", why: RERUN.provides, of: "lone" },
			{ path: "digest", why: RERUN.provides, of: "lone" },
			{ path: "lone", why: RERUN.failed },
		]);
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
		const traces = TRACES.map((one) => (one.path === "search" ? trace("search", {}, { Folder: AS_STARTED }) : one));
		expect(plan(LISTED, traces, present())).toEqual([]);
	});

	it("runs a current generator first where a rerunning feature reads its output, and leaves that generator's other readers current", () => {
		expect(plan(LISTED, TRACES, present(sourcesWith("search")))).toEqual([
			{ path: "index", why: RERUN.provides, of: "search" },
			{ path: "search", why: RERUN.source },
		]);
	});

	it("provides up the chain of generators", () => {
		expect(plan(LISTED, TRACES, present(sourcesWith("report")))).toEqual([
			{ path: "index", why: RERUN.provides, of: "digest" },
			{ path: "digest", why: RERUN.provides, of: "report" },
			{ path: "report", why: RERUN.source },
		]);
	});

	it("provides the output of each feature listed before a feature without a whole trace, which may read any of it", () => {
		const listed = [...LISTED, "added"];
		expect(plan(listed, TRACES, present({ sources: { ...present().sources, added: SOURCE } }))).toEqual([
			{ path: "index", why: RERUN.provides, of: "added" },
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
		expect(paths(plan(listed, traces, now))).toEqual(["index", "import", "search", "digest", "report"]);
	});

	it("reads what a feature that is listed no longer generated as an input that is gone, so its readers run", () => {
		const listed = LISTED.filter((path) => path !== "index");
		expect(plan(listed, TRACES, present())).toEqual([
			{ path: "search", why: RERUN.read, of: "Email" },
			{ path: "digest", why: RERUN.read, of: "Email" },
			{ path: "report", why: RERUN.informed, of: "digest" },
		]);
	});

	it("reads a key a feature read as actuality started, before writing it, through the sources that derive it", () => {
		const counter = trace("counter", { roots: "r1" }, { Count: AS_STARTED }, ["Count"]);
		const now = (roots: string): TPresent => ({ sources: { counter: SOURCE }, fingerprints: { roots } });
		expect(plan(["counter"], [counter], now("r1"))).toEqual([]);
		expect(plan(["counter"], [counter], now("r2"))).toEqual([{ path: "counter", why: RERUN.input, of: "roots" }]);
	});

	it("reruns every feature, in listed order, where each leaves something outside the store, which every feature reads", () => {
		const listed = ["first", "second", "third"];
		const outside = listed.map(
			(path, at): TFeatureTrace => ({
				...trace(path, { roots: "r1" }, {}, [OUTSIDE_STORE]),
				used: { [OUTSIDE_STORE]: Object.fromEntries(listed.slice(0, at).map((one) => [one, CONTENT])) },
			}),
		);
		const now = (sources: Record<string, string>, roots: string): TPresent => ({ sources, fingerprints: { roots } });
		const unchanged = Object.fromEntries(listed.map((path) => [path, SOURCE]));
		expect(plan(listed, outside, now(unchanged, "r1")), "a config whose sources and inputs hold stays unrun").toEqual([]);
		expect(plan(listed, outside, now({ ...unchanged, second: "source-2" }, "r1"))).toEqual([
			{ path: "first", why: RERUN.provides, of: "second" },
			{ path: "second", why: RERUN.source },
			{ path: "third", why: RERUN.informed, of: "second" },
		]);
		expect(paths(plan(listed, outside, now(unchanged, "r2"))), "a changed input reruns each feature").toEqual(listed);
	});

	it("leaves a reader listed before the generator uninformed, where its trace names another writer", () => {
		const traces = [trace("first", {}, {}, ["Note"]), trace("reader", {}, { Note: "first" }), trace("later", { roots: "r1" }, {}, ["Note"])];
		const now: TPresent = { sources: { first: SOURCE, reader: SOURCE, later: SOURCE }, fingerprints: { roots: "r2" } };
		expect(plan(["first", "reader", "later"], traces, now)).toEqual([{ path: "later", why: RERUN.input, of: "roots" }]);
	});

	it("informs a reader of a label by each generator listed before it that wrote it", () => {
		const traces = [trace("one", { roots: "r1" }, {}, ["Note"]), trace("two", {}, {}, ["Note"]), { ...trace("reader", {}, {}), used: { Note: { one: CONTENT, two: CONTENT } } }];
		const now: TPresent = { sources: { one: SOURCE, two: SOURCE, reader: SOURCE }, fingerprints: { roots: "r2" } };
		expect(plan(["one", "two", "reader"], traces, now)).toEqual([
			{ path: "one", why: RERUN.input, of: "roots" },
			{ path: "two", why: RERUN.provides, of: "reader" },
			{ path: "reader", why: RERUN.informed, of: "one" },
		]);
	});

	it("runs a reader again where a feature listed before it writes a key that none had written as it read it", () => {
		const traces = [trace("writer", {}, {}, ["Note"]), trace("reader", {}, { Note: AS_STARTED })];
		const now: TPresent = { sources: { writer: SOURCE, reader: SOURCE }, fingerprints: {} };
		expect(plan(["writer", "reader"], traces, now)).toEqual([
			{ path: "writer", why: RERUN.provides, of: "reader" },
			{ path: "reader", why: RERUN.informed, of: "writer" },
		]);
	});

	it("keeps the listed order of features that each used what the other generated", () => {
		const traces = [trace("ping", {}, { Pong: AS_STARTED }, ["Ping"]), trace("pong", {}, { Ping: "ping" }, ["Pong"])];
		const now: TPresent = { sources: { ping: "source-2", pong: SOURCE }, fingerprints: {} };
		expect(plan(["ping", "pong"], traces, now)).toEqual([
			{ path: "ping", why: RERUN.source },
			{ path: "pong", why: RERUN.informed, of: "ping" },
		]);
	});
});

describe("the order of the features", () => {
	const placed = (listed: readonly string[], traces: readonly TFeatureTrace[] = TRACES) => featureOrder(listed, traces);
	const orderOf = (...of: Parameters<typeof placed>) => placed(...of).map(({ path }) => path);

	it("places each feature after those whose writes it reads, with the keys it reads, and the rest where they are listed", () => {
		const listed = ["report", "lone", "digest", "index", "search"];
		expect(placed(listed)).toEqual([
			{ path: "lone", after: {}, among: [] },
			{ path: "index", after: {}, among: [] },
			{ path: "digest", after: { index: ["Email"] }, among: [] },
			{ path: "report", after: { digest: ["Summary"] }, among: [] },
			{ path: "search", after: { index: ["Email"] }, among: [] },
		]);
		expect(orderOf(LISTED)).toEqual(LISTED);
	});

	it("is the same from any order of the traces, with the same listed order", () => {
		const orders = TRACES.map((_, at) => orderOf(LISTED, [...TRACES.slice(at), ...TRACES.slice(0, at)]));
		for (const order of orders) expect(order).toEqual(LISTED);
	});

	it("keeps features that read each other's writes together, in their listed order, before what reads them", () => {
		const both = [
			{ ...trace("ping", {}, { Pong: "pong" }, ["Ping"]) },
			trace("pong", {}, { Ping: "ping" }, ["Pong"]),
			trace("reader", {}, { Pong: "pong" }),
			trace("lone", {}, {}),
		];
		expect(placed(["reader", "pong", "lone", "ping"], both)).toEqual([
			{ path: "pong", after: { ping: ["Ping"] }, among: ["ping"] },
			{ path: "ping", after: { pong: ["Pong"] }, among: ["pong"] },
			{ path: "reader", after: { pong: ["Pong"] }, among: [] },
			{ path: "lone", after: {}, among: [] },
		]);
	});

	it("keeps the listed place of a feature without a trace", () => {
		expect(orderOf(["new", ...LISTED])).toEqual(["new", ...LISTED]);
	});

	it("says why each stands where it does", () => {
		const said = (path: string, after: Record<string, string[]>, among: string[] = []) => placedSaid({ path, after, among });
		expect(said("lone", {})).toBe("where it is listed");
		expect(said("reader", { one: ["Note"], two: ["Note", "Email"] })).toBe("after one (Note), two (Note, Email), whose writes it reads");
		expect(said("ping", { pong: ["Pong"] }, ["pong"])).toBe("with pong, since each reads what another wrote");
	});
});

describe("what a feature read before a feature that writes it ran", () => {
	const lacking = (used: TFeatureTrace["used"], ran: string[] = []) =>
		lackedBy(
			LISTED,
			TRACES,
			ran.map((path) => ({ path, generated: writing(["Email"]) })),
			{ path: "report", used },
		);

	it("is the first feature listed before it that has yet to run and writes a key it read, with the key", () => {
		expect(lacking({ Email: {} })).toEqual({ writer: "index", key: "Email" });
		expect(lacking({ Email: { index: CONTENT } }, ["index"]), "it ran first").toBeUndefined();
		expect(lacking({ Clock: {} }), "no feature writes the key").toBeUndefined();
	});
});

it("a failure holds back what may read what the one that failed leaves, and what may read what one held back would leave", () => {
	const reads: Record<string, string[]> = { search: ["index"], digest: ["search"], lone: [] };
	const held = new HeldReaders<string, string>((writer, reader) => reads[reader]?.includes(writer) === true);
	expect(held.heldBy("search")).toBeUndefined();
	held.failed("index", "index failed");
	expect(["search", "digest", "lone"].map((reader) => held.heldBy(reader))).toEqual(["index failed", "index failed", undefined]);
});

describe("a feature that may read a failed feature's output", () => {
	const traceAt = (path: string): TFeatureTrace => {
		const found = TRACES.find((one) => one.path === path);
		if (found === undefined) throw new Error(`the traces don't hold ${path}`);
		return found;
	};

	it("is a reader of a key the generator wrote, before or as it failed, and isn't where it reads none of them", () => {
		expect(readsOutputOf(traceAt("index"), "index", traceAt("search"))).toBe(true);
		expect(readsOutputOf({ ...traceAt("index"), generated: {} }, "index", traceAt("search")), "a generator that failed before it wrote the key").toBe(true);
		expect(readsOutputOf(traceAt("index"), "index", traceAt("lone")), "lone reads only the source clock").toBe(false);
	});

	it("is any reader where either has no trace, or the reader failed partway", () => {
		expect(readsOutputOf(undefined, "index", traceAt("lone")), "a generator without a trace may have written what any feature reads").toBe(true);
		expect(readsOutputOf(traceAt("index"), "index", undefined), "a reader without a trace may read anything").toBe(true);
		expect(readsOutputOf(traceAt("index"), "index", { ...traceAt("search"), passed: false }), "a reader that failed partway may have read anything").toBe(true);
	});
});

describe("the features that still run once some ran again", () => {
	const changed = present({ fingerprints: { mailbox: "m2", clock: "c1" } });
	const after = (...ran: [string, Record<string, string>][]) =>
		paths(
			featuresToRun(
				LISTED,
				TRACES,
				changed,
				AGE,
				ran.map(([path, generated]) => ({ path, generated })),
			),
		);

	it("leaves each reader, and what reads the reader, unrun where the writer wrote the same content", () => {
		expect(after()).toEqual(["index", "search", "digest", "report"]);
		expect(after(["index", writing(["Email"])])).toEqual([]);
	});

	it("runs each reader where the writer wrote other content, or no longer writes the key, and asks the same of each reader", () => {
		expect(after(["index", writing(["Email"], "content-2")])).toEqual(["search", "digest", "report"]);
		expect(after(["index", {}])).toEqual(["search", "digest", "report"]);
		expect(after(["index", writing(["Email"], "content-2")], ["search", {}], ["digest", writing(["Summary"])]), "digest wrote the summary that report read").toEqual([]);
	});

	it("runs a reader of a type unless every writer of the type wrote the same", () => {
		const [listed, reader] = [["one", "two", "reader"], { ...trace("reader", {}, {}), used: { Note: { one: CONTENT, two: CONTENT } } }];
		const now: TPresent = { sources: Object.fromEntries(listed.map((path) => [path, SOURCE])), fingerprints: { roots: "r2" } };
		const traces = [trace("one", { roots: "r1" }, {}, ["Note"]), trace("two", { roots: "r1" }, {}, ["Note"]), reader];
		const left = (one: string, two: string) =>
			paths(
				featuresToRun(listed, traces, now, AGE, [
					{ path: "one", generated: writing(["Note"], one) },
					{ path: "two", generated: writing(["Note"], two) },
				]),
			);
		expect(left(CONTENT, CONTENT)).toEqual([]);
		expect(left("content-2", CONTENT)).toEqual(["reader"]);
		expect(left(CONTENT, "content-2")).toEqual(["reader"]);
	});

	it("runs a feature that read a key before any wrote it, where a feature listed before it writes the key now", () => {
		expect(after(["index", { ...writing(["Email"]), Clock: CONTENT }])).toEqual([]);
		const traces = [...TRACES.filter(({ path }) => path !== "lone"), trace("lone", {}, { Clock: AS_STARTED })];
		expect(paths(featuresToRun(LISTED, traces, changed, AGE, [{ path: "index", generated: { ...writing(["Email"]), Clock: CONTENT } }]))).toEqual(["lone"]);
	});

	it("runs a reader that read what an earlier run wrote, where the writer ran since and the reader didn't", () => {
		const traces = TRACES.map((one) => (one.path === "index" ? { ...one, generated: writing(["Email"], "content-2") } : one));
		expect(plan(LISTED, traces, present()).find(({ path }) => path === "search")).toEqual({ path: "search", why: RERUN.informed, of: "index" });
	});
});

describe("the cause of each feature that runs again", () => {
	const causes = (traces: readonly TFeatureTrace[], now: TPresent, listed: readonly string[] = LISTED) => featuresToRun(listed, traces, now, AGE);

	it("states the age of the actuality it compared against for an untraced feature and a feature that failed", () => {
		expect(causes([], present(), ["lone"])).toEqual([{ path: "lone", cause: { kind: CAUSE.untraced, age: AGE } }]);
		const failed = TRACES.map((one) => (one.path === "lone" ? { ...one, passed: false } : one));
		expect(causes(failed, present()).slice(-1)).toEqual([{ path: "lone", cause: { kind: CAUSE.failed, age: AGE } }]);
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

	it("states the store key whose writer isn't listed, the feature that informed a feature, and the feature that reads what a feature provides", () => {
		const unlisted = LISTED.filter((path) => path !== "index");
		expect(causes(TRACES, present(), unlisted)[0]).toEqual({ path: "search", cause: { kind: CAUSE.read, of: "Email", age: AGE } });
		expect(causes(TRACES, present({ fingerprints: { mailbox: "m2", clock: "c1" } })).find(({ path }) => path === "search")).toEqual({
			path: "search",
			cause: { kind: CAUSE.informed, of: "index", age: AGE },
		});
		expect(causes(TRACES, present(sourcesWith("search"))).find(({ path }) => path === "index")).toEqual({ path: "index", cause: { kind: CAUSE.provides, of: "search", age: AGE } });
	});

	it("parses each cause kind through the schema that records it", () => {
		for (const { cause } of [...causes([], present()), ...causes(TRACES, present({ fingerprints: { mailbox: "m2", clock: "c2" } }))])
			expect(CauseSchema.parse(cause)).toEqual(cause);
		for (const cause of [{ kind: CAUSE.unchanged, age: AGE }, { kind: CAUSE.requested }]) expect(CauseSchema.parse(cause)).toEqual(cause);
	});
});
