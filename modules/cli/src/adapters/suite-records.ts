/**
 * The store of a suite's records: a SQLite file that outlives the suite, so a later suite opens it and holds what each earlier one wrote.
 */
import nodeFS from "node:fs";
import path from "node:path";
import { SqliteQuadLayer } from "@haibun/core/lib/records/adapters/sqlite-quad-layer.js";
import type { TSuiteRecordsStore } from "../ports.js";

/** Opens the SQLite file `file` with a write-ahead log, creating its directory where it isn't there, as a store of at most `quads` quads. */
export const suiteRecordsStore: TSuiteRecordsStore = (file, quads) => {
	nodeFS.mkdirSync(path.dirname(file), { recursive: true });
	return new SqliteQuadLayer({ path: file, wal: true, readOnly: false, bound: quads });
};
