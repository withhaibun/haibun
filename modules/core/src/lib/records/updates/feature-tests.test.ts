import { expect, it } from "vitest";
import { Access } from "../../domains/access-levels.js";
import { EARL_LABEL, TEST_CASE_KIND, earlDomainDefinitions, waypointTestCase } from "../../domains/earl.js";
import { featureTestId } from "../domains/suite.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./feature-tests.js";

const [update] = updates;
const PLACE = { config: "suite/tests/config.json", path: "/features/a.feature.ts" };
const record = (id: string, name: string, kind: string) => ({ "@type": EARL_LABEL.testCase, id, name, kind, accessLevel: Access.unrestricted });

it("the update of the features' test cases leads from the shape a store held before, which isn't the one the type declares", () => {
	const from = shapesBeforeLevelNames(updates.map((each) => each.from));
	expect(from).toEqual({ [EARL_LABEL.testCase]: "X-J9-YpyyAnQ9IRf7zXa5MnhQjcAH-PdYYux_msNZKE" });
	expect(from[EARL_LABEL.testCase]).not.toBe(shapesBeforeLevelNames(earlDomainDefinitions)[EARL_LABEL.testCase]);
});

it("names a feature's test case by the name it holds, and leaves the test case of a waypoint", () => {
	const waypoint = waypointTestCase("Opened").id;
	expect(update?.named?.(record(`${PLACE.config}#${PLACE.path}`, "First of #2", TEST_CASE_KIND.feature), undefined)).toBe(featureTestId({ ...PLACE, name: "First of #2" }));
	const skipped = record(`${PLACE.config}#/features/a.feature`, "/features/a.feature", TEST_CASE_KIND.feature);
	expect(update?.named?.(skipped, undefined), "one that a skip wrote last").toBe(featureTestId({ config: PLACE.config, path: "/features/a.feature", name: "/features/a" }));
	expect(
		update?.next(
			skipped,
			[],
			() => false,
			() => undefined,
		),
	).toEqual({ ...skipped, name: "/features/a" });
	expect(update?.named?.(record(waypoint, "Opened", TEST_CASE_KIND.waypoint), undefined)).toBe(waypoint);
});
