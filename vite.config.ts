import { defineConfig, type THaibunConfig, UNIT_TEST_TIMEOUT_MS, workspacePreset } from "@haibun/tooling/vitest-preset.js";

// `*.integration.test.ts` is the convention for a test that uses a network, a browser, a child process, a database, a git repository or
// a directory tree, or that runs for more than about a second. `npm run test:integration` runs them in their own capped group, since a
// browser test run beside every other file contends for the machine and times out without a fault in the code. A new such test needs
// only that name.
const INTEGRATION_TESTS = ["modules/**/*.integration.test.{ts,tsx}", "scripts/**/*.integration.test.ts"];
// U-DECISION: the rule suite runs in its own project, with the default timeout, since docs/ashaibun.md has `npm test` run every rule.
/** The repository's rule suite, which reads every file of the repository. `npm test` runs it beside the unit tests. */
const RULES_TESTS = "scripts/rules.test.ts";
const EXCLUDE = ["**/node_modules/**", "**/dist/**", "**/build/**"];

const config: THaibunConfig = {
	...workspacePreset,
	test: {
		...workspacePreset.test,
		// A test under jsdom runs the browser's frame callbacks, which the text annotator draws its highlights in.
		environmentOptions: { jsdom: { pretendToBeVisual: true } },
		// The projects below say what runs; a root `include` beside them would be a third project running everything again.
		projects: [
			{ extends: true, test: { name: "integration", include: INTEGRATION_TESTS, exclude: EXCLUDE, maxWorkers: 2, sequence: { groupOrder: 0 } } },
			{
				extends: true,
				test: {
					name: "unit",
					include: ["modules/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"],
					exclude: [...EXCLUDE, ...INTEGRATION_TESTS, RULES_TESTS],
					testTimeout: UNIT_TEST_TIMEOUT_MS,
					// U-DECISION: worker threads start each of the ~490 unit files faster than forked processes, so the project ends
					// in 20 s rather than 24 s on a 20-core host. Each worker thread holds its own copy of process.env, and no unit test changes the
					// working directory, which a worker thread can't.
					pool: "threads",
					sequence: { groupOrder: 1 },
				},
			},
			{ extends: true, test: { name: "rules", include: [RULES_TESTS], sequence: { groupOrder: 1 } } },
		],
	},
};

export default defineConfig(config);
