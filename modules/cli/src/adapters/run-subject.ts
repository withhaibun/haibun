/** The test subject of a run of a config or suite file, by the source that holds the file on this host. */
import { runSubjectOf, type TRunSubject } from "../domains/run-subject.js";
import { sourcePathOfFile, unpackagedPathOf } from "@haibun/core/lib/adapters/source-files.js";
import type { TTestSubjectKind } from "@haibun/core/lib/domains/earl.js";

/** Returns the test subject of a run of the config or suite file at `file`. */
export const runSubject = (file: string, kind: TTestSubjectKind): TRunSubject => runSubjectOf(sourcePathOfFile(file), unpackagedPathOf(file), kind);
