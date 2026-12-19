/**
 * A repository's store of records: a SQLite file that outlives each run, so a later run opens it and holds what each earlier one wrote.
 */
import nodeFS from "node:fs";
import path from "node:path";
import { SqliteQuadLayer } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import { RECORDS_STORE_BOUND } from "@haibun/core/lib/records/domains/suite.js";
import type { TRecordsStore } from "../ports.js";

/** Opens the SQLite file `file` with a write-ahead log as a store of at most `RECORDS_STORE_BOUND` quads, creating its directory where a
 *  run that writes it finds none. */
export const recordsStore: TRecordsStore = (file, readOnly) => {
	if (!readOnly) nodeFS.mkdirSync(path.dirname(file), { recursive: true });
	return new SqliteQuadLayer({ path: file, wal: true, readOnly, bound: RECORDS_STORE_BOUND });
};
