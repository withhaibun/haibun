/**
 * A feature's trace, which records what it read and wrote when it last ran, what holds now, and why a feature runs again: the terms a
 * plan of the features to run reads (`featuresToRun`), and the evidence an actualities file holds of a config's last actuality.
 */

/** What a feature read and wrote when it last ran: whether it passed, the fingerprint of its source, each source it read with the digest
 *  it read (`prov:used` of the code: the dependency roots every feature reads, each stepper whose steps it ran, and the browser bundles
 *  a page it loaded read), each store key it read with the feature that wrote what it read, each thing it generated, and whether its
 *  actuality recorded its store reads and writes whole. */
export type TFeatureTrace = {
	path: string;
	passed: boolean;
	source: string | undefined;
	sources: Readonly<Record<string, string>>;
	used: Readonly<Record<string, string>>;
	generated: readonly string[];
	recorded: boolean;
};

/** The writer a store read states where no feature of its actuality wrote the key before the read: the store held it from actuality's
 *  start, as the steppers' sources derive it, or didn't hold it. */
export const READ_AS_STARTED = "";

/** What holds now: each listed feature's source fingerprint, each source's digest, and the generated things the store holds as actuality
 *  starts. A store that starts empty with each actuality holds none. */
export type TPresent = { sources: Readonly<Record<string, string>>; fingerprints: Readonly<Record<string, string>>; held: ReadonlySet<string> };

/** Why a feature runs again: it has a trace yet to be recorded, it last failed, its source changed, an input it read changed, a feature
 *  that informed it runs again, or a feature that runs again reads output of it that the store has lost. */
export const RERUN = { untraced: "untraced", failed: "failed", source: "source", input: "input", informed: "informed", provides: "provides" } as const;

/** A feature that runs again, why, and what that names: the input that changed, the feature that informed it, or the feature that reads its output. */
export type TRerun = { path: string; why: (typeof RERUN)[keyof typeof RERUN]; of?: string };

/** A config's last actuality as evidence for a plan: the features it lists, in order, each feature's trace, what holds now, the outcome
 *  that actuality recorded, and whether it left a feature untested. */
export type TEvidence = { listed: readonly string[]; traces: readonly TFeatureTrace[]; present: TPresent; outcome: string; untested: boolean };

/** The key a feature's read of the whole store states: a read that doesn't name a type, which any write makes stale. */
export const STORE_WIDE = "*";

/** What a feature recorded of its sources and its store, its trace's `sources`, `used`, `generated` and `recorded`: each source it read with
 *  its digest; each store key it read with the feature that wrote what it read, or `READ_AS_STARTED`; each key it wrote; and whether each
 *  stepper whose steps acted declares that its effects stay in the store. A store key names a record by its typed CURIE, every record of a
 *  type by the type's label, or the whole store by `STORE_WIDE`. */
export type TStoreTrace = Pick<TFeatureTrace, "sources" | "used" | "generated" | "recorded">;

/** What a store records in the trace of the feature in flight: a read of a key, a write of a record, or of every record of a type where
 *  `id` is absent, and that the store opened empty of the records of `labels`, as a store does whose records don't outlive a feature. */
export type TStoreObserver = { read(key: string): void; wrote(label: string, id: string | undefined): void; openedEmpty(labels: readonly string[]): void };

/** A stepper of actuality as a feature's trace reads it: its name, which keys its sources' digest, and whether its effects stay in the store. */
export type TTracedStepper = { name: string; effectsStayInStore: boolean };

/** The trace of a feature in flight: its store's observer, the steppers whose steps it ran, whether each acted, and the trace it states once
 *  it ends from actuality's steppers and the digest of each source, where its caller read them. */
export type TFeatureEffects = TStoreObserver & {
	ran(stepperName: string, acted: boolean): void;
	trace(steppers: readonly TTracedStepper[], digest: Readonly<Record<string, string>> | undefined): TStoreTrace;
};
