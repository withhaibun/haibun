/**
 * The ports of a read of the staleness and the task states of records in a test: a read as the instance runs within the call in force. A test that runs
 * without a caller reads every record already, so it reads in place of the instance; a test of the instance's read passes
 * `runReadingAsTheInstance` itself.
 */
import type { TTaskStatesPorts } from "../records/pipelines/task-states.js";

/** The ports of a read of `store`, whose types `domains` declare, whose read as the instance runs within the call in force, and which holds no
 *  files a record names. */
export const directStaleRecordsPorts = (store: TTaskStatesPorts["store"], domains: TTaskStatesPorts["domains"] = {}): TTaskStatesPorts => ({
	store,
	domains,
	asInstance: (read) => read(),
	files: undefined,
	now: () => Date.now(),
});
