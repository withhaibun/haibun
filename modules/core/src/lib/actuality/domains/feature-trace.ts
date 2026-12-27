/**
 * A feature's trace, which records what it read and wrote when it last ran, what holds now, and why a feature runs again or doesn't: the
 * terms a plan of the features to run reads (`featuresToRun`), the cause that plan states for each feature, and the evidence a
 * repository's store of records holds of a config's last actuality.
 */
import * as z from "zod";
import type { TWriteVerb } from "../../records/domains/unit.js";

/** The line an untested feature stopped at, which names the waypoint it ensured, and why: the cause of the waypoint's unknown verdict. */
export const UntestedSchema = z.object({ line: z.string(), why: z.string() }).strict();
export type TUntested = z.infer<typeof UntestedSchema>;

/** What the features that ran before a read had written under the key it read: the digest of what each wrote, by the feature's path. It is empty
 *  where none had, so the read returned what the store held as actuality started. */
export const WrittenSchema = z.record(z.string(), z.string());
export type TWritten = Readonly<z.infer<typeof WrittenSchema>>;

/** What a feature read and wrote when it last ran: whether it passed, the fingerprint of its source, each source it read with the digest
 *  it read (`prov:used` of the code: the dependency roots every feature reads, each stepper whose steps it ran, and the browser bundles
 *  a page it loaded read), each store key it read with what each earlier feature had written under it, each store key it generated with
 *  the digest of what it wrote under it. */
export type TFeatureTrace = {
	path: string;
	passed: boolean;
	source?: string;
	sources: Readonly<Record<string, string>>;
	used: Readonly<Record<string, TWritten>>;
	generated: Readonly<Record<string, string>>;
	/** The line a feature stopped at and why, where its actuality left it untested: a service it reads didn't respond. */
	untested?: TUntested;
};

/** A feature's trace as a handoff carries it between processes. */
export const FeatureTraceSchema = z
	.object({
		path: z.string(),
		passed: z.boolean(),
		source: z.string().optional(),
		sources: z.record(z.string(), z.string()),
		used: z.record(z.string(), WrittenSchema),
		generated: z.record(z.string(), z.string()),
		untested: UntestedSchema.optional(),
	})
	.strict();

/** What holds now: each listed feature's source fingerprint and each source's digest. */
export type TPresent = { sources: Readonly<Record<string, string>>; fingerprints: Readonly<Record<string, string>> };

/** Why a feature runs again: it has a trace yet to be recorded, it last failed, its source changed, a source it read changed, a store key it
 *  read has a writer that isn't listed, a feature that informed it runs again, or a feature that runs again reads output of it that the
 *  store has lost. */
export const RERUN = {
	untraced: "untraced",
	failed: "failed",
	untested: "untested",
	source: "source",
	input: "input",
	read: "read",
	informed: "informed",
	provides: "provides",
} as const;

/** Why a feature ran or didn't: a reason it runs again, `unchanged` where nothing it depends on changed so it didn't run, and `requested`
 *  where its run wasn't given --once, so nothing was compared. */
export const CAUSE = { ...RERUN, unchanged: "unchanged", requested: "requested" } as const;

/** The instant (milliseconds since the epoch) of the actuality a decision compared against. */
const age = z.number();
/** A digest a source held, or null where it held none: a feature file whose digest was cleared, or a source that no longer exists. */
const digest = z.string().nullable();

/** Why a feature ran or didn't, by its kind: the address of what changed or of the feature it depends on (`of`), the digest it held in the
 *  actuality compared against (`was`) and holds now (`now`), and when that actuality was recorded (`age`). A source's address is its key
 *  in the actuality's digest, a store key's is the key, and a feature's is its path. */
export const CauseSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal(CAUSE.untraced), age }).strict(),
	z.object({ kind: z.literal(CAUSE.failed), age }).strict(),
	z.object({ kind: z.literal(CAUSE.untested), line: z.string(), why: z.string(), age }).strict(),
	z.object({ kind: z.literal(CAUSE.source), of: z.string(), was: digest, now: digest, age }).strict(),
	z.object({ kind: z.literal(CAUSE.input), of: z.string(), was: digest, now: digest, age }).strict(),
	z.object({ kind: z.literal(CAUSE.read), of: z.string(), age }).strict(),
	z.object({ kind: z.literal(CAUSE.informed), of: z.string(), age }).strict(),
	z.object({ kind: z.literal(CAUSE.provides), of: z.string(), age }).strict(),
	z.object({ kind: z.literal(CAUSE.unchanged), age }).strict(),
	z.object({ kind: z.literal(CAUSE.requested) }).strict(),
]);
export type TCause = z.infer<typeof CauseSchema>;
/** Returns a feature's state and why, as a plan's line and the chain view's hint give it: current, skipped with the line it stopped at, refuted, or stale. */
export function causeSaid(cause: TCause): string {
	if (cause.kind === CAUSE.unchanged) return "current: it holds as it was, so it doesn't run";
	if (cause.kind === CAUSE.untested) return `skipped: it stopped at \`${cause.line}\` since ${cause.why}, so it runs again`;
	if (cause.kind === CAUSE.failed) return "refuted: it failed, so it runs again";
	if (cause.kind === CAUSE.requested) return "requested: its run wasn't given --once, so nothing was compared";
	return `stale: ${cause.kind}${"of" in cause ? ` ${cause.of}` : ""}`;
}

/** A cause that makes a feature run again. */
export type TRerunCause = Exclude<TCause, { kind: typeof CAUSE.unchanged | typeof CAUSE.requested }>;

/** A feature that ran again in the actuality in progress, with what it wrote. */
export type TRan = Pick<TFeatureTrace, "path" | "generated">;

/** A feature that ran before `lacked`, whose writes it reads, with what it read: it runs again after `lacked`. */
export type TTried = Pick<TFeatureTrace, "path" | "used"> & { readonly lacked: string };

/** A feature that runs again, and why. */
export type TRerun = { path: string; cause: TRerunCause };

/** Where a feature, or a config of a suite, stands in the order that what each reads and writes gives, and why: each one whose writes it reads, with the keys it reads them by (`after`), and those it
 *  forms a cycle with, where each reads what another wrote (`among`). It stands where it is listed where both are empty. */
export type TPlaced = { readonly path: string; readonly after: Readonly<Record<string, readonly string[]>>; readonly among: readonly string[] };
/** How many a placement names of what it follows, before it states how many more there are. */
const NAMED = 3;
const named = (all: readonly string[]): string => (all.length > NAMED ? `${all.slice(0, NAMED).join(", ")} and ${all.length - NAMED} more` : all.join(", "));
/** Returns why a feature or a config stands where it does in its order. */
export function placedSaid({ after, among }: TPlaced): string {
	const follows = Object.entries(after).flatMap(([writer, keys]) => (among.includes(writer) ? [] : [`${writer} (${named(keys)})`]));
	const said = [
		...(follows.length === 0 ? [] : [`after ${named(follows)}, whose writes it reads`]),
		...(among.length === 0 ? [] : [`with ${named(among)}, since each reads what another wrote`]),
	];
	return said.length === 0 ? "where it is listed" : said.join(", and ");
}

/** The digest of each directory outside the repository that a config's steppers keep, by its path from the repository's top. */
export const ExternalSchema = z.record(z.string(), z.string());
export type TExternal = Readonly<z.infer<typeof ExternalSchema>>;

/** A config's last actuality as evidence for a plan: the features it lists, in order, each feature's trace, what holds now, the outcome
 *  that actuality recorded, whether it left a feature untested, when it was recorded, and the directories outside the repository that
 *  it left, against those that hold now. */
export type TEvidence = {
	listed: readonly string[];
	traces: readonly TFeatureTrace[];
	present: TPresent;
	outcome: string;
	untested: boolean;
	age: number;
	external: { recorded: TExternal; present: TExternal };
};

/** The key a feature's read of the whole store states: a read that doesn't name a type, which any write makes stale. */
export const STORE_WIDE = "*";

/** The key of what a feature's steps did outside the store that outlives the feature, such as a file they wrote. No trace holds what a feature reads there, so every feature
 *  reads it, and nothing compares what two runs left there, so it states which run left it. */
export const OUTSIDE_STORE = "outside the store";

/** What a feature recorded of its sources and its store, its trace's `sources`, `used`, `generated` and `recorded`: each source it read with
 *  its digest; each store key it read with what each earlier feature had written under it; and each key it wrote with the digest of what it
 *  wrote. A store key names a record by its typed CURIE, every record of a
 *  type by the type's label, the whole store by `STORE_WIDE`, or what outlives a feature outside the store by `OUTSIDE_STORE`. */
export const StoreTraceSchema = z.object({ sources: z.record(z.string(), z.string()), used: z.record(z.string(), WrittenSchema), generated: WrittenSchema }).strict();
export type TStoreTrace = Pick<TFeatureTrace, "sources" | "used" | "generated">;

/** The trace a feature's end event states: its store trace, with the digest of the feature's own file where its caller read it. */
export const EndedTraceSchema = StoreTraceSchema.extend({ source: z.string().optional() }).strict();
export type TEndedTrace = TStoreTrace & { source?: string };

/** Returns the trace a feature's end states from its store trace and its own file's digest, or undefined where it has no store trace. */
export const endedTrace = (trace: TStoreTrace | undefined, source: string | undefined): TEndedTrace | undefined =>
	trace === undefined || source === undefined ? trace : { ...trace, source };

/** The verb by which a store states a removal to its observer, beside the verbs of a write. */
export const OBSERVED = { removed: "removed" } as const;

/** A record a store writes, as its observer reads it: its edges, and whether its id came from what the write states (`givenBy`) or the store (`made`). */
export type TObservedPart = {
	readonly label: string;
	readonly id?: string;
	readonly edges?: readonly { readonly rel: string; readonly label: string }[];
	readonly givenBy?: object;
	readonly made?: true;
};

/** What a store writes, as its observer reads it: the verb, and each record it writes with what the write states of it, or every record of a
 *  type where `id` is absent. */
export type TObservedWrite = { readonly verb: TWriteVerb | typeof OBSERVED.removed; readonly parts: readonly TObservedPart[] };

/** What a store records in the trace of the feature in flight: a read of a key, a write, and that the store opened empty of the records of `labels`, as a store does whose records don't outlive a feature. */
export type TStoreObserver = { read(key: string): void; wrote(write: TObservedWrite): void; openedEmpty(labels: readonly string[]): void };

/** The trace of a feature in flight: its store's observer, the steppers whose steps it ran, whether a step's effects outlive the feature
 *  outside the store, the files of browser bundles its pages loaded, by name, or that a page of its own loaded what no one observed, and
 *  the trace it states once it ends from the names of actuality's steppers, which key their sources' digest, and the digest of each
 *  source, where its caller read them. */
export type TFeatureEffects = TStoreObserver & {
	ran(stepperName: string, outlives: boolean): void;
	loaded(file: string): void;
	loadedUnseen(): void;
	trace(stepperNames: readonly string[], digest: Readonly<Record<string, string>> | undefined): TStoreTrace;
};
