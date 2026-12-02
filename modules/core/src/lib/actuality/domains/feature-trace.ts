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
