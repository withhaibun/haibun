/**
 * A config's plan and the cause of each of its features, over small evidence built here: `index` generates `Email` from the source
 * `mailbox`, `search` used that `Email`, and `lone` read the source `clock` and the directory `capture/profile`.
 */
import { describe, expect, it } from "vitest";
import { RECORDED_STATUS } from "@haibun/core/lib/domains/protocol.js";
import { CAUSE, type TEvidence, type TFeatureTrace } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { causesOf, movedLines, orderOf, outcomeOf, planEntryMissingRefusal, planOf, plannedLine } from "./plan-features.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { NO_TYPES } from "@haibun/core/lib/test/reached-types.js";

const AGE = 1000;
const SOURCE = "source-1";
const PROFILE = "capture/profile";
const LISTED = ["index", "search", "lone"];

const trace = (path: string, sources: Record<string, string>, used: Record<string, string>, generated: string[] = [], passed = true): TFeatureTrace => ({
	path,
	passed,
	source: SOURCE,
	sources,
	used: Object.fromEntries(Object.entries(used).map(([key, writer]) => [key, { [writer]: "content-1" }])),
	generated: Object.fromEntries(generated.map((key) => [key, "content-1"])),
	types: NO_TYPES,
	untested: undefined,
});
const TRACES = [trace("index", { mailbox: "m1" }, {}, ["Email"]), trace("search", {}, { Email: "index" }), trace("lone", { clock: "c1" }, {})];

/** Evidence of a config whose every feature holds as its actuality left it, with `changed` stated over it. */
const evidence = (changed: Partial<TEvidence> = {}): TEvidence => ({
	listed: LISTED,
	traces: TRACES,
	present: { sources: Object.fromEntries(LISTED.map((path) => [path, SOURCE])), fingerprints: { mailbox: "m1", clock: "c1" } },
	outcome: RECORDED_STATUS.completed,
	untested: false,
	age: AGE,
	external: { recorded: { [PROFILE]: "p1" }, present: { [PROFILE]: "p1" } },
	...changed,
});
const withPresent = (present: Partial<TEvidence["present"]>) => ({ present: { ...evidence().present, ...present } });
const causeKinds = (listed: readonly string[], e: TEvidence) => Object.fromEntries(Object.entries(causesOf(listed, planOf(e), e)).map(([path, { kind }]) => [path, kind]));

describe("the plan of a config against its last actuality", () => {
	it("runs nothing where nothing changed, and states each feature as unchanged", () => {
		const e = evidence();
		expect(planOf(e)).toEqual([]);
		expect(causesOf(LISTED, planOf(e), e)).toEqual(Object.fromEntries(LISTED.map((path) => [path, { kind: CAUSE.unchanged, age: AGE }])));
		expect(outcomeOf(e)).toBe(RECORDED_STATUS.completed);
	});

	it("runs only the feature whose source changed, with the digest it read and the digest that holds now", () => {
		const e = evidence(withPresent({ sources: { index: SOURCE, search: SOURCE, lone: "source-2" } }));
		expect(planOf(e)).toEqual([{ path: "lone", cause: { kind: CAUSE.source, of: "lone", was: SOURCE, now: "source-2", age: AGE } }]);
		expect(causeKinds(LISTED, e)).toEqual({ index: CAUSE.unchanged, search: CAUSE.unchanged, lone: CAUSE.source });
		expect(outcomeOf(e), "a changed source leaves no outcome to read").toBeUndefined();
	});

	it("runs every feature in the order that what each reads gives, where a directory outside the repository changed", () => {
		const e = evidence({ external: { recorded: { [PROFILE]: "p1" }, present: { [PROFILE]: "p2" } } });
		const collected = ["search", "lone", "index"];
		expect(planOf(e, collected).map(({ path }) => path)).toEqual(["lone", "index", "search"]);
		expect(planOf(e, collected, [{ path: "index", generated: {} }]).map(({ path }) => path)).toEqual(["lone", "search"]);
	});

	it("runs the readers of a source that changed, and no other feature", () => {
		const e = evidence(withPresent({ fingerprints: { mailbox: "m1", clock: "c2" } }));
		expect(planOf(e)).toEqual([{ path: "lone", cause: { kind: CAUSE.input, of: "clock", was: "c1", now: "c2", age: AGE } }]);
	});

	it("runs a reader along with the feature that informed it, and states each", () => {
		const e = evidence(withPresent({ sources: { index: "source-2", search: SOURCE, lone: SOURCE } }));
		expect(planOf(e).map(({ path, cause }) => [path, cause.kind, "of" in cause ? cause.of : undefined])).toEqual([
			["index", CAUSE.source, "index"],
			["search", CAUSE.informed, "index"],
		]);
	});

	it("runs each feature for a directory outside the repository that holds other than the actuality left, naming its old and new digest", () => {
		const e = evidence({ external: { recorded: { [PROFILE]: "p1" }, present: { [PROFILE]: "p2" } } });
		const cause = { kind: CAUSE.input, of: PROFILE, was: "p1", now: "p2", age: AGE };
		expect(planOf(e)).toEqual(LISTED.map((path) => ({ path, cause })));
		expect(outcomeOf(e)).toBeUndefined();
	});

	it("runs a directory that no actuality recorded, with no old digest", () => {
		const [first] = planOf(evidence({ external: { recorded: {}, present: { [PROFILE]: "p2" } } }));
		expect(first?.cause).toEqual({ kind: CAUSE.input, of: PROFILE, was: null, now: "p2", age: AGE });
	});

	it("runs a feature that failed and a feature without a trace, though every source holds, and once the untraced one states what it wrote, the features that read it", () => {
		const e = evidence({ traces: [trace("index", { mailbox: "m1" }, {}, ["Email"], false), TRACES[2] as TFeatureTrace] });
		expect(causeKinds(LISTED, e)).toEqual({ index: CAUSE.failed, search: CAUSE.untraced, lone: CAUSE.unchanged });
		const reader = { ...(TRACES[2] as TFeatureTrace), used: { Found: {} } };
		const wrote = (key: string) =>
			planOf(evidence({ traces: [TRACES[0] as TFeatureTrace, reader] }), undefined, [{ path: "search", generated: { [key]: "content-1" } }]).map(({ path }) => path);
		expect(wrote("Found")).toEqual(["lone"]);
		expect(wrote("Other")).toEqual([]);
	});

	it("plans only the features a run collected, and states an unrun one as unchanged", () => {
		const e = evidence(withPresent({ sources: { index: SOURCE, search: SOURCE, lone: "source-2" } }));
		expect(planOf(e, ["index", "lone"]).map(({ path }) => path)).toEqual(["lone"]);
		expect(causeKinds(["index", "lone"], e)).toEqual({ index: CAUSE.unchanged, lone: CAUSE.source });
	});

	/** A feature that stands where it is listed. */
	const listed = (path: string) => ({ path, after: {}, among: [] });

	it("states each feature as requested where the process read no evidence", () => {
		expect(causesOf(LISTED, undefined, undefined)).toEqual(Object.fromEntries(LISTED.map((path) => [path, { kind: CAUSE.requested }])));
	});

	it("lists a rehearsal's plan: a feature that holds doesn't run, and a feature that runs states its cause and what changed", () => {
		const e = evidence(withPresent({ fingerprints: { mailbox: "m1", clock: "c2" } }));
		const causes = causesOf(LISTED, planOf(e), e);
		expect(orderOf(e, LISTED).map((placed) => plannedLine(placed, causes))).toEqual([
			`  ${SYMBOLS.feature.glyph} index is current: it holds as it was, so it doesn't run, and stands where it is listed`,
			`  ${SYMBOLS.feature.glyph} search is current: it holds as it was, so it doesn't run, and stands after index (Email), whose writes it reads`,
			`  ${SYMBOLS.running.glyph} lone is stale: ${CAUSE.input} clock, and stands where it is listed`,
		]);
		expect(() => plannedLine(listed("other"), causes)).toThrow(planEntryMissingRefusal("other"));
	});

	it("states a feature its last actuality left untested as skipped with the line and why, and a feature that failed as refuted", () => {
		const untested = { line: "ensure the llm provider is reachable", why: "the provider doesn't respond" };
		const e = evidence({ traces: [{ ...(TRACES[0] as TFeatureTrace), untested }, trace("search", {}, {}, [], false), TRACES[2] as TFeatureTrace] });
		const causes = causesOf(LISTED, planOf(e), e);
		expect(plannedLine(listed("index"), causes)).toBe(
			`  ${SYMBOLS.running.glyph} index is skipped: it stopped at \`${untested.line}\` since ${untested.why}, so it runs again, and stands where it is listed`,
		);
		expect(plannedLine(listed("search"), causes)).toBe(`  ${SYMBOLS.running.glyph} search is refuted: it failed, so it runs again, and stands where it is listed`);
	});

	it("states each feature that runs after one listed later, before the first starts", () => {
		const later = ["search", "index", "lone"];
		expect(movedLines(later, orderOf(evidence(), later))).toEqual(["search runs after index (Email), whose writes it reads"]);
		expect(movedLines(LISTED, orderOf(evidence(), LISTED))).toEqual([]);
	});

	it("leaves no outcome where the actuality left a feature untested or ended with another status", () => {
		expect(outcomeOf(evidence({ untested: true }))).toBeUndefined();
		expect(outcomeOf(evidence({ outcome: "other" }))).toBeUndefined();
	});
});
