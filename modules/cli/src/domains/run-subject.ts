/** The test subject of a run: what its assertions name as the config that ran, or the suite. */
import type { TTestSubjectKind } from "@haibun/core/lib/domains/earl.js";

/** The test subject of a run: the config it executes, or the suite that runs configs. */
export type TRunSubject = { id: string; kind: TTestSubjectKind; sourcePath?: string };

/** Returns the test subject of a run of a config or suite file: named by `sourcePath`, its source path, where a package that states its repository holds it,
 *  so two checkouts of one repository name it alike, and else by `unpackaged`, its path outside a package. */
export const runSubjectOf = (sourcePath: string | undefined, unpackaged: string, kind: TTestSubjectKind): TRunSubject =>
	sourcePath === undefined ? { id: unpackaged, kind } : { id: sourcePath, kind, sourcePath };
