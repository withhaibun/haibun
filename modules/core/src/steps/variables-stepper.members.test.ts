import { beforeAll, describe, it, expect } from "vitest";
import { failWithDefaults, passWithDefaults, warmPipeline } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { namesNothingRefusal, paramStepLabel, unresolvedArgumentRefusal } from "../lib/steps/pipelines/populate-action-args.js";
import VariablesStepper from "./variables-stepper.js";

beforeAll(warmPipeline);

describe("every/some with member values", () => {
	describe("every iterates over member values when domain doesn't have enum values", () => {
		it("passes when all members satisfy condition", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://example.com"
          set url2 as urls to "https://example.org"
          
          set of known is ["https://example.com" "https://example.org" "https://example.net"]
          
          every u in urls is {u} is in known
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("fails when a member does not satisfy condition", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://example.com"
          set url2 as urls to "https://unknown.com"
          
          set of known is ["https://example.com" "https://example.org"]
          
          not that every u in urls is {u} is in known
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("vacuously true when domain doesn't have members", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          
          set of known is ["https://example.com"]
          
          every u in urls is {u} is in known
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});
	});

	describe("some iterates over member values when domain doesn't have enum values", () => {
		it("passes when at least one member satisfies condition", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://unknown.com"
          set url2 as urls to "https://example.com"
          
          set of known is ["https://example.com"]
          
          some u in urls is {u} is in known
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("fails when the members don't satisfy condition", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://unknown1.com"
          set url2 as urls to "https://unknown2.com"
          
          set of known is ["https://example.com"]
          
          not that some u in urls is {u} is in known
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});
	});

	describe("is in step", () => {
		it("passes when value is in enum domain", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of colors is ["red" "green" "blue"]
          "red" is in colors
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("fails when value is not in enum domain", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of colors is ["red" "green" "blue"]
          not that "yellow" is in colors
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("takes a quoted value as its text where a variable has that text as its name", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of colors is ["red" "green" "blue"]
          set red to "yellow"
          "red" is in colors
          not that red is in colors
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("refuses an unquoted value that doesn't name a variable", async () => {
			const feature = { path: "/features/test.feature", content: `set of colors is ["red" "green" "blue"]\nrde is in colors` };
			const result = await failWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.failure?.error.message).toContain(unresolvedArgumentRefusal(paramStepLabel("VariablesStepper", "isIn", "value"), namesNothingRefusal("rde")));
		});

		it("passes when value is in member values", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://example.com"
          "https://example.com" is in urls
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});
	});

	describe("that ... matches (predicate)", () => {
		// Glob pattern matching: matches {value} with {pattern}
		// Uses * as wildcard for any characters

		it("passes with glob pattern", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          matches "https://test.com/login" with "https://test.com/*"
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("fails when value does not match pattern", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          not that matches "https://other.com/page" with "https://test.com/*"
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("works with every quantifier and member values", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://test.com/login"
          set url2 as urls to "https://test.com/dashboard"
          
          every u in urls is matches {u} with "https://test.com/*"
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("fails when some members do not match pattern", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://test.com/login"
          set url2 as urls to "https://other.com/page"
          
          not that every u in urls is matches {u} with "https://test.com/*"
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});
	});

	describe("nested quantifier composition (every + some)", () => {
		// Proper composition: ∀ page ∈ urls: ∃ pattern ∈ Allowed: page.matches(pattern)
		// Uses orthogonal building blocks: every, some, matches

		it("passes: every page matches some allowed pattern", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://test.com/login"
          set url2 as urls to "https://staging.com/dashboard"
          
          set of Allowed patterns is ["https://test.com/*" "https://staging.com/*"]
          
          every page in urls is some pattern in Allowed patterns is matches {page} with {pattern}
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("fails: page does not match any allowed pattern", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          set of urls as [string]
          set url1 as urls to "https://test.com/login"
          set url2 as urls to "https://unknown.com/page"
          
          set of Allowed patterns is ["https://test.com/*" "https://staging.com/*"]
          
          not that every page in urls is some pattern in Allowed patterns is matches {page} with {pattern}
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});

		it("uses simple two-arg matches predicate", async () => {
			const feature = {
				path: "/features/test.feature",
				content: `
          matches "https://test.com/login" with "https://test.com/*"
        `,
			};
			const result = await passWithDefaults([feature], [VariablesStepper, LogicStepper]);
			expect(result.ok).toBe(true);
		});
	});
});
