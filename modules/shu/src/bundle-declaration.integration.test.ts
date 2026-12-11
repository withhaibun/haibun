/**
 * What a changed source selects from the tests that read a built bundle. Each of those tests is declared beside the entries of the bundle
 * it reads (`modules/shu/scripts/bundles.ts`), and what a build reached is what its metafile states, since a test that reads an artifact
 * imports nothing of what the artifact holds: `vitest related` over `zcap-signer.ts` can't reach the report's test by following imports, and
 * `cf7dec1b6` shipped a broken report bundle while every test it did reach passed.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { ensureBuilt, testsForChangedSources } from "@haibun/tooling/bundles.js";
import { SHU_BUNDLES, SHU_ROOT } from "../scripts/bundles.ts";

/** The time to build every bundle of the page: a selection reads what a build recorded, and a build isn't a unit check. */
const BUNDLES_BUILD_TIMEOUT_MS = 120_000;

/** The report's test and the budget test, as `vitest related` takes them: paths from the repository's root, sorted. */
const REPORT_TEST = "modules/shu/src/polymorphic-report.integration.test.ts";
const BUDGET_TEST = "modules/shu/src/page-bundles.integration.test.ts";

describe("a built bundle's tests are selected by the sources its entries reach", () => {
	beforeAll(async () => {
		await ensureBuilt(SHU_ROOT, SHU_BUNDLES);
	}, BUNDLES_BUILD_TIMEOUT_MS);

	it(
		"runs the report's test for a change to the page's signer, and the budget test beside it",
		async () => {
			const selected = await testsForChangedSources(SHU_ROOT, SHU_BUNDLES, ["modules/shu/src/page/authority/delegation/adapters/zcap-signer.ts"]);
			expect(selected, "the tests that read a bundle built from the page's signer").toEqual([BUDGET_TEST, REPORT_TEST]);
		},
		BUNDLES_BUILD_TIMEOUT_MS,
	);

	it(
		"selects nothing for a source no entry reads, since the budget test imports the build script itself",
		async () => {
			// `scripts/bundles.ts` builds the bundles without being one of their sources, and `vitest related` reaches the budget test from it directly.
			expect(await testsForChangedSources(SHU_ROOT, SHU_BUNDLES, ["modules/shu/scripts/bundles.ts"]), "no bundle's entries read their own build script").toEqual([]);
		},
		BUNDLES_BUILD_TIMEOUT_MS,
	);
});
