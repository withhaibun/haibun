/**
 * A feature's trace, which records what it read and wrote when it last ran, what holds now, and why a feature runs again: the terms a
 * plan of the features to run reads (`featuresToRun`), and the evidence an actualities file holds of a config's last actuality.
 */

/** What a feature read and wrote when it last ran: whether it passed, the fingerprint of its source, each thing it used with the
 *  fingerprint it read, each thing it generated, and whether its actuality recorded those reads and writes, or its inputs alone. */
export type TFeatureTrace = { path: string; passed: boolean; source: string | undefined; used: Readonly<Record<string, string>>; generated: readonly string[]; recorded: boolean };

/** What holds now: each listed feature's source fingerprint, each input's fingerprint, and the generated things the store still holds. */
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

/** What a feature recorded of its store, its trace's `used`, `generated` and `recorded`: each key it read with the fingerprint it
 *  read, each key it wrote, and whether each stepper it ran declares that its effects stay in the store. A key names a record by its
 *  typed CURIE, every record of a type by the type's label, or the whole store by `STORE_WIDE`. */
export type TStoreTrace = Pick<TFeatureTrace, "used" | "generated" | "recorded">;

/** What a store records in the trace of the feature in flight: a read of a key with the fingerprint it read, and a write of a record, or of
 *  every record of a type where `id` is absent. */
export type TStoreObserver = { read(key: string, fingerprint: string): void; wrote(label: string, id: string | undefined): void };

/** The trace of a feature in flight: its store's observer, the steppers its steps ran, and the trace it states once it ends. */
export type TFeatureEffects = TStoreObserver & { ran(stepperName: string): void; trace(staysInStore: (stepperName: string) => boolean): TStoreTrace };
