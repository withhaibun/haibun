/**
 * What every repository that tests haibun's modules shares in its Vitest config: the decorator plugin, the browser's and Node's
 * resolution, and Vitest's globals in Node. A repository's own config adds its projects, its timeouts and its worker caps. A repository
 * that depends on haibun resolves each package's build, as with any dependency; haibun's own workspace resolves its packages' source.
 */
import { availableParallelism } from "node:os";
import { defaultClientConditions, type UserConfig } from "vite";
import type { TestUserConfig } from "vitest/config";
import { standardDecorators } from "./adapters/standard-decorators.ts";
import { HAIBUN_SOURCE } from "./domains/bundle.ts";

/** A Vite config that holds Vitest's `test` key. */
export type THaibunConfig = UserConfig & { test?: TestUserConfig };

/** The conditions a test run in Node resolves a package by, as Vitest's own are: without `module`, since a package's
 *  `module` build may import paths without the extension Node requires (@opentelemetry/api). */
const SERVER_CONDITIONS = ["node", "development|production"];

/** The shared config that resolves a package under `conditions` before the browser's and Node's own. */
const presetUnder = (conditions: readonly string[]): THaibunConfig => ({
	plugins: [standardDecorators],
	resolve: { conditions: [...conditions, ...defaultClientConditions] },
	ssr: { resolve: { conditions: [...conditions, ...SERVER_CONDITIONS] } },
	test: { globals: true, environment: "node" },
});

/** Vitest's `defineConfig`, from the install that types the presets, so a repository's config and the preset it spreads are typed by
 *  one Vite. A repository that typed its config by its own install compared two copies of Vite's types, which differ where the two
 *  installs hold different optional peers of Vite. */
export { defineConfig } from "vitest/config";

/** The longest a test of a repository's `unit` project runs before it fails. A unit test checks a rule or an edge case without a
 *  network, a browser, a child process, a database, a git repository or a directory tree, so it ends well within this. A test that
 *  needs more time is named `*.integration.test.ts` and runs in the `integration` project, apart from `npm test`. */
export const UNIT_TEST_TIMEOUT_MS = 2_000;

/** How many files of a repository's `integration` project run at once: half the host's processors, as many as a suite runs configs at once. Each file
 *  holds more than one processor, for its browser, its child processes or its database engine beside the test. */
export const INTEGRATION_WORKERS = Math.max(1, Math.floor(availableParallelism() / 2));

/** The shared config, which a repository's vitest.config.ts spreads: each package resolves to its build. */
export const haibunPreset = presetUnder([]);

/** haibun's own config: a module's tests read the source of the workspace modules it imports as edited, since Vitest compiles
 *  without the emit that would refresh their builds. */
export const workspacePreset = presetUnder([HAIBUN_SOURCE]);
