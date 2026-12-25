#!/usr/bin/env node
/**
 * The tests that read a bundle built from the changed files named as arguments, or that scan the page's sources where one of those changed,
 * one path per line: the tooling pre-commit hook runs what this prints under `vitest related`, which can't reach a test that reads a
 * build artifact, or a source as text, by following imports.
 * `modules/shu/scripts/bundles.ts` states which test reads which bundle, and `@haibun/tooling/bundles.js` gives what a change selects,
 * reading the reachability each build leaves in its metafile. Run it as `node scripts/bundle-tests.ts <changed file>...` from this repository's root.
 */
import { trackedFiles } from "@haibun/core/lib/adapters/listed-files.js";
import { testsForChangedSources } from "@haibun/tooling/bundles.js";
import { SHU_BUNDLES, SHU_ROOT } from "../modules/shu/scripts/bundles.ts";

const PAGE_SOURCES = "modules/shu/src/page/";
/** The tests that read every source of the page, such as the scan for names the catalog doesn't declare (CR4), as a git pathspec. */
const PAGE_SCANS = ":(glob)modules/shu/src/test/*.integration.test.ts";

const changed = process.argv.slice(2);
const scans = changed.some((file) => file.startsWith(PAGE_SOURCES)) ? trackedFiles(process.cwd(), PAGE_SCANS) : [];
for (const test of [...(await testsForChangedSources(SHU_ROOT, SHU_BUNDLES, changed)), ...scans]) console.log(test);
