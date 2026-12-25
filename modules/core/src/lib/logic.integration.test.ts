import { describe, it, expect } from "vitest";
import { passWithDefaults } from "./test/lib.js";
import { LogicStepper } from "./test/logic-stepper.js";
import Haibun from "../steps/haibun-stepper.js";
import VariablesSteppers from "../steps/variables-stepper.js";
import WayfareStepper from "../steps/wayfare-stepper.js";
import { DEF_PROTO_OPTIONS } from "./test/lib.js";
import { FEATURE_HEADING } from "./domains/feature-headings.js";

describe("Logic system - steps that run on their dependencies (waypoint/ensure)", () => {
	it("should only execute the requested Wayfare from multiple in one background", async () => {
		// Background file with multiple Wayfares - only one should execute
		const multipleOutcomes = {
			path: "/backgrounds/outcomes.feature",
			content: `
${FEATURE_HEADING.wayfare}: Login as admin
given loginType as "admin"
waypoint Is logged in as admin with variable loginType is "admin"

${FEATURE_HEADING.wayfare}: Login as user
given loginType as "user"
waypoint Is logged in as user with variable loginType is "user"

${FEATURE_HEADING.wayfare}: Login as guest
given loginType as "guest"
waypoint Is logged in as guest with variable loginType is "guest"
`,
		};

		// Main test - only uses the "user" login
		const mainFeature = {
			path: "/features/tests/main.feature",
			content: `
Feature: Multi-outcome test
Scenario: Use only one outcome
ensure Is logged in as user
variable loginType is "user"
`,
		};

		const result = await passWithDefaults([mainFeature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [multipleOutcomes]);

		expect(result.ok).toBe(true);
	});

	it("should handle full dependency chain: login -> create widget -> delete widget", async () => {
		// Define recipe backgrounds (don't auto-execute, just register patterns)
		const loginRecipe = {
			path: "/backgrounds/login-recipe.feature",
			content: `
${FEATURE_HEADING.wayfare}: Login
given loggedIn as "true"
waypoint Is logged in as {user} with variable loggedIn is "true"
`,
		};

		const createWidgetRecipe = {
			path: "/backgrounds/create-widget-recipe.feature",
			content: `
${FEATURE_HEADING.wayfare}: Create widget
given widgetCreated as "true"
waypoint Created widget {widgetName} that is {width} by {height} with variable widgetCreated is "true"
`,
		};

		const deleteWidgetRecipe = {
			path: "/backgrounds/delete-widget-recipe.feature",
			content: `
${FEATURE_HEADING.wayfare}: Delete widget
given widgetDeleted as "true"
waypoint Deleted widget {widgetName} with variable widgetDeleted is "true"
`,
		};

		// Main test feature - backgrounds are automatically included
		const mainFeature = {
			path: "/features/tests/main.feature",
			content: `
Feature: Widget Management Test
Scenario: Create and delete a widget
ensure Is logged in as "admin"
ensure Created widget "SuperWidget" that is "42" by "42"
ensure Deleted widget "SuperWidget"
variable loggedIn is "true"
variable widgetCreated is "true"
variable widgetDeleted is "true"
`,
		};

		const result = await passWithDefaults([mainFeature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [
			loginRecipe,
			createWidgetRecipe,
			deleteWidgetRecipe,
		]);

		expect(result.ok).toBe(true);
	});

	it("should handle multiple variable bindings correctly", async () => {
		const loginRecipe = {
			path: "/backgrounds/login-recipe.feature",
			content: `${FEATURE_HEADING.wayfare}: Login tracking
given lastUser as "{user}"
waypoint Is logged in as {user} with variable lastUser is "{user}"`,
		};

		const mainFeature = {
			path: "/features/tests/main.feature",
			content: `
Feature: Multi-user Test
Scenario: Different users can log in
ensure Is logged in as "Alice"
variable lastUser is "Alice"
ensure Is logged in as "Bob"
variable lastUser is "Bob"
`,
		};

		const result = await passWithDefaults([mainFeature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [loginRecipe]);

		expect(result.ok).toBe(true);
	});
});

describe("a quoted placeholder of a waypoint's argument", () => {
	it("is filled in a statement nested in another statement, as a bare one is", async () => {
		const recipe = {
			path: "/backgrounds/nested-recipe.feature",
			content: `${FEATURE_HEADING.wayfare}: Nested placeholder
given lastUser as "{user}"
waypoint Is nested as {user} with not that not that variable lastUser is "{user}"`,
		};
		const main = {
			path: "/features/tests/main.feature",
			content: `Feature: Nested\nScenario: An argument reaches a nested statement\nensure Is nested as "Alice"\nvariable lastUser is "Alice"\n`,
		};
		const result = await passWithDefaults([main], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [recipe]);
		expect(result.ok).toBe(true);
	});
});

describe("outcomes between features", () => {
	it("background outcomes available in all features", async () => {
		const background = {
			path: "/backgrounds/shared.feature",
			content: `${FEATURE_HEADING.wayfare}: Shared setup
given shared as "value"
waypoint Shared outcome with variable shared is "value"`,
		};

		const feature1 = { path: "/features/feature1.feature", content: 'ensure Shared outcome\nvariable shared is "value"' };

		const feature2 = { path: "/features/feature2.feature", content: 'ensure Shared outcome\nvariable shared is "value"' };

		const result = await passWithDefaults([feature1, feature2], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);
	});
});

describe("multiple waypoint", () => {
	const background = {
		path: "/backgrounds/multi.feature",
		content: `${FEATURE_HEADING.wayfare}: Multi waypoint test
given step1 as "1"
given first as "1"
waypoint First outcome with variable first is "1"
given step2 as "2"
given second as "2"
waypoint Second outcome with variable second is "2"
given afterstep as "done"`,
	};

	it("first waypoint", async () => {
		const feature = {
			path: "/features/feature.feature",
			content: `ensure First outcome
			variable step1 is "1"
			variable first is "1"
			not that variable step2 exists
			not that variable second exists`,
		};

		const result = await passWithDefaults([feature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);
	});

	it("second waypoint with last statement not a waypoint", async () => {
		const feature = {
			path: "/features/feature.feature",
			content: `ensure Second outcome
			variable step1 is "1"
			variable first is "1"
			variable step2 is "2"
			variable second is "2"
			not that variable afterstep exists`,
		};

		const result = await passWithDefaults([feature], [WayfareStepper, Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);
	});
});
