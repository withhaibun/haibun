/**
 * shu's views driven through web-playwright's steps alone. A shu source doesn't import a page driver and doesn't wait for a
 * length of time, a view's inspect() is called only by the view's own code, and each wayfare of the waypoints of shu's
 * views calls only core's and web-playwright's steps, and the one step of shu that opens a view at an address as a link does.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { described, REPOSITORY_SCAN_MS, type TFound } from "@haibun/core/lib/test/baseline.js";
import { importsOf, parsedSource, sourceFiles, TEST_MODULE } from "@haibun/core/lib/test/repository-files.js";
import { asExpandedFeatures } from "@haibun/core/lib/test/resolver-features.js";
import { createSteppers } from "@haibun/core/lib/domains/util.js";
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { FEATURE_HEADING, WAYPOINT_KEYWORD } from "@haibun/core/lib/domains/feature-headings.js";
import { Resolver } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import WebPlaywright from "@haibun/web-playwright";
import ShuStepper from "./shu-stepper.js";
import { DOMAIN_PAGE_LOCATOR } from "@haibun/web-playwright/domains.js";
import { backgrounds } from "../waypoints/backgrounds/views.feature.ts";

const REPOSITORY = join(import.meta.dirname, "..", "..", "..");
const SHU_SOURCE = "modules/shu/src";
/** The code of shu's views, which alone calls a view's inspect(). */
const VIEW_CODE = "modules/shu/src/page/";
/** The page driver web-playwright holds, and its own module, which a shu source reaches only through web-playwright's steps. */
const PAGE_DRIVERS = [/^playwright(-core)?$/, /^@playwright\//, /^@haibun\/web-playwright(\/web-playwright(-stepper)?(\.js)?)?$/];
/** A wait for a length of time: Playwright's own, or a loop that reads again after one. */
const TIMED_WAITS = [/\bwaitForTimeout\(/g, /\bpollUntil\(/g];
const INSPECT_CALL = /\.inspect\(\)/g;
/** The steppers whose steps a waypoint of shu's views calls: core's and web-playwright's. */
const GENERIC_STEPPERS = [Haibun, VariablesStepper, WayfareStepper, LogicStepper, WebPlaywright];
/** The one step of shu that a waypoint of its views calls: the step that opens a view at an address, which returns the link a page follows and drives no view itself. */
const SHOWS_A_VIEW = { stepperName: ShuStepper.name, actionName: "showView" } as const satisfies { stepperName: string; actionName: keyof ShuStepper["steps"] };
/** The lines of a wayfare that are its own and not a step it calls: its heading and the waypoint it states. */
const NOT_A_CALL = new RegExp(`^(${FEATURE_HEADING.wayfare}:|${WAYPOINT_KEYWORD} )`);
/** A line written as a sentence, which is prose. */
const PROSE = /^[A-Z].*[.!?:;]$/;

const shuFiles = readdirSync(join(REPOSITORY, SHU_SOURCE), { recursive: true, encoding: "utf-8" })
	.filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
	.map((path) => `${SHU_SOURCE}/${path}`);
const products = sourceFiles(REPOSITORY, [SHU_SOURCE]);
const occurrences = (file: string, pattern: RegExp): number => [...readFileSync(join(REPOSITORY, file), "utf-8").matchAll(pattern)].length;
const found = (files: readonly string[], finding: string, count: (file: string) => number): TFound[] =>
	files.flatMap((file) => Array.from({ length: count(file) }, () => ({ file, finding })));

describe(
	"shu's views driven through web-playwright's steps",
	() => {
		it("holds a page driver only in web-playwright, waits for a state the page exposes, and leaves inspect() to a view's code", () => {
			const fix = "drive the view through web-playwright's steps and the waypoints of shu's views, and wait for a state the view exposes";
			const findings = [
				...found(
					products,
					"imports a page driver",
					(file) => importsOf(parsedSource(REPOSITORY, file)).filter(({ specifier }) => PAGE_DRIVERS.some((driver) => driver.test(specifier))).length,
				),
				...found(products, "waits for a length of time", (file) => TIMED_WAITS.reduce((sum, wait) => sum + occurrences(file, wait), 0)),
				...found(
					shuFiles.filter((file) => TEST_MODULE.test(file) || !file.startsWith(VIEW_CODE)),
					"calls a view's inspect()",
					(file) => occurrences(file, INSPECT_CALL),
				),
			];
			expect(described(findings), fix).toEqual([]);
		});

		it("states the locator of a view as the locator itself, since Playwright reads a locator in quotes as text to look for", () => {
			const lines = Object.values(backgrounds).flatMap((stated) => (typeof stated === "string" ? stated.split("\n") : stated));
			expect(lines.filter((line) => typeof line === "string" && line.includes(typedTerm(DOMAIN_PAGE_LOCATOR, '"').slice(0, -1)))).toEqual([]);
		});

		it("calls only core's and web-playwright's steps, and shu's step that shows a view, in the wayfares of the waypoints of shu's views", () => {
			const calls = Object.values(backgrounds)
				.flatMap((lines) => (typeof lines === "string" ? lines.split("\n") : lines))
				.filter((line): line is string => typeof line === "string" && !NOT_A_CALL.test(line) && !PROSE.test(line));
			const resolver = new Resolver(createSteppers([...GENERIC_STEPPERS, ShuStepper]), []);
			const resolved = resolver.resolveStepsFromFeatures(asExpandedFeatures(calls.map((content) => ({ path: "/features/shu-views.feature", content }))));
			expect(
				resolved
					.flatMap(({ featureSteps }) => featureSteps.map(({ action }) => action))
					.filter(
						({ stepperName, actionName }) =>
							!GENERIC_STEPPERS.some((stepper) => stepper.name === stepperName) && !(stepperName === SHOWS_A_VIEW.stepperName && actionName === SHOWS_A_VIEW.actionName),
					)
					.map(({ stepperName, actionName }) => `${stepperName}.${actionName}`),
			).toEqual([]);
		});
	},
	REPOSITORY_SCAN_MS,
);
