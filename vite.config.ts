import { ruleProjects } from "@haibun/core/lib/test/rule-parts.js";
import { defineConfig, type THaibunConfig, workspacePreset } from "@haibun/tooling/vitest-preset.js";
import { configDefaults } from "vitest/config";

// `*.integration.test.ts` is the convention for a test that uses a network, a browser, a child process, a database, a git repository or
// a directory tree, or that runs for more than about a second. `npm test` runs the unit tests and the rules, and
// `npm run test:integration` runs the integration tests. A new such test needs only that name.
const INTEGRATION_TESTS = ["modules/**/*.integration.test.{ts,tsx}", "scripts/**/*.integration.test.ts"];
/** The repository's rule suite, which reads every file of the repository. `npm test` runs its parts beside the unit tests, each part in a project of its own. */
const RULES_TESTS = "scripts/rules.test.ts";
/** The setup that runs the worker pool's tasks in a unit test's thread, so a test proves through EYE without starting worker threads. */
const IN_THREAD_WORKERS = "modules/core/src/lib/test/in-thread-workers.ts";
/** The setup that provides a test under jsdom with the layout interfaces jsdom lacks. */
const PAGE_SETUP = "modules/shu/src/test/page-setup.ts";
/** The unit tests: each test file of the modules and the scripts. */
const UNIT_TESTS = ["modules/**/*.test.{ts,tsx}", "scripts/**/*.test.ts"];

const config: THaibunConfig = {
	...workspacePreset,
	test: {
		// A test under jsdom runs the browser's frame callbacks, which the text annotator draws its highlights in.
		environmentOptions: { jsdom: { pretendToBeVisual: true } },
		// The projects below say what runs; a root `include` beside them would be a third project running everything again.
		projects: [
			{ extends: true, test: { name: "integration", include: INTEGRATION_TESTS, setupFiles: [PAGE_SETUP] } },
			{
				extends: true,
				test: { name: "unit", include: UNIT_TESTS, exclude: [...configDefaults.exclude, ...INTEGRATION_TESTS, RULES_TESTS], setupFiles: [IN_THREAD_WORKERS, PAGE_SETUP] },
			},
			...ruleProjects(RULES_TESTS),
		],
	},
};

export default defineConfig(config);
