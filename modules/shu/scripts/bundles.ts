#!/usr/bin/env node
/**
 * shu's browser bundles. The served page loads its bundle, and the graph view's as the reader opens it, with chunks: the code of
 * a rare path, and what the two share, so the graph view loads its scene alone. A report inlines one bundle whole, as a module
 * script without imports: the page's, or the page's with the graph's views. `npm run build` runs this file (`node scripts/bundles.ts page`),
 * and `src/page-bundles.integration.test.ts` holds each to its budget.
 */
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HAIBUN_SOURCE, runBundleScript, type TBundle } from "@haibun/tooling/bundles.js";
import { BUNDLE_NAMES, PAGE_CHUNK_DIR } from "../src/domains/bundle-files.ts";
import { BUNDLE_DIRS } from "../src/ports.ts";

/** The package root: each bundle's paths are relative to this folder. */
export const SHU_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const APP = "entries/shu-app.ts";
const POLYMORPHIC = "entries/polymorphic-bundle.ts";
const APP_WITH_GRAPH = "entries/report-graph-bundle.ts";
/** Each bundle reads the source of the workspace modules it imports, as shu's tests do, so its budget measures them as edited. */
const SOURCE = [HAIBUN_SOURCE];
/** The test that builds each bundle of the page and holds it to its budget, its one copy of core and its inlined lazy loads. */
const BUDGET_TEST = "src/page-bundles.integration.test.ts";
/** The test that opens a report from its file: the report's writer inlines the built whole bundles, so it reads what this build writes. */
const REPORT_TEST = "src/polymorphic-report.integration.test.ts";

export const SHU_BUNDLES: readonly TBundle[] = [
	{
		entryPoints: [
			{ out: BUNDLE_NAMES.page, in: APP },
			{ out: BUNDLE_NAMES.polymorphic, in: POLYMORPHIC },
		],
		outdir: BUNDLE_DIRS.page,
		splitting: { chunkDir: PAGE_CHUNK_DIR },
		sourcemap: true,
		conditions: SOURCE,
		testedBy: [BUDGET_TEST],
	},
	{ entryPoints: [{ out: BUNDLE_NAMES.report, in: APP }], outdir: BUNDLE_DIRS.whole, splitting: false, sourcemap: false, conditions: SOURCE, testedBy: [REPORT_TEST, BUDGET_TEST] },
	{
		entryPoints: [{ out: BUNDLE_NAMES.reportWithGraph, in: APP_WITH_GRAPH }],
		outdir: BUNDLE_DIRS.whole,
		splitting: false,
		sourcemap: false,
		conditions: SOURCE,
		testedBy: [REPORT_TEST, BUDGET_TEST],
	},
];

if (process.argv[1] === fileURLToPath(import.meta.url)) await runBundleScript(SHU_ROOT, { page: SHU_BUNDLES });
