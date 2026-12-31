/**
 * A feature's trace as the store states it: the fields its level record states, each version of a source it used, its own file's among
 * them, and each read of a store key it made.
 */
import { contentAddress } from "../../domains/content-address.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { ReachedTypesSchema, WrittenSchema, type TEndedTrace, type TFeatureTrace, type TUntested } from "../domains/feature-trace.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { SOURCE_VERSION_FIELD, STORE_READ_EDGE, STORE_READ_FIELD, type TStoreRead } from "../domains/trace-records.js";
import { NODE_KEY, referenceTo, type TNode } from "../../records/domains/unit.js";

/** The id of the version of `source` at `digest`, which every feature that read the source at that digest names. */
export const sourceVersionId = (source: string, digest: string): string => contentAddress(SOURCE_VERSION_LABEL, [source, digest]);

/** The id of a feature's read of `key`, by the id of the feature's level record. */
export const storeReadId = (feature: string, key: string): string => contentAddress(STORE_READ_LABEL, [feature, key]);

/** Each source a trace states with its digest: each source it read, and the feature's own file at `path` where the trace states its digest. */
const versionsOf = (path: string, trace: TEndedTrace): [string, string][] => [
	...Object.entries(trace.sources),
	...(trace.source === undefined ? [] : [[path, trace.source] as [string, string]]),
];

/** The fields the level record of the feature at `path` states of its trace and of the line it stopped at untested. */
export const tracedFields = (path: string, trace: TEndedTrace | undefined, untested: TUntested | undefined): Record<string, unknown> => ({
	...(trace === undefined
		? {}
		: {
				[SEQ_PATH_EDGE.used]: versionsOf(path, trace).map(([source, digest]) => referenceTo(SOURCE_VERSION_LABEL, sourceVersionId(source, digest))),
				[SEQ_PATH_FIELD.generatedKeys]: JSON.stringify(trace.generated),
				[SEQ_PATH_FIELD.reachedTypes]: JSON.stringify(trace.types),
			}),
	...(untested === undefined ? {} : { [SEQ_PATH_FIELD.untestedLine]: untested.line, [SEQ_PATH_FIELD.untestedWhy]: untested.why }),
});

/** A feature's level record, as its trace's records name it: its id and its file's path. */
export type TTracedFeature = { id: string; path: string };

/** The records a feature's trace states beside its level record, written at `at` (an ISO time) at `level`: each version of a source it
 *  used, and each read of a store key it made, with what each earlier feature had written under it. */
export function traceNodes(feature: TTracedFeature, trace: TEndedTrace, level: AccessLevel, at: string): TNode[] {
	const leveled = { accessLevel: level, generatedAtTime: at };
	const versions = versionsOf(feature.path, trace).map(([source, digest]) => ({
		[NODE_KEY.type]: SOURCE_VERSION_LABEL,
		[SOURCE_VERSION_FIELD.id]: sourceVersionId(source, digest),
		[SOURCE_VERSION_FIELD.source]: source,
		[SOURCE_VERSION_FIELD.digest]: digest,
		...leveled,
	}));
	const reads = Object.entries(trace.used).map(([key, written]) => ({
		[NODE_KEY.type]: STORE_READ_LABEL,
		[STORE_READ_FIELD.id]: storeReadId(feature.id, key),
		[STORE_READ_FIELD.key]: key,
		...(Object.keys(written).length === 0 ? {} : { [STORE_READ_FIELD.writtenBy]: JSON.stringify(written) }),
		[STORE_READ_EDGE.isPartOf]: referenceTo(SEQ_PATH_LABEL, feature.id),
		...leveled,
	}));
	return [...versions, ...reads];
}

/** What a feature read and wrote as it last ran, as its level record and the store reads that are part of it state it. */
export type TStoredTrace = Pick<TFeatureTrace, "path" | "passed" | "used" | "generated" | "types">;

/** Whether a feature's level record states a trace: a feature that ran without one states neither what it wrote nor the types it reached. */
export const statesTrace = (level: Readonly<Record<string, unknown>>): boolean =>
	[SEQ_PATH_FIELD.generatedKeys, SEQ_PATH_FIELD.reachedTypes].every((field) => typeof level[field] === "string");

/** Returns the trace that the level record `level` of a feature, which states one (`statesTrace`), and `reads`, the store reads that are part of it, state. */
export const storedTrace = (level: Readonly<Record<string, unknown>>, reads: readonly TStoreRead[]): TStoredTrace => ({
	path: String(level[SEQ_PATH_FIELD.path]),
	passed: level[SEQ_PATH_FIELD.actionStatus] === RECORDED_STATUS.completed,
	used: Object.fromEntries(reads.map((read) => [read.key, read.writtenBy === undefined ? {} : WrittenSchema.parse(JSON.parse(read.writtenBy))])),
	generated: WrittenSchema.parse(JSON.parse(String(level[SEQ_PATH_FIELD.generatedKeys]))),
	types: ReachedTypesSchema.parse(JSON.parse(String(level[SEQ_PATH_FIELD.reachedTypes]))),
});

/** Returns the traces of two features of one file, `later` having run after `earlier`, as the file's: what either read, apart from what the file wrote itself, and the last each wrote under each key. The
 *  file passed where both did. */
export function traceOfFile(earlier: TStoredTrace, later: TStoredTrace): TStoredTrace {
	const { path } = earlier;
	const used = { ...earlier.used };
	for (const [key, written] of Object.entries(later.used)) {
		const { [path]: own, ...others } = written;
		if (own === undefined || Object.keys(others).length > 0) used[key] = { ...used[key], ...others };
	}
	const either = (did: keyof TStoredTrace["types"]): string[] => [...new Set([...earlier.types[did], ...later.types[did]])].sort();
	return {
		path,
		passed: earlier.passed && later.passed,
		used,
		generated: { ...earlier.generated, ...later.generated },
		types: { used: either("used"), generated: either("generated") },
	};
}
