import { defineConfig, INTEGRATION_WORKERS, type THaibunConfig, UNIT_TEST_TIMEOUT_MS, workspacePreset } from "@haibun/tooling/vitest-preset.js";

// `*.integration.test.ts` is the convention for a test that uses a network, a browser, a child process, a database, a git repository or
// a directory tree, or that runs for more than about a second. `npm run test:integration` runs them in their own capped group, since a
// browser test run beside every other file contends for the machine and times out without a fault in the code. A new such test needs
// only that name.
const INTEGRATION_TESTS = ["modules/**/*.integration.test.{ts,tsx}", "scripts/**/*.integration.test.ts"];
// U-DECISION: the rule suite runs in its own project, with the default timeout, since docs/ashaibun.md has `npm test` run every rule.
/** The repository's rule suite, which reads every file of the repository. `npm test` runs it beside the unit tests. */
const RULES_TESTS = "scripts/rules.test.ts";
/** The setup that runs the worker pool's tasks in a unit test's thread, so a test proves through EYE without starting worker threads. */
const IN_THREAD_WORKERS = "modules/core/src/lib/test/in-thread-workers.ts";
/** The setup that provides a test under jsdom with the layout interfaces jsdom lacks. */
const PAGE_SETUP = "modules/shu/src/test/page-setup.ts";
/** The unit tests: each test file of the modules and the scripts. */
const UNIT_TESTS = ["modules/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"];
/** The tests of shu's page, which run in a browser's window. */
const PAGE_TESTS = "modules/shu/src/page/**/*.test.{ts,tsx}";
const EXCLUDE = ["**/node_modules/**", "**/dist/**", "**/build/**"];

const config: THaibunConfig = {
	...workspacePreset,
	test: {
		...workspacePreset.test,
		// A test under jsdom runs the browser's frame callbacks, which the text annotator draws its highlights in.
		environmentOptions: { jsdom: { pretendToBeVisual: true } },
		// The projects below say what runs; a root `include` beside them would be a third project running everything again.
		projects: [
			{
				extends: true,
				test: { name: "integration", include: INTEGRATION_TESTS, exclude: EXCLUDE, setupFiles: [PAGE_SETUP], maxWorkers: INTEGRATION_WORKERS, sequence: { groupOrder: 0 } },
			},
			{
				extends: true,
				test: {
					name: "unit",
					include: UNIT_TESTS,
					exclude: [...EXCLUDE, ...INTEGRATION_TESTS, RULES_TESTS, PAGE_TESTS],
					testTimeout: UNIT_TEST_TIMEOUT_MS,
					setupFiles: [IN_THREAD_WORKERS],
					// A test file runs in its worker's module graph, so a module's state, such as EYE's runtime, starts once per worker.
					isolate: false,
					sequence: { groupOrder: 1 },
				},
			},
			// A page's modules hold the state of one page, as a browser loads them in each window, so each test file of the page loads its own.
			// C-DECISION: a file runs in a worker thread, which starts sooner than a process: 26 s in place of 30 s over the project's 300 files.
			{
				extends: true,
				test: {
					name: "page",
					pool: "threads",
					include: [PAGE_TESTS],
					exclude: [...EXCLUDE, ...INTEGRATION_TESTS],
					setupFiles: [PAGE_SETUP],
					testTimeout: UNIT_TEST_TIMEOUT_MS,
					sequence: { groupOrder: 1 },
				},
			},
			{ extends: true, test: { name: "rules", include: [RULES_TESTS], sequence: { groupOrder: 1 } } },
		],
	},
};

export default defineConfig(config);
