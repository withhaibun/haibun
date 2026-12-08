/**
 * The files of a suite read through Node's file system: the suite's JSON text, and its records' SQLite file opened read-only, so a reader
 * holds what the suite's supervisor wrote and can't write to it.
 */
import nodeFS from "node:fs";
import type { TSuiteFiles } from "../ports.js";
import { SqliteQuadLayer } from "./sqlite-quad-layer.js";

export const suiteFiles: TSuiteFiles = {
	text: (file) => (nodeFS.existsSync(file) ? nodeFS.readFileSync(file, "utf-8") : undefined),
	store: (file, quads) => (nodeFS.existsSync(file) ? new SqliteQuadLayer({ path: file, wal: false, readOnly: true, bound: quads }) : undefined),
};
