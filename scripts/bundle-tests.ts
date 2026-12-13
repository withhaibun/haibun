#!/usr/bin/env node
/**
 * The tests that read a bundle built from the changed files named as arguments, one path per line: the tooling pre-commit hook runs what
 * this prints under `vitest related`, which can't reach a test that reads a build artifact by following the artifact's sources.
 * `modules/shu/scripts/bundles.ts` states which test reads which bundle, and `@haibun/tooling/bundles.js` gives what a change selects,
 * reading the reachability each build leaves in its metafile. Run it as `node scripts/bundle-tests.ts <changed file>...` from this repository's root.
 */
import { testsForChangedSources } from "@haibun/tooling/bundles.js";
import { SHU_BUNDLES, SHU_ROOT } from "../modules/shu/scripts/bundles.ts";

for (const test of await testsForChangedSources(SHU_ROOT, SHU_BUNDLES, process.argv.slice(2))) console.log(test);
