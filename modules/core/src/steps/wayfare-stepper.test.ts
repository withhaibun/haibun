import { describe, it, expect } from "vitest";

import { untitledWayfareRefusal, waypointStatedTwiceRefusal, WayfareStepper } from "./wayfare-stepper.js";
import { cycleStated } from "../lib/actuality/derivations/feature-waypoints.js";
import { TEST_BASE } from "../lib/test/resolver-features.js";
import { getDefaultWorld, passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { DOMAIN_WAYPOINT_ARGUMENT } from "../lib/domains/domains.js";
import { Resolver } from "../lib/actuality/pipelines/resolver.js";
import { FEATURE_HEADING, wayfareHeading } from "../lib/domains/feature-headings.js";

describe("WayfareStepper", () => {
	/** A WayfareStepper set in a world, as a run sets it. */
	const wayfareStepper = async (): Promise<WayfareStepper> => {
		const stepper = new WayfareStepper();
		await stepper.setWorld(getDefaultWorld(), [stepper]);
		return stepper;
	};
	const background = (lines: string[]): ConstructorParameters<typeof Resolver>[1][number] => ({
		base: "",
		name: "login",
		path: "/backgrounds/login.feature",
		content: lines.join("\n"),
	});

	describe("a waypoint's rule", () => {
		it("holds its outcome, its description, its pattern, in which each placeholder that doesn't name a domain takes a waypoint argument, its proof, its wayfare and its line", async () => {
			const stepper = await wayfareStepper();
			new Resolver([stepper], [background([wayfareHeading("Log in"), 'given loggedIn as "true"', 'waypoint Is logged in as {user} with variable loggedIn is "true"'])]);
			const source = { path: "/backgrounds/login.feature" };
			expect(stepper.steps.apply.rules()).toEqual([
				{
					outcome: "Is logged in as {user}",
					description: "Log in",
					library: "/backgrounds/login.feature",
					pattern: `Is logged in as {user: ${DOMAIN_WAYPOINT_ARGUMENT}}`,
					proof: [{ in: 'variable loggedIn is "true"', source }],
					wayfare: [{ in: 'given loggedIn as "true"', source: { ...source, lineNumber: 2 } }],
					source: { ...source, lineNumber: 3 },
				},
			]);
		});

		it("isn't stated by an example in a background's code block, as one in a feature's isn't", async () => {
			const stepper = await wayfareStepper();
			const { backgroundWarnings } = new Resolver([stepper], [background(["```", wayfareHeading("Log in"), "waypoint Is logged in", "a line no step matches", "```"])]);
			expect(stepper.steps.apply.rules()).toEqual([]);
			expect(backgroundWarnings).toEqual([]);
		});

		it("applies in the feature that states it, so two features state the same outcome", async () => {
			const feature = (path: string) => ({
				path,
				content: [wayfareHeading("Set it"), 'given it as "yes"', 'waypoint It is set with variable it is "yes"', "ensure It is set"].join("\n"),
			});
			const result = await passWithDefaults([feature("/features/a.feature"), feature("/features/b.feature")], [VariablesStepper, WayfareStepper, LogicStepper]);
			expect(result.ok, result.failure?.error.message).toBe(true);
		});

		it("is refused where its wayfare's title, which is its description, is empty", async () => {
			const stepper = await wayfareStepper();
			expect(() => new Resolver([stepper], [background([`${FEATURE_HEADING.wayfare}:`, "waypoint Logged in"])])).toThrow(
				untitledWayfareRefusal("Logged in", "/backgrounds/login.feature:2"),
			);
		});

		it("is refused where two lines state its outcome", async () => {
			const stepper = await wayfareStepper();
			const twice = [wayfareHeading("Log in"), "waypoint Logged in", wayfareHeading("Log in again"), "waypoint Logged in"];
			expect(() => new Resolver([stepper], [background(twice)])).toThrow(waypointStatedTwiceRefusal("Logged in", "/backgrounds/login.feature:2", "/backgrounds/login.feature:4"));
		});
	});

	describe("ensure step", () => {
		const steppers = [VariablesStepper, WayfareStepper, LogicStepper];

		it("should execute outcome on first ensure", async () => {
			const background = {
				path: "/backgrounds/test.feature",
				content: `${FEATURE_HEADING.wayfare}: Test
given result as "done"
waypoint Task completed with variable result is "done"`,
			};

			const feature = {
				path: "/features/test.feature",
				content: `given result as "initial"
ensure Task completed
variable result is "done"`,
			};

			const result = await passWithDefaults([feature], steppers, undefined, [background]);
			expect(result.ok).toBe(true);
		});

		it("should support ensure flows with variables an argument names", async () => {
			const steppersWithHaibun = [VariablesStepper, WayfareStepper, Haibun, LogicStepper];
			const feature = {
				path: "/features/test.feature",
				content: `declare ordered set client-status as "negotiating" and "agreed"

${FEATURE_HEADING.wayfare}: Engage a client
given {name} signed as client-status:"negotiating"
given {name} popular as client-status:"negotiating"
waypoint Engaged {name} with variable {name} signed exists

${FEATURE_HEADING.wayfare}: Foster a client
given {name} {concern} as the value after {name} {concern}
waypoint {name} is past negotiating on {concern} with variable {name} {concern} is more than "negotiating"

Scenario: Dynamic domains
ensure Engaged "Le Artiste"
ensure "Le Artiste" is past negotiating on "signed"
variable Le Artiste signed is "agreed"`,
			};

			const result = await passWithDefaults([feature], steppersWithHaibun);
			if (!result.ok) {
				throw result.failure?.error ?? new Error("ensure flow failed");
			}
			expect(result.ok).toBe(true);
		});

		it("binds a waypoint argument to the quoted text its placeholder matches, or to the value of the variable it refers to", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `${FEATURE_HEADING.wayfare}: Greet a guest
given {who} greeted as "yes"
waypoint Greeted {who} with variable {who} greeted is "yes"

Scenario: Guests
ensure Greeted "Room 101"
variable Room 101 greeted is "yes"
given guest as "Ada"
ensure Greeted {guest}
variable Ada greeted is "yes"`,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, WayfareStepper, Haibun, LogicStepper]);
			expect(result.ok, result.failure?.error.message).toBe(true);
		});

		it("reads an argument as its value where a variable has that value as its name, and reads that variable where the line names it in backticks", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `${FEATURE_HEADING.wayfare}: Note a guest
given noted as {who}
given held as \`{who}\`
waypoint Noted {who} with variable noted is {who}

Scenario: Guests
given Ada as "another value"
ensure Noted "Ada"
variable noted is "Ada"
variable held is "another value"`,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, WayfareStepper, Haibun, LogicStepper]);
			expect(result.ok, result.failure?.error.message).toBe(true);
		});
	});

	describe("a cycle of waypoints", () => {
		it("refuses actuality before its features where a waypoint's proof applies itself through another, naming each waypoint", async () => {
			const feature = [wayfareHeading("Close the ring"), "waypoint The ring is closed with The link is made", "waypoint The link is made with The ring is closed"].join("\n");
			const result = await passWithDefaults(feature, [WayfareStepper, VariablesStepper, Haibun, LogicStepper]);
			expect(result.ok).toBe(false);
			const path = `${TEST_BASE}/features/test`;
			const ring = { outcome: "The ring is closed", source: { path, lineNumber: 2 } };
			const link = { outcome: "The link is made", source: { path, lineNumber: 3 } };
			expect(result.failure?.error.message).toContain(cycleStated([ring, link, ring]));
			expect(result.featureResults, "a feature doesn't start").toEqual([]);
		});
	});
});
