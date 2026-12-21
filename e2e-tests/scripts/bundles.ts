#!/usr/bin/env node
/**
 * The browser bundle of once-pages: a page, and in a chunk the view the page loads when its reader opens it.
 * `npm run build` runs this file (`node scripts/bundles.ts once-pages`).
 */
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runBundleScript, type TBundle } from "@haibun/tooling/bundles.js";

/** The package root: each bundle's paths are relative to this folder. */
const E2E_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PAGE = "once-pages/page";

const ONCE_PAGES: readonly TBundle[] = [
	{
		entryPoints: [{ out: "page", in: `${PAGE}/page.ts` }],
		outdir: "once-pages/files/site",
		splitting: { chunkDir: "chunks" },
		sourcemap: false,
		copies: { "index.html": `${PAGE}/index.html` },
	},
];

await runBundleScript(E2E_ROOT, { "once-pages": ONCE_PAGES });
