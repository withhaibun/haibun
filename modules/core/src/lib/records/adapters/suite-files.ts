/**
 * The files of a suite read through Node's file system: the suite's JSON text, and its records' SQLite file opened read-only, so a reader
 * holds what the suite's supervisor wrote and can't write to it.
 */
import nodeFS from "node:fs";
import { namesPackage } from "../../actuality/domains/actuality.js";
import { packageLocation } from "../../adapters/workspace-lib.js";
import type { TSuiteFiles } from "../ports.js";
import { SqliteQuadLayer } from "./sqlite-quad-layer.js";

export const suiteFiles: TSuiteFiles = {
	located: (named) => (namesPackage(named) ? packageLocation(named, process.cwd(), nodeFS) : named),
	text: (file) => (nodeFS.existsSync(file) ? nodeFS.readFileSync(file, "utf-8") : undefined),
	store: (file, quads) => (nodeFS.existsSync(file) ? new SqliteQuadLayer({ path: file, wal: false, readOnly: true, bound: quads }) : undefined),
};
