/**
 * Opens a repository's store of records: the quads of one SQLite file, which a suite's supervisor and a direct run write, and which outlive
 * each run. Its bound is its own, whatever bound an instance's store of quads states.
 */
import nodeFS from "node:fs";
import path from "node:path";
import { SqliteQuadLayer } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import { EVIDENCE_DEFINITIONS } from "@haibun/core/lib/actuality/domains/recorded-evidence.js";
import { storedShapes } from "@haibun/core/lib/records/domains/stored-shapes.js";
import { RECORDS_STORE_BOUND } from "@haibun/core/lib/records/domains/suite.js";
import type { TRecordsStore } from "../ports.js";

/** Opens the SQLite file `file` with a write-ahead log as a store of at most `RECORDS_STORE_BOUND` quads. A file that isn't there is made, and
 *  one of another layout, or that holds evidence of another shape, starts again empty, since a run of each config writes its evidence again. */
export const recordsStore: TRecordsStore = (file) => {
	nodeFS.mkdirSync(path.dirname(file), { recursive: true });
	return new SqliteQuadLayer({ path: file, wal: true, disposable: true, bound: RECORDS_STORE_BOUND, shapes: storedShapes(EVIDENCE_DEFINITIONS) });
};
