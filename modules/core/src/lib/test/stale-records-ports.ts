/**
 * The ports of a read of the staleness of records in a test: a read as the instance runs within the call in force. A test that runs
 * without a caller reads every record already, so it reads in place of the instance; a test of the instance's read passes
 * `runReadingAsTheInstance` itself.
 */
import type { TStaleRecordsPorts } from "../records/pipelines/stale-reads.js";

/** The ports of a read of `store`, whose types `domains` declare, whose read as the instance runs within the call in force. */
export const directStaleRecordsPorts = (store: TStaleRecordsPorts["store"], domains: TStaleRecordsPorts["domains"] = {}): TStaleRecordsPorts => ({
	store,
	domains,
	asInstance: (read) => read(),
});
