/**
 * A feature's trace as the store states it: the fields its level record states, each version of a source it used, its own file's among
 * them, and each read of a store key it made.
 */
import { contentAddress } from "../../domains/content-address.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { SEQ_PATH_LABEL, SOURCE_VERSION_LABEL, STORE_READ_LABEL } from "../../domains/record-labels.js";
import { READ_AS_STARTED, type TEndedTrace, type TUntested } from "../domains/feature-trace.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { SOURCE_VERSION_FIELD, STORE_READ_EDGE, STORE_READ_FIELD } from "../domains/trace-records.js";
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
				[SEQ_PATH_FIELD.generatedKeys]: [...trace.generated],
				[SEQ_PATH_FIELD.recordsWhole]: trace.recorded,
			}),
	...(untested === undefined ? {} : { [SEQ_PATH_FIELD.untestedLine]: untested.line, [SEQ_PATH_FIELD.untestedWhy]: untested.why }),
});

/** A feature's level record, as its trace's records name it: its id, its actuality feature and its file's path. */
export type TTracedFeature = { id: string; actuality: string; path: string };

/** The records a feature's trace states beside its level record, written at `at` (an ISO time) at `level`: each version of a source it
 *  used, and each read of a store key it made, with the path of the feature whose write the read returned. */
export function traceNodes(feature: TTracedFeature, trace: TEndedTrace, level: AccessLevel, at: string): TNode[] {
	const leveled = { accessLevel: level, generatedAtTime: at };
	const versions = versionsOf(feature.path, trace).map(([source, digest]) => ({
		[NODE_KEY.type]: SOURCE_VERSION_LABEL,
		[SOURCE_VERSION_FIELD.id]: sourceVersionId(source, digest),
		[SOURCE_VERSION_FIELD.source]: source,
		[SOURCE_VERSION_FIELD.digest]: digest,
		...leveled,
	}));
	const reads = Object.entries(trace.used).map(([key, writer]) => ({
		[NODE_KEY.type]: STORE_READ_LABEL,
		[STORE_READ_FIELD.id]: storeReadId(feature.id, key),
		[STORE_READ_FIELD.key]: key,
		...(writer === READ_AS_STARTED ? {} : { [STORE_READ_FIELD.writtenBy]: writer }),
		[STORE_READ_FIELD.actuality]: feature.actuality,
		[STORE_READ_EDGE.isPartOf]: referenceTo(SEQ_PATH_LABEL, feature.id),
		...leveled,
	}));
	return [...versions, ...reads];
}
