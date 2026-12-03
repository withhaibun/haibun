/**
 * The targets a feature names by a test id it registers, where a target the page states as a concern (`prefix:name`, from its
 * element's `data-concern`) is found without one. A baseline records today's registrations, which shrink as each feature moves
 * its targets to concerns as it is touched.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TFound } from "./baseline.js";

/** A registration of test ids: a call of `registerTestIds`, or a line that sets a name in the `page-test-id` domain. */
const TEST_ID_REGISTRATION = /\bregisterTestIds\(|\bas page-test-id\b|\bDOMAIN_PAGE_TEST_ID\b/g;

/** The finding of a feature that registers a test id to name a target. */
export const REGISTERS_TEST_IDS = "registers a test id to name a target";

/** Returns each registration of test ids in the feature sources `features`, by their paths from `repository`, with its line. */
export function testIdRegistrationFindings(repository: string, features: readonly string[]): TFound[] {
	return features.flatMap((file) =>
		readFileSync(join(repository, file), "utf8")
			.split("\n")
			.flatMap((text, at) => [...text.matchAll(TEST_ID_REGISTRATION)].map(() => ({ file, finding: REGISTERS_TEST_IDS, line: at + 1 }))),
	);
}
