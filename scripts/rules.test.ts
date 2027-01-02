/** This repository held to the rules every repository built on haibun holds itself to, which core's rule suite states. */
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { WEB_SERVER_ALLOW_WITHOUT_DELEGATION_OPTION } from "@haibun/web-server-hono/domains/web-server.js";
import { join, relative } from "node:path";
import { describePart, describeRepositoryRules } from "@haibun/core/lib/test/repository-rules.js";
import { COMPILER_REASONS, OXLINT_REASONS } from "@haibun/core/lib/test/tool-settings.js";
import vitestConfig from "../vite.config.ts";
import { privateKeysMadeIn } from "@haibun/core/lib/test/package-surfaces.js";
import { sourceDirectoryOf, typescriptFiles, workspacePackages } from "@haibun/core/lib/test/repository-files.js";
import { fileSystem } from "@haibun/cli/adapters/processes.js";
import { BaseOptions } from "@haibun/core/lib/domains/base-options.js";
import { suiteConfigFiles } from "@haibun/cli/pipelines/suite.js";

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
/** A module's code beside its sources: the waypoints it holds for other groups, and the updates of the records a store holds. */
const BESIDE_SOURCES = ["waypoints", "updates"];
const beside = modules.flatMap((name) => directoriesIn(join(MODULES, name)).flatMap((entry) => (BESIDE_SOURCES.includes(entry) ? [`${MODULES}/${name}/${entry}`] : [])));
const features = modules.flatMap((name) =>
	directoriesIn(join(MODULES, name))
		.filter((entry) => FEATURES.test(entry))
		.map((entry) => `${MODULES}/${name}/${entry}`),
);

/** What each project's own tsconfig states. */
const PROJECT_REASONS = {
	extends: "each project holds the options of modules/tsconfig.settings.json",
	"compilerOptions.outDir": "a build is written beside its sources, in a directory git ignores",
	"compilerOptions.rootDir": "a build's paths start at the directory of its sources",
	include: "a project compiles its own sources",
};
/** The projects `tsc -b` builds before a project that reads their declarations. */
const REFERENCES = "the projects `tsc -b` builds before this one, which scripts/module-tsconfig.integration.test.ts holds to a module's imports";

/** What a config that only names other projects states. */
const REFERENCES_REASONS = { files: "the config builds its references and holds no file itself", references: "the projects `tsc -b` builds" };

describeRepositoryRules({
	repository: REPOSITORY,
	toolSettings: {
		configs: { "vite.config.ts": vitestConfig },
		reasons: {
			"modules/tsconfig.settings.json": { ...COMPILER_REASONS, exclude: "a module's build holds no test, and a build isn't read as a source" },
			"modules/*/tsconfig.json": {
				...PROJECT_REASONS,
				references: REFERENCES,
				"compilerOptions.lib":
					"shu's page reads the browser's interfaces and no syntax later than its bundle's target, and the browser's steppers read the interfaces of the page they run code in",
				"compilerOptions.jsx": "the terminal monitor's views are JSX",
				"compilerOptions.rewriteRelativeImportExtensions": "tooling's sources import each other by `.ts`, since Node runs its scripts from source, and its build imports by `.js`",
			},
			"e2e-tests/tsconfig.json": { ...PROJECT_REASONS, references: REFERENCES, "compilerOptions.resolveJsonModule": "a test server's code imports a JSON file" },
			"vscode-extension/tsconfig.json": { ...PROJECT_REASONS, "compilerOptions.types": "the extension reads the editor's interfaces" },
			"tsconfig.json": REFERENCES_REASONS,
			"modules/tsconfig.json": { ...REFERENCES_REASONS, watchOptions: COMPILER_REASONS["watchOptions.excludeDirectories"] },
			"tsconfig.tests.json": {
				extends: PROJECT_REASONS.extends,
				references: "a test reads the declarations of each module's build",
				"compilerOptions.noEmit": "tests, features and scripts are checked and not built, since Vitest and Node run them from source",
				"compilerOptions.customConditions": "a test reads the source of a workspace module, as workspacePreset has Vitest resolve it",
				"compilerOptions.allowImportingTsExtensions": "a script that Node runs from source imports by `.ts`",
				"compilerOptions.rootDir": "the project holds files of every module",
				"compilerOptions.lib": "a page's test reads the browser's interfaces",
				"compilerOptions.jsx": "the terminal monitor's tests are JSX",
				include: "every TypeScript file outside a module's build, which scripts/module-tsconfig.integration.test.ts holds to the tracked files",
				exclude: "what a build or a run writes isn't checked",
			},
			".oxlintrc.json": OXLINT_REASONS,
			"biome.json": {
				extends: "the settings every repository built on haibun shares",
				"files.includes": "a generated file isn't formatted: a schema, a snapshot of the rules, a record of a run, and a built page",
			},
			"modules/tooling/biome.base.json": {
				vcs: "a file git ignores isn't read",
				"formatter.lineWidth": "a statement stays on one line up to 180 characters (AGENTS.md)",
				"javascript.formatter.expand": "a short object or list stays on one line, and isn't spread over one line for each member",
				overrides: "a feature's lines and a package's lists stay one to a line, as written",
				"linter.rules": "the rules are named one by one, so an upgrade of Biome adds no rule the code wasn't held to; oxlint reads the rules that need types",
				"assist.actions.source.organizeImports": "imports keep the order they are written in, which groups them by what they are for",
			},
			"vite.config.ts": {
				plugins: "Vite's transformer leaves the standard decorators of shu's elements for Node, which refuses them, so esbuild lowers them first",
				"resolve.conditions": "a test reads the source of each workspace module it imports, as edited, and not its build",
				"ssr.resolve.conditions": "a test in Node resolves a package as Node does, after the source of a workspace module",
				"test.environmentOptions": "a test under jsdom runs the frame callbacks the text annotator draws its highlights in",
				"test.projects.*.extends": "each project holds the settings above",
				"test.projects.*.test.name": "`npm test` and `npm run test:integration` name what they run",
				"test.projects.*.test.include": "a project runs the unit tests, the integration tests (`*.integration.test.ts`), or one part of the rule suite",
				"test.projects.unit.test.exclude": "the unit tests are the tests that are neither integration tests nor the rule suite",
				"test.projects.*.test.setupFiles":
					"jsdom lacks the layout interfaces shu's components call, and a unit test proves through EYE in its own thread, without starting worker threads",
				"test.projects.rules-*.test.provide": "each project runs one part of the rule suite, so the parts run beside each other",
			},
		},
	},
	testFile: "scripts/rules.test.ts",
	baselines: import.meta.dirname,
	codeRoots: [...sources, ...beside, "scripts", `${MODULES}/*/scripts/*`],
	codeSamples: [
		"modules/core/src/lib/domains/util.ts",
		"modules/shu/src/page/components/shu-element.ts",
		"modules/shu/waypoints/backgrounds/views.feature.ts",
		"modules/shu/scripts/bundles.ts",
	],
	ports: [],
	packages,
	stepperRoots: sources,
	ownOptions: BaseOptions.options,
	declaredWith: [],
	unexpiring: {},
	testSteppers: ["e2e-tests/src/test-server.ts"],
	inputSelections: {
		"GraphSourceStepper.getClusteredQuads":
			"after names the part of a sample a read takes, as its count names how much of it. A sample is several lists, one of each type, so a page of one list doesn't state it",
		"InstanceStepper.startRun": "matching names the features a run starts, a selection of its input",
		"TestRunnerStepper.noteSourceChanged": "matching names the features a note covers, a selection of its input",
		"TestRunnerStepper.runTest": "matching names the features a test run runs, a selection of its input",
		"WebPlaywright.requestsMatching": "matching names the requests a route writes their state for",
	},
	ownedNames: privateKeysMadeIn(
		["modules/shu/src/page/authority/adapters/key-store.ts", "modules/core/src/lib/test/store-update-conformance.ts"],
		"which makes a private key. A page's key is made in its key store, where it can't be exported, and an instance's by the module that holds its keys",
	),
	// The telemetry exporters send through the exit for their endpoint, which the one adapter opens, and the monitor starts spans and log
	// records through the API alone, so an event it doesn't export reaches no exporter.
	packageSurfaces: {
		"@opentelemetry/api": { importers: /^modules\/monitor-otel\/src\/monitor-otel-stepper\.ts$/, values: ["trace", "SpanStatusCode", "context"], members: {}, options: {} },
		"@opentelemetry/api-logs": {
			importers: /^modules\/monitor-otel\/src\/(monitor-otel-stepper|adapters\/otlp)\.ts$/,
			values: ["logs", "SeverityNumber"],
			members: {},
			options: {},
		},
		"@opentelemetry/": {
			importers: /^modules\/monitor-otel\/src\/adapters\/otlp\.ts$/,
			values: [
				"BatchSpanProcessor",
				"NodeTracerProvider",
				"OTLPTraceExporter",
				"resourceFromAttributes",
				"ATTR_SERVICE_NAME",
				"ATTR_SERVICE_VERSION",
				"LoggerProvider",
				"BatchLogRecordProcessor",
				"OTLPLogExporter",
			],
			members: {},
			options: {},
		},
	},
	privateModules: {
		// Every verdict is written through this module, so each importer states what it found itself: how a feature or a waypoint of a run ended, or how the source of a feature is recorded to have
		// ended, the claims an assumed step's contract proved, a standing query's evaluation, the verdict of a waypoint the deployment requires, a recall by the call's principal, and axe's results for a page.
		"modules/core/src/lib/records/pipelines/earl-assertions.ts": [
			"modules/cli/src/pipelines/run-records.ts",
			"modules/core/src/lib/actuality/pipelines/deployment-requirements.ts",
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts",
			"modules/core/src/lib/records/pipelines/staleness.ts",
			"modules/core/src/steps/resources-stepper.ts",
			"modules/web-accessibility-axe/src/pipelines/check-page.ts",
		],
		// A write on the engine's path writes records that a check trusts, so each importer is the writer of such a type, or a store that holds a write to its path.
		"modules/core/src/lib/records/domains/engine-writes.ts": [
			// A request to another host is recorded as an activity of its own by actuality, as a step is.
			"modules/core/src/lib/actuality/pipelines/recorded-request.ts",
			"modules/cli/src/pipelines/run-records.ts",
			"modules/core/src/lib/actuality/pipelines/background-lines.ts",
			"modules/core/src/lib/actuality/pipelines/deployment-requirements.ts",
			"modules/core/src/lib/actuality/pipelines/executor.ts",
			"modules/core/src/lib/actuality/pipelines/feature-variables.ts",
			"modules/core/src/lib/actuality/pipelines/move-actuality.ts",
			"modules/core/src/lib/actuality/pipelines/recorded-evidence.ts",
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts",
			"modules/core/src/lib/actuality/pipelines/waypoint-queries.ts",
			"modules/core/src/lib/pipelines/http-observations.ts",
			"modules/core/src/lib/pipelines/served-writes.ts",
			"modules/core/src/lib/pipelines/urakata.ts",
			"modules/core/src/lib/records/derivations/contract-writes.ts",
			"modules/core/src/lib/records/derivations/provenance.ts",
			"modules/core/src/lib/records/derivations/recall.ts",
			"modules/core/src/lib/records/derivations/record-changes.ts",
			"modules/core/src/lib/records/pipelines/earl-assertions.ts",
			"modules/core/src/steps/wayfare-stepper.ts",
			"modules/core/src/lib/records/pipelines/facts.ts",
			"modules/core/src/lib/records/pipelines/queue.ts",
			"modules/core/src/lib/records/pipelines/staleness.ts",
			"modules/core/src/lib/records/pipelines/step-writes.ts",
			"modules/core/src/lib/records/pipelines/updated-layer.ts",
			"modules/core/src/lib/records/staleness-stepper.ts",
			"modules/core/src/lib/steps/pipelines/product-writes.ts",
			"modules/core/src/lib/steps/pipelines/quad-store.ts",
			"modules/core/src/lib/steps/pipelines/record-store.ts",
			"modules/core/src/steps/resources-stepper.ts",
			"modules/shu/src/pipelines/run-records.ts",
			"modules/web-playwright/src/pipelines/page-observer.ts",
			"modules/web-server-hono/src/adapters/server-hono.ts",
		],
	},
	exits: {
		"modules/cli/src/adapters/docker-containers.ts": "sends no record: it asks whether a container's address is ready",
		"modules/cli/src/root.ts": "sends no record: it begins with an instance the supervisor launched on this machine",
		"modules/core/src/lib/adapters/namespace-publication.ts": "sends no record: it reads the published namespace",
		"modules/core/src/lib/adapters/port-occupant.ts": "sends no record: it asks what listens at a port of this machine",
		"modules/core/src/lib/adapters/published-documents.ts": "sends no record: it reads the documents that standards publish",
		"modules/core/src/lib/transport/adapters/endpoint-fetch.ts": "opens the exit for each file that imports it, which this list states",
		"modules/core/src/lib/transport/root.ts":
			"a remote step's arguments, as its line states them, to a host the config names. The envelope states the limit of a model's turn, by which the host refuses what the turn sends on",
		"modules/core/src/steps/root.ts":
			"the filters of a read, to the instance a federate step states, which admitConnection refuses to a model's turn that reads above unrestricted. That instance returns what the caller's delegation there reads",
		"modules/monitor-otel/src/adapters/otlp.ts": "the events a reader of the EXPORTED_LEVEL option's level reads, which the monitor checks before it starts a span or a log record",
		"modules/shu/src/root.ts":
			"the filters of a graph read, to the peer a federate step states, which admitConnection refuses to a model's turn that reads above unrestricted. That peer returns what the caller's delegation there reads",
		"modules/web-playwright/src/adapters/browser-factory.ts":
			"the commands of the browser steps, to the browser the option names or a step states. admitConnection refuses a model's turn that reads above unrestricted the endpoint and the page a step states. What an open page of that browser sends isn't held by the gate or by a level",
		"modules/web-playwright/src/adapters/page-fetch.ts":
			"the address, the headers and the body a request step's line states, which admitConnection refuses to a model's turn that reads above unrestricted, and a delegation's caveat bounds by address",
		"modules/web-server-hono/src/adapters/auth.ts":
			"the address a sign-in check states, which admitConnection refuses to a model's turn that reads above unrestricted, requested without a sign-in",
		"modules/web-server-hono/src/adapters/cache-drops.ts":
			"the hashes that name the groups a change drops, which a response of unrestricted records stated before, to each shared cache the CACHES option names",
		"modules/web-server-hono/src/adapters/recording-relay.ts": "a test's exchanges, as it received them, to the instance the relay stands before",
	},
	prose: { roots: [...sources, ...features, "e2e-tests", "docs", "scripts"], exclude: [] },
	downstreamNames: ["spopg", "muskeg", "Triton"],
	// The config that the configs of served instances extend.
	servedConfigs: ["modules/cli/config.base.json"],
	configFiles: [":(glob)**/config*.json"],
	suite: () => suiteConfigFiles(join(REPOSITORY, "e2e.json"), fileSystem).map((config) => relative(REPOSITORY, config)),
	suiteSample: "modules/shu/tests",
	readers: { stepper: "@haibun/shu/test/every-address-stepper", allowedOption: WEB_SERVER_ALLOW_WITHOUT_DELEGATION_OPTION },
	firstRead: ["README.md", "AGENTS.md", "CLAUDE.md", "docs/architecture.md", "docs/develop_haibun.md", "docs/new_modules.md"],
	declarations: {
		roots: Object.values(packages).map(({ directory }) => `${directory}/${BUILD}`),
		sample: "modules/core/build/lib/domains/resources.d.ts",
		allowedAny: {},
		untyped: {
			aframe: "the graph scene imports it for the elements it registers, and names no type of it",
			"three/examples/jsm/controls/OrbitControls.js": "the graph alone holds the camera's controls, by the types shu declares for them",
		},
	},
	routeMounters: [
		"modules/shu/src/monitor-stepper.ts",
		"modules/shu/src/pipelines/address-reads.ts",
		"modules/shu/src/pipelines/namespace-routes.ts",
		"modules/shu/src/shu-stepper.ts",
		"modules/web-playwright/src/root.ts",
		"modules/web-server-hono/src/adapters/server-hono.ts",
		"modules/web-server-hono/src/pipelines/event-stream.ts",
		"modules/web-server-hono/src/pipelines/mcp.ts",
		"modules/web-server-hono/src/web-server-stepper.ts",
	],
	// Each call primitive, with the boundaries that import it: a server's request, a verified caller's RPC, MCP or transport call, a component's
	// delegation, a ticker's hold, actuality's own features, a statement that narrows what it holds, step dispatch's records, and the
	// staleness engine's evaluation of a standing query, which holds a read and the actions of the combinators its read statement reads through.
	callPrimitives: {
		runInCall: {
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts":
				"runs a step under the one grant of its caller that allows it, and reads the levels of a statement's values in the call nested beneath the step in flight",
			"modules/core/src/lib/domains/acting-party.ts": "runs the caller's own call, with the party that signs its requests stated on it",
			"modules/core/src/lib/pipelines/urakata.ts": "runs a tick as whoever started its ticker, apart from what the step that started it held",
			"modules/core/src/lib/records/root.ts": "evaluates a standing query as a reader at its level, which holds the actions its read statement reads through",
			"modules/core/src/lib/steps/pipelines/component-calls.ts": "runs a component under the delegation the instance recorded to it",
			"modules/core/src/steps/authority-stepper.ts": "runs a statement as the key whose presented chain was verified",
			"modules/web-server-hono/src/adapters/server-hono.ts": "runs each request apart from the step that started the server, as its route states",
			"modules/web-server-hono/src/pipelines/dispatch-call.ts": "runs a dispatched call as the caller its request proved",
			"modules/web-server-hono/src/pipelines/mcp.ts": "serves an MCP request as the caller it proved",
			"modules/web-server-hono/src/pipelines/serve-rpc.ts": "runs a served family's method as the caller its request proved",
		},
		callerAt: {
			"modules/core/src/lib/pipelines/session-authority.ts": "states a component's call, by the actions and the types its grant declares",
			"modules/core/src/lib/records/root.ts": "states the reader of a standing query, by the read and the actions its read statement reads through",
		},
		startedCall: { "modules/core/src/lib/pipelines/urakata.ts": "states a ticker's tick as the call of whoever started the ticker" },
		runAuthorizedWith: {
			"modules/core/src/lib/actuality/pipelines/executor.ts": "runs actuality's own features, which hold every action",
			"modules/core/src/steps/authority-stepper.ts": "runs a statement under the actions it names, of those its caller holds",
		},
		runAnothersText: {
			"modules/core/src/lib/actuality/pipelines/saved-lines.ts": "runs lines another party saved, under the actions the record keeps for them and the call in force holds",
		},
		readerAt: {
			"modules/core/src/lib/records/root.ts": "reads for a subscriber at the level its subscription states",
			"modules/web-server-hono/src/adapters/server-hono.ts": "serves a route at the level the route declares, whoever requests it",
		},
		runReadingAsTheInstance: {
			"modules/core/src/lib/actuality/pipelines/feature-variables.ts": "gives the store the instance's read, by which it checks a write against the records the write names",
			"modules/core/src/lib/domains/acting-party.ts": "reads who signs from a record, and a refusal states the same words for a record that isn't held",
			"modules/core/src/lib/pipelines/session-authority.ts": "verifies a chain, and returns a key its own delegations, whatever the presenter reads",
			"modules/core/src/lib/records/pipelines/discourse-writes.ts": "reads which text writes a record, so a writer doesn't take over a record another text declares",
			"modules/core/src/lib/records/pipelines/influences.ts": "reads which records link an influence, and the caller is given the influences it reads alone",
			"modules/core/src/lib/records/root.ts": "reads who wrote a record, and the caller is given the activity alone where it asks for it",
			"modules/core/src/lib/steps/pipelines/granted-call.ts":
				"reads which collection holds a record a step names, and the caller is told the same whether the record is held or not",
		},
		holdingGrants: {},
		recordingTheCall: {
			"modules/core/src/lib/actuality/pipelines/recorded-request.ts": "writes the record of a request to another host",
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts": "writes a step's record and asserts its products",
		},
		runUnrecorded: { "modules/shu/src/pipelines/monitor-report.ts": "reads for a saved report, whose reads aren't steps of the feature it reports" },
		runAsPart: {
			"modules/core/src/steps/deployment-stepper.ts": "proves a requirement as part of its ticker's work, which has one record",
			"modules/core/src/steps/urakata-stepper.ts": "runs a tick of a repeated statement as part of its ticker's work, which has one record",
		},
		runReadingHostFields: {},
		runReadingEveryTypeAt: {
			"modules/core/src/lib/records/pipelines/corrections.ts": "reads the corrections of a claim a store is asked to write, whatever types the writer reads",
		},
		runWritingIn: { "modules/core/src/lib/steps/pipelines/step-registry.ts": "narrows a step's writes to the type its argument names" },
		writingAsCycle: { "modules/core/src/lib/records/staleness-stepper.ts": "writes beside the step in flight, within the changes the cycle's own list names" },
		runDelegatedWrites: { "modules/core/src/lib/pipelines/served-writes.ts": "writes what another process sends to the store, within the writes its caller states" },
		runAsTaken: {
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts": "states at the end of a step's record each turn its work opened",
			"modules/core/src/lib/pipelines/urakata.ts": "states at the end of a ticker's record each turn its work opened",
			"modules/core/src/lib/transport/adapters/remote-quad-store.ts": "states each turn a step opened before its write to a store another process serves",
		},
		readingAsStated: {
			"modules/core/src/lib/actuality/pipelines/feature-variables.ts": "reads a statement's terms at the ceiling its author stated it at",
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts": "reads the levels of a statement's values at the ceiling its author stated it at",
			"modules/core/src/lib/records/pipelines/staleness.ts": "registers a watch at a level its author reads at, whatever `reading at` narrows the call to",
			"modules/logic/src/pipelines/prove.ts": "reads the levels of a statement's values at the ceiling its author stated it at",
		},
		resumingCall: {
			"modules/logic/src/pipelines/prove.ts": "performs a line's work in the call that began its proof",
			"modules/shu/src/monitor-stepper.ts": "writes a saved report again as its feature ends, in the call that began it",
		},
		mountedStore: {
			"modules/core/src/steps/haibun-stepper.ts": "mounts another instance's store, which bounds its caller",
			"modules/shu/src/pipelines/graph-source.ts": "merges a peer's graph into this instance's, in a store that bounds its caller",
		},
		runAttributedTo: { "modules/cli/src/test-runner-stepper.ts": "attributes a run that a caller without a key starts to the test runner" },
		runAsOf: { "modules/core/src/steps/haibun-stepper.ts": "runs the statements of `as of` at the step it names" },
		runAsOfTime: { "modules/core/src/steps/haibun-stepper.ts": "runs the statements of a stated time as a reader that holds the actions they read through" },
		runAssuming: { "modules/core/src/steps/haibun-stepper.ts": "runs the statements of a hypothesis as a reader under its assertion set" },
		runInTurn: {},
		runInvoked: { "modules/core/src/lib/steps/pipelines/call-step.ts": "calls the step that a granted change request names, as its invoked call" },
		runAsInstance: {
			"modules/cli/src/instance-stepper.ts": "writes the records of a run that the supervisor started, from its events",
			"modules/cli/src/pipelines/run-records.ts": "writes the records of a direct run, from its own events",
			"modules/core/src/lib/actuality/pipelines/deployment-requirements.ts":
				"writes the verdict of a waypoint the deployment requires with the instance's declared assertor, whichever step applied it",
			"modules/core/src/lib/actuality/pipelines/step-dispatch.ts": "writes what the instance's reasoner asserts of the records that an assumed step wrote, at the step's level",
			"modules/core/src/lib/records/pipelines/staleness.ts": "writes a waypoint's assertion with the instance's declared assertor",
		},
		verifiedCallerAt: {
			"modules/web-server-hono/src/pipelines/dispatch-call.ts": "states the caller of a dispatched call, from its verified request",
			"modules/web-server-hono/src/pipelines/mcp.ts": "states the caller of an MCP request, from its verified request",
			"modules/web-server-hono/src/pipelines/serve-rpc.ts": "states the caller of a served family's method, from its verified request",
			"modules/web-server-hono/src/pipelines/proved-read.ts": "states the caller of a read of an address, from its verified request",
		},
		admitNamedConnection: {},
	},
	// The composition root and the module that holds the environment for every other reader, and a build tool, which runs in a process of
	// its own that builds core, so it reads the environment its shell gave it (review C19).
	viewComponents: {
		views: ["modules/shu/src/page"],
		homes: {
			a: ["modules/shu/src/page/components/shu-ref.ts", "modules/shu/src/page/components/ref-navigation.ts"],
			details: [
				"modules/shu/src/page/components/json-disclosure.ts",
				"modules/shu/src/page/components/styles.ts",
				"modules/shu/src/page/graph/components/shu-polymorphic-graph-view.ts",
			],
			option: ["modules/shu/src/page/components/option.ts"],
			"shu-refusal": ["modules/shu/src/page/components/load-renders.ts", "modules/shu/src/page/components/shu-refusal.ts"],
		},
		buttonLooks: "modules/shu/src/page/components/styles.ts",
	},
	// `readable.ts` decides which records a read returns, and each of the others decides something else.
	levelComparisons: {
		"modules/core/src/lib/actuality/pipelines/step-dispatch.ts": "whether a step's call reads a confidential record by its name, which its record then states",
		"modules/core/src/lib/conversation/domains/egress-ceiling.ts": "which levels a model may be sent",
		"modules/core/src/lib/domains/access-levels.ts": "how two levels compare, which every other comparison reads",
		"modules/core/src/lib/domains/held-delegations.ts": "whether a delegation reads each confidential record, or those it names alone",
		"modules/core/src/lib/domains/readable.ts": "which records a read returns",
		"modules/core/src/lib/records/derivations/audience-writes.ts": "whether a write opens a confidential record",
		"modules/core/src/lib/records/derivations/cache-groups.ts": "whether a change makes confidential a record that a shared cache may hold",
		"modules/core/src/lib/records/derivations/dependencies.ts": "which standing query a write makes due",
		"modules/core/src/lib/records/derivations/write-levels.ts": "whether a write states that a record was confidential",
		"modules/core/src/lib/records/pipelines/staleness.ts": "whether a step's record leaves its end out, since a step beneath it is confidential",
		"modules/core/src/lib/steps/pipelines/own-layer-store.ts": "whether a store's own layer holds a confidential part of a record",
		"modules/shu/src/page/ask/components/context-harvest.ts": "whether a turn carries a view",
		"modules/shu/src/page/ask/derivations/given-to-turn.ts": "whether a page gives a turn the read of its own conversation",
		"modules/shu/src/page/controllers/record-titles-controller.ts": "whether a page shows a title it holds at the level its reader chose",
		"modules/web-server-hono/src/pipelines/shared-caches.ts": "whether a shared cache may keep a response",
		"modules/web-server-hono/src/pipelines/server-settings.ts": "whether a server that other hosts reach allows a confidential read without a sign-in",
	},
	envReaders: ["modules/cli/src/cli.ts", "modules/core/src/lib/actuality/domains/held-module-options.ts", "modules/tooling/src/adapters/bundles.ts"],
	// The one read and the base options' read of the environment; the command line and the supervisor, which read each declared option of the steppers a run loads; and the web
	// server's own settings, which a browser's stepper and a relay read to reach the server.
	optionReaders: [
		"modules/core/src/lib/domains/util.ts",
		"modules/core/src/lib/domains/base-options.ts",
		"modules/core/src/lib/steps/domains/host-files.ts",
		"modules/cli/src/domains/external-directories.ts",
		"modules/cli/src/domains/listening-ports.ts",
		"modules/cli/src/domains/run.ts",
		"modules/cli/src/pipelines/suite.ts",
		"modules/cli/src/instance-stepper.ts",
		"modules/web-server-hono/src/domains/web-server.ts",
		"modules/web-playwright/src/domains/browser-reach.ts",
	],
});

/** A setting of the editor's extension that its code doesn't read has no effect, and one its code reads without declaring it isn't offered to the reader. */
describePart("groups", "the settings of the editor's extension", () => {
	const EXTENSION = join(REPOSITORY, "vscode-extension");
	const READ = /\.get<[^>]+>\("([^"]+)"\)/g;
	it("are those its code reads", () => {
		const { contributes } = JSON.parse(readFileSync(join(EXTENSION, "package.json"), "utf8"));
		const text = readdirSync(join(EXTENSION, "src")).map((file) => readFileSync(join(EXTENSION, "src", file), "utf8"));
		const read = new Set(text.flatMap((source) => [...source.matchAll(READ)].map(([, setting]) => `haibun.${setting}`)));
		expect(Object.keys(contributes.configuration.properties).sort()).toEqual([...read].sort());
	});
});

/** Hover text is the browser's own, from an element's `title`: a box the page draws on hover covers the controls under it. */
describePart("groups", "the page draws no hover text of its own", () => {
	const DRAWN = /roleOf\("tooltip"\)|role="tooltip"|:hover[^{}]*\{[^}]*\bdisplay:\s*(block|flex|grid|inline)/;
	it("holds no tooltip element and no style that shows a box on hover", () => {
		const files = sources.flatMap((source) =>
			readdirSync(join(REPOSITORY, source), { recursive: true, encoding: "utf8" })
				.filter((path) => path.endsWith(".ts") && !path.endsWith(".test.ts"))
				.map((path) => join(source, path)),
		);
		expect(files.filter((file) => DRAWN.test(readFileSync(join(REPOSITORY, file), "utf8")))).toEqual([]);
	});
});

/** Each layout of the graph is a mode, which states what the layout decides, so a layout is added as a mode and nothing else tests which one is drawn. */
describePart("groups", "the graph asks its mode what a layout decides", () => {
	const TESTED = /[!=]==\s*VIEW\.|\bVIEW\.\w+\s*[!=]==|\bcase VIEW\.|\bviewType\s*[!=]==(?!\s*undefined\b)|\[[^\]]*\bVIEW\.[^\]]*\]\.includes/;
	it("compares no layout with another in shu's sources", () => {
		const files = typescriptFiles(REPOSITORY, [`${MODULES}/shu/src`]).filter((file) => !file.endsWith(".test.ts"));
		expect(files.filter((file) => TESTED.test(readFileSync(join(REPOSITORY, file), "utf8")))).toEqual([]);
	});
});

/** Every kind of entry of the unification has one row and one column, so the derivation of the entries alone reads a kind. */
describePart("groups", "the unification's view and column draw an entry by its shape", () => {
	const VIEWS = ["shu-unification.ts", "shu-path-column.ts"].map((file) => `${MODULES}/shu/src/page/components/${file}`);
	const TESTED =
		/\b(TEST_CASE_KIND|CRITERION_CLASS|CRITERION_FACETS|facetOf|UNIFICATION_SECTION)\b|\b(section|kind|facet)\s*[!=]==(?!\s*"(fact|composite)")|\b(case|===|!==)\s*"goal"/;
	it("names no kind of entry in either", () => {
		expect(VIEWS.filter((file) => TESTED.test(readFileSync(join(REPOSITORY, file), "utf8")))).toEqual([]);
	});
	it("refuses a view that does", () => {
		for (const branch of ['section === "goal"', "entry.section !== GOALS", "kind === TEST_CASE_KIND.feature"]) expect(branch).toMatch(TESTED);
	});
});

/** An editor and a reader take a doc comment as the comment of what follows it, so one that another doc comment follows documents no declaration. */
// C-DECISION: the rule holds shu's sources. The other modules hold such comments still, and each joins the rule with the change that places its own.
describePart("groups", "the doc comments of shu", () => {
	const HEADER = /^(?:\s|\/\/[^\n]*\n)*\/\*\*[\s\S]*?\*\//;
	const FOLLOWED = /\/\*\*(?:(?!\*\/)[\s\S])*\*\/(?=\s*\/\*\*)/g;
	it("each stand above the declaration they document, apart from a file's own", () => {
		const misplaced = typescriptFiles(REPOSITORY, [`${MODULES}/shu/src`]).flatMap((file) =>
			[...readFileSync(join(REPOSITORY, file), "utf8").replace(HEADER, "").matchAll(FOLLOWED)].map(([comment]) => `${file}: ${comment.slice(0, 80)}`),
		);
		expect(misplaced).toEqual([]);
	});
});
