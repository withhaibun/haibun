/** This repository held to the rules every repository built on haibun holds itself to, which core's rule suite states. */
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describeRepositoryRules } from "@haibun/core/lib/test/repository-rules.js";
import { sourceDirectoryOf, workspacePackages } from "@haibun/core/lib/test/repository-files.js";
import { groupPorts } from "@haibun/cli/adapters/groups.js";
import { fileSystem } from "@haibun/cli/adapters/processes.js";
import { foundGroups } from "@haibun/cli/pipelines/groups.js";

const REPOSITORY = join(import.meta.dirname, "..");
const MODULES = "modules";
/** A module's feature directories: its test groups, and the backgrounds of the waypoints it holds for other groups. */
const FEATURES = /^(tests|waypoints)/;
const directoriesIn = (path: string): string[] =>
	readdirSync(join(REPOSITORY, path), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.map((entry) => entry.name)
		.sort();
const modules = directoriesIn(MODULES);
const packages = workspacePackages(REPOSITORY, MODULES);
const sources = Object.values(packages).map(sourceDirectoryOf).sort();
/** The directory of each package's declarations, which its build writes. */
const BUILD = "build";
const waypoints = modules.filter((name) => directoriesIn(join(MODULES, name)).includes("waypoints")).map((name) => `${MODULES}/${name}/waypoints`);
const features = modules.flatMap((name) =>
	directoriesIn(join(MODULES, name))
		.filter((entry) => FEATURES.test(entry))
		.map((entry) => `${MODULES}/${name}/${entry}`),
);

describeRepositoryRules({
	repository: REPOSITORY,
	testFile: "scripts/rules.test.ts",
	baselines: import.meta.dirname,
	codeRoots: [...sources, ...waypoints, "scripts", `${MODULES}/*/scripts/*`],
	codeSamples: [
		"modules/core/src/lib/domains/util.ts",
		"modules/shu/src/page/components/shu-element.ts",
		"modules/shu/waypoints/backgrounds/views.feature.ts",
		"modules/shu/scripts/bundles.ts",
	],
	packages,
	stepperRoots: sources,
	inputSelections: {
		"InstanceStepper.startRun": "matching names the features a run starts, a selection of its input",
		"TestRunnerStepper.runTest": "matching names the features a test run runs, a selection of its input",
		"WebPlaywright.requestsMatching": "matching names the requests a route writes their state for",
	},
	prose: { roots: [...sources, ...features, "e2e-tests", "docs", "scripts"], exclude: [] },
	vocabularyTable: "docs/architecture.md",
	downstreamNames: ["spopg", "muskeg", "Triton"],
	groups: () => foundGroups(REPOSITORY, groupPorts(REPOSITORY).files(), fileSystem),
	groupSample: "modules/shu/tests",
	firstRead: ["README.md", "AGENTS.md", "CLAUDE.md", "docs/architecture.md", "docs/develop_haibun.md", "docs/new_modules.md"],
	declarations: { roots: Object.values(packages).map(({ directory }) => `${directory}/${BUILD}`), sample: "modules/core/build/lib/domains/resources.d.ts", allowedAny: {} },
	routeMounters: [
		"modules/shu/src/monitor-stepper.ts",
		"modules/shu/src/shu-stepper.ts",
		"modules/web-playwright/src/root.ts",
		"modules/web-server-hono/src/adapters/server-hono.ts",
		"modules/web-server-hono/src/pipelines/event-stream.ts",
		"modules/web-server-hono/src/pipelines/mcp.ts",
		"modules/web-server-hono/src/web-server-stepper.ts",
	],
	// Each call primitive, with the boundaries that import it: a server's request, a verified caller's RPC, MCP or transport call, a component's
	// delegation, a ticker's hold, actuality's own features, a statement that narrows what it holds, and step dispatch's records.
	callPrimitives: {
		runInCall: [
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts",
			"modules/core/src/lib/pipelines/urakata.ts",
			"modules/core/src/lib/steps/pipelines/call-step.ts",
			"modules/core/src/steps/authority-stepper.ts",
			"modules/web-server-hono/src/adapters/server-hono.ts",
			"modules/web-server-hono/src/pipelines/dispatch-call.ts",
			"modules/web-server-hono/src/pipelines/mcp.ts",
			"modules/web-server-hono/src/pipelines/serve-rpc.ts",
		],
		callerAt: [
			"modules/core/src/lib/pipelines/session-authority.ts",
			"modules/core/src/lib/pipelines/urakata.ts",
			"modules/web-server-hono/src/pipelines/dispatch-call.ts",
			"modules/web-server-hono/src/pipelines/mcp.ts",
			"modules/web-server-hono/src/pipelines/serve-rpc.ts",
		],
		runAuthorizedWith: ["modules/core/src/lib/actuality/pipelines/executor.ts", "modules/core/src/steps/authority-stepper.ts"],
		readerAt: ["modules/web-server-hono/src/adapters/server-hono.ts"],
		runReadingAsTheInstance: ["modules/core/src/lib/pipelines/session-authority.ts"],
		recordingTheCall: ["modules/core/src/lib/actuality/pipelines/step-dispatch.ts"],
		runOutsideStep: ["modules/shu/src/pipelines/monitor-report.ts"],
		runWritingIn: ["modules/core/src/lib/steps/pipelines/step-registry.ts"],
		writingAsCycle: [],
		runDelegatedWrites: ["modules/core/src/lib/domains/store-protocol.ts"],
		readingAsStated: ["modules/core/src/lib/actuality/pipelines/feature-variables.ts"],
		resumingCall: ["modules/logic/src/pipelines/prove.ts"],
		runAttributedTo: ["modules/cli/src/test-runner-stepper.ts"],
		runAsOf: ["modules/core/src/steps/haibun-stepper.ts"],
		runInTurn: [],
	},
	envReaders: [
		"modules/cli/src/cli.ts",
		"modules/cli/src/instance-stepper.ts",
		"modules/core/src/lib/actuality/domains/held-module-options.ts",
		"modules/core/src/lib/adapters/listed-files.ts",
		"modules/core/src/lib/domains/dev-mode.ts",
		"modules/tooling/src/adapters/bundles.ts",
		"modules/utils/src/vcapture/adapters/vcapture.ts",
	],
});
