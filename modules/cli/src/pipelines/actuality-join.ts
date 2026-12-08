/**
 * The join of a supervisor's records of an actuality with the line the child's actualities file holds for it: the records and the file
 * name one fact where the actuality's outcome and digest and each feature's outcome match. A run is joined by its key, which names the
 * records, and by the conditions the file's entry is under.
 */
import { SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import { EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { DigestTextSchema } from "@haibun/core/lib/domains/digest.js";
import type { TStepRecord } from "@haibun/core/lib/actuality/derivations/step-records.js";
import type { TRecordedLines } from "../adapters/actualities.js";

const ACTUALITY_LEVEL = EVENT_TYPE.actuality;

/** Returns each way the level records of an actuality differ from the lines the file holds of it, as text for a person to act on: the
 *  outcome of the actuality, its digest, and the outcome of each feature the records hold. A feature the file doesn't hold is a difference. A run that wrote no level has none. */
export function actualityDifferences(records: Iterable<TStepRecord>, recorded: TRecordedLines): string[] {
	const levels = [...records];
	const found: string[] = [];
	const own = levels.find((record) => record[SEQ_PATH_FIELD.actualityLevel] === ACTUALITY_LEVEL);
	if (own === undefined) return [];
	if (own[SEQ_PATH_FIELD.actionStatus] !== recorded.actuality.status)
		found.push(`the actuality ended ${String(own[SEQ_PATH_FIELD.actionStatus])} in the records and ${recorded.actuality.status} in the actualities file`);
	const stated = own[SEQ_PATH_FIELD.digest];
	const digest = stated === undefined ? undefined : DigestTextSchema.parse(stated);
	if (JSON.stringify(digest) !== JSON.stringify(recorded.actuality.digest)) found.push("the actuality's digest in the records isn't the digest the actualities file holds");
	for (const record of levels.filter((one) => one[SEQ_PATH_FIELD.actualityLevel] === EVENT_TYPE.feature)) {
		const at = String(record[SEQ_PATH_FIELD.path]);
		const status = recorded.features[at];
		if (status !== record[SEQ_PATH_FIELD.actionStatus])
			found.push(`the feature ${at} ended ${String(record[SEQ_PATH_FIELD.actionStatus])} in the records and ${status ?? "isn't held"} in the actualities file`);
	}
	return found;
}
