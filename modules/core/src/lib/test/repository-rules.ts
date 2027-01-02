/**
 * The rules every repository built on haibun holds itself to, as one suite a repository's rules test calls with its roots: its source
 * held to the kinds of code, refusals and defaults of docs/architecture.md, to the one path of a call through the logic engine's
 * prover and the one read of the store through its reader; its steps held to the step rules; its prose held to the Writing rules;
 * and its groups, scripts and first-read documents held to the group rules. A file holds each finding at most as often as the
 * rule's baseline file, in the repository's baselines directory, records.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import * as z from "zod";
import { configCredentials } from "./config-credentials.js";
import { describe, expect, inject, it } from "vitest";
import { RULE_PART, type TRulePart } from "./rule-parts.js";
import { CORE_SCHEMAS, SCHEMA_KEY, SCHEMA_PACKAGES, schemaHrefFor } from "../adapters/schema-href.js";
import { described, expectWithinBaseline, readBaseline, REPOSITORY_SCAN_MS } from "./baseline.js";
import { adapterAssertionFindings, codeKindFindings, privateImportFindings, testTierFindings, testTimerWaitFindings, UNPOSITIONED, type TPrivateModules } from "./code-kinds.js";
import { optionCount, optionDeclarationFindings, optionFallbackFindings, optionReadsByName } from "./option-rules.js";
import { anyDeclarations, failedCompileConfigs, unreadDeclarationModules } from "./declaration-rules.js";
import {
	coinedIriFindings,
	compactIriFindings,
	lineMessageFindings,
	markFindings,
	messageLiteralFindings,
	oneRelationFindings,
	outsideAddressFindings,
	statedPortFindings,
	SYMBOL_TABLE,
	symbolFindings,
} from "./literal-rules.js";
import { levelTextFindings } from "./level-rules.js";
import { repeatedPortFindings } from "./port-rules.js";
import {
	exitFindings,
	ioAdaptersIn,
	ioPrimitiveFindings,
	ownedNameFindings,
	packageSurfaceFindings,
	shellCommandFindings,
	unstatedEnvFindings,
	type TExits,
	type TOwnedNames,
	type TPackageSurfaces,
} from "./package-surfaces.js";
import {
	brokenPaths,
	jsonSchemaFindings,
	linksAndParentPaths,
	optionAssignments,
	recordsMergedByLine,
	servedTestModules,
	trackedFiles,
	unstatedRepositories,
	untrackedRecords,
} from "./group-rules.js";
import { actionsRequired, stepRequirements } from "../domains/actions.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { constructorName } from "../domains/constructor-name.js";
import { publicReturns } from "./returned-levels.js";
import { tickerRefusals } from "../steps/derivations/ticker-declarations.js";
import { declaredComponents, declaredDomains, declaredTickers, declaredUpdates, type IHasOptions, type TStepperOption } from "../steps/domains/stepper.js";
import { ComponentDelegationSchema, componentTargetPath } from "../domains/authority-types.js";
import { undeclaredTargets } from "../domains/property-forms.js";
import { unexpiringTypes } from "./authority-rules.js";
import { updatesIn } from "../records/adapters/update-files.js";
import { readStoredTypes, unupdatedTypes } from "./update-rules.js";
import { untitledTypes } from "./title-rules.js";
import { libraryWaypointFindings } from "./waypoint-rules.js";
import { LINT_FINDING, LINT_FINDING_FIX } from "../domains/goal-resolution.js";
import { builtSteppersOf, declarationsOf, type TStepperRoots } from "./built-declarations.js";
import { storedTypeSchemas } from "../records/domains/stored-shapes.js";
import { wireSchemasText } from "./wire-schemas.js";
import { GroupConfigSchema, listsReadersGroup, READERS_GROUP_MISSING, type TReadersGroup } from "./readers-group.js";
import { proseFindings } from "./prose-baseline.js";
import { isProseFile } from "./prose-sources.js";

/** The JSON schema of `scripts/required-actions.json`: each step with the actions a call of it requires, separated by commas. */
export const RequiredActionsFileSchema = z.object({ [SCHEMA_KEY]: z.string().optional() }).catchall(z.string());

/** The JSON schema of `scripts/grants.json`. */
export const GrantsFileSchema = z
	.object({ [SCHEMA_KEY]: z.string().optional() })
	.catchall(
		z.union([
			z.object({ admitsOwnRoot: z.string() }),
			z.object({ component: z.object({ target: z.string(), allows: ComponentDelegationSchema.shape.allows, because: z.string() }) }),
		]),
	);
import { unnamedExportsIn } from "./export-rules.js";
import { toolSettingFindings, trackedToolConfigs, type TSettingReasons, type TToolConfigs } from "./tool-settings.js";
import { parsedSource, parsedSources, resolvedSource, sourceFiles, TEST_MODULE, typescriptFiles, type TPackages, type TSources } from "./repository-files.js";
import {
	addressReads,
	declaredSteps,
	unindexedFilters,
	checkAnswers,
	recordTexts,
	listOperations,
	modifierRestatements,
	qualifierRestatements,
	accessLevelRestatements,
	stepCount,
	unlistedChanges,
	misnamedWriters,
	ownProducts,
	undeclaredEffects,
	actualityContracts,
	FIRST_SENTENCE_WORDS,
	longFirstSentences,
	steppersIn,
	steppersUnder,
	undeclaredLists,
	unexercised,
	ungrammaticalPatterns,
	lexiconGaps,
	undeclaredMedia,
	misstatedFiles,
	unstatedPathOptions,
} from "./step-rules.js";
import {
	absenceCheckFindings,
	unselectableTextFindings,
	unresolvedLinkFindings,
	downstreamNameFindings,
	oneReadFindings,
	stepperNameFindings,
	onePathFindings,
	processEnvFindings,
	boundRefusalFindings,
	callerKindFindings,
	callPrimitiveFindings,
	levelComparisonFindings,
	type TCallPrimitives,
	type TListedFiles,
	type TVariableReaders,
	variableReadFindings,
	routeSurfaceFindings,
} from "./surface-rules.js";
import { buttonLookFindings, buttonWordFindings, explanationFindings, handBuiltFindings, viewFindings, viewTestFindings, type TViewComponents } from "./view-rules.js";

/** What a repository's rules read, each path from its root. */
export type TRepositoryRules = {
	/** The repository's root. */
	repository: string;
	/** The rules test, which an update of a baseline runs. */
	testFile: string;
	/** The configs of the repository's tools that aren't JSON, such as its Vitest config, each by its path, and the reason of each setting a tool's config states. */
	toolSettings: { configs: TToolConfigs; reasons: TSettingReasons };
	/** The source files that mount HTTP routes or touch the web server's app. */
	routeMounters: readonly string[];
	/** The roots of the views, and the files of the components every link and option of a page is written through, where the repository renders a page. */
	viewComponents?: TViewComponents;
	/** The source files that read `process.env`. */
	envReaders: readonly string[];
	/** The source files that read or write a module option by its name in the environment: the one read, the command line, which builds the options, and each file that reads an
	 *  option of a stepper it doesn't hold, such as the port another stepper listens on. */
	optionReaders: readonly string[];
	/** The source files that import each call primitive, which sets or widens a call's authority: the boundaries of a call, each with what it calls the primitive for. */
	callPrimitives: TCallPrimitives;
	/** The source files that compare a level for a decision other than which records a read returns, which `readableBy` alone makes, each with what it decides. */
	levelComparisons: TListedFiles;
	/** The environment variables that the functions of one source file read for every caller, each by the constant that names it. */
	variableReaders?: TVariableReaders;
	/** The directory that holds the baselines and the prose allowance file. */
	baselines: string;
	/** The roots of the code the code rules read: the source, the libraries of waypoints and the scripts. */
	codeRoots: readonly string[];
	/** Files of the code roots the read holds, which show it reads each root. */
	codeSamples: readonly string[];
	/** The types of the repository that are ports though no `ports.ts` declares them, such as a store's class (CR9). */
	ports: readonly string[];
	/** The workspace packages by name, through which one package imports another. */
	packages: TPackages;
	/** Each module private to an adapter, such as a store's writer, with the modules that may import it. */
	privateModules?: TPrivateModules;
	/** Each package whose surface the repository closes: the files that import it, the values they import, and the members and options
	 *  they don't name, such as a library's own HTTP client beside the path the repository guards. */
	packageSurfaces?: TPackageSurfaces;
	/** Each name that the files it lists alone use, such as the functions that make a private key, or a store's operation that one module checks a call before. */
	ownedNames: TOwnedNames;
	/** Each source file that opens a connection through an exit, `egress` or `endpointFetch`, with what bounds what it sends: the level of the
	 *  records it carries, or that it carries none. The gate holds an exit to its address, and this states what goes to it. */
	exits: TExits;
	/** The roots of the steppers the step rules read. */
	stepperRoots: readonly string[];
	/** The options the repository declares beside its steppers', as the base options of a run, which the count of declared options holds. */
	ownOptions?: Readonly<Record<string, Pick<TStepperOption, "internal" | "desc">>>;
	/** The steppers of each repository this one builds on, whose types its edges may reach. */
	declaredWith: readonly TStepperRoots[];
	/** Each file of a stepper that a test group loads beside the steppers an instance serves. The rules of a pattern's words read its steps with theirs. */
	testSteppers: readonly string[];
	/** The steps whose pattern selects what they act on with a word a list operation also uses, each with why it isn't a list's. */
	inputSelections: Readonly<Record<string, string>>;
	/** The types whose records keep a document a key signed and never expire, each with why its records confer no authority. */
	unexpiring: Readonly<Record<string, string>>;
	/** The roots of the prose the Writing rules read, and the paths they leave out, such as a person's documents in progress. */
	prose: { roots: readonly string[]; exclude: readonly RegExp[] };
	/** The names of the applications and organizations that build on the repository, which its files don't name, where it is a
	 *  library. Their own rules check its exports, which they read. The rules test that states them is the one file that names them. */
	downstreamNames?: readonly string[];
	/** The git pathspecs of the configs the repository tracks, each of which leaves a secret's value empty, as the environment sets it. */
	configFiles: readonly string[];
	/** The git pathspecs of the configs an instance is served from, with each config they extend, none of which loads a test module. Undefined
	 *  where no instance is served from a config of the repository. */
	servedConfigs?: readonly string[];
	/** Each config the suite that CI runs lists, by its path from the root, which runs without a .env file. */
	suite: () => readonly string[];
	/** A config directory the suite lists, which shows the suite is read. */
	suiteSample: string;
	/** The group that reads every surface of an instance as each caller that reads less than all of it: the stepper its config loads, and the option that states what a caller without a proof is allowed. */
	readers: TReadersGroup;
	/** The documents a contributor reads first. */
	firstRead: readonly string[];
	/** The directories of the declarations the repository's build writes, which another project's check reads: a declaration the read
	 *  holds, which shows the build ran, each file allowed to declare `any`, with the reason its declaration's note states, and each library
	 *  without types that a declaration may name, with the reason its reader does without them. */
	declarations: { roots: readonly string[]; sample: string; allowedAny: Readonly<Record<string, string>>; untyped: Readonly<Record<string, string>> };
};

/** The pathspec that lists every file of a repository. */
const REPOSITORY_ROOT = ".";

/** Environment variable listing newline- or comma-separated repository-relative paths that scope per-file rule checks. */
const RULE_FILES_ENV = "RULE_FILES";

function scopedRuleFiles(): ReadonlySet<string> | undefined {
	const raw = process.env[RULE_FILES_ENV];
	if (raw === undefined || raw.trim() === "") return undefined;
	const entries = raw
		.split(/[\n,]/)
		.map((entry) => entry.trim())
		.filter((entry) => entry.length > 0);
	return entries.length === 0 ? undefined : new Set(entries);
}

function scopedRoots(repository: string, roots: readonly string[], scoped: ReadonlySet<string> | undefined): readonly string[] {
	if (scoped === undefined) return roots;
	return [...scoped].filter((file) => roots.some((root) => root === REPOSITORY_ROOT || file === root || file.startsWith(`${root}/`)) && existsSync(join(repository, file)));
}

/** The roots a prose rule reads: the roots themselves for a check of every file, else the scoped files under them that hold prose,
 *  since a scoped check names each changed file and the prose rules read prose files alone. */
export function scopedProseRoots(repository: string, roots: readonly string[], scoped: ReadonlySet<string> | undefined): readonly string[] {
	return scoped === undefined ? roots : scopedRoots(repository, roots, scoped).filter((file) => isProseFile(basename(file)));
}

/** Whether the project that runs this file runs `part` of the rule suite: the part it provides, or every part where it provides none. */
const runsPart = (part: TRulePart): boolean => [undefined, part].includes(inject(RULE_PART));

/** Registers a group of rules as the tests of `part` of the rule suite, where the project that runs this file runs that part. */
export function describePart(part: TRulePart, title: string, rules: () => void, timeout?: number): void {
	if (runsPart(part)) describe(title, rules, timeout);
}

/** Registers the rules of a repository as tests. */
export function describeRepositoryRules(rules: TRepositoryRules): void {
	const { repository, testFile } = rules;
	const scoped = scopedRuleFiles();
	const baseline = (name: string): string => join(rules.baselines, `${name}.baseline.json`);
	const allFiles = sourceFiles(repository, rules.codeRoots);
	const files = scoped === undefined ? allFiles : allFiles.filter((file) => scoped.has(file));
	/** The sources parsed, for the parts whose rules read them. */
	const sources = runsPart("code") || runsPart("steps") ? parsedSources(repository, files) : new Map<string, never>();
	let tests: TSources | undefined;
	/** The test sources of the code roots, in scope, parsed once for the rules that read them. */
	const inScopedTests = (file: string): boolean => TEST_MODULE.test(file) && (scoped === undefined || scoped.has(file));
	const testSources = (): TSources => (tests ??= parsedSources(repository, typescriptFiles(repository, rules.codeRoots).filter(inScopedTests)));
	/** The sources that write a line: a feature, a waypoint, or a test that runs one, so the TypeScript of the prose roots, which hold the features, is read with the code and its tests. */
	const writtenLines = (): TSources => new Map([...sources, ...testSources(), ...parsedSources(repository, typescriptFiles(repository, proseRoots))]);
	const scopedOpt = scoped === undefined ? {} : { scopedFiles: scoped };
	const proseRoots = scopedProseRoots(repository, rules.prose.roots, scoped);
	const downstreamRoots = scopedRoots(repository, [...new Set([...rules.prose.roots, ...rules.codeRoots])], scoped);
	/** Expects each of `listed`, which `entries` names, to be a source the rules read, where they read every source. */
	const expectListed = (listed: readonly string[], entries: string): void => {
		const missing = scoped === undefined ? listed.filter((path) => !sources.has(path)) : [];
		expect(missing, `${entries} is a source the rules read`).toEqual([]);
	};
	const touchesStepSurface = scoped === undefined || [...scoped].some((file) => file.includes("stepper") || file.includes(".feature") || file.includes("waypoints"));

	describePart(
		"code",
		"the code of this repository",
		() => {
			it("reads every code root", () => {
				if (scoped !== undefined) return;
				expect(files).toEqual(expect.arrayContaining([...rules.codeSamples]));
			});

			it("leaves a secret's value empty in each tracked config, as the environment sets it", () => {
				const stated = configCredentials(repository, rules.configFiles).map(({ file, path }) => `${file}: ${path}`);
				expect(stated, "given each as the environment, and leave its value in the config empty").toEqual([]);
			});

			it("places each file in a kind position that imports only its row's kinds (CR1)", () => {
				const fix = `move a file that ${UNPOSITIONED} into its kind's directory, and import only the kinds its row of haibun's docs/architecture.md lists`;
				expect(described(codeKindFindings(repository, { sources, packages: rules.packages })), fix).toEqual([]);
			});

			const { privateModules } = rules;
			if (privateModules !== undefined)
				it("imports a module private to an adapter, such as a store's writer, only from the modules that adapter names", () => {
					expect(
						Object.keys(privateModules).filter((path) => !existsSync(join(repository, path))),
						"each private module is a file",
					).toEqual([]);
					expect(privateImportFindings(repository, { sources, packages: rules.packages }, privateModules)).toEqual([]);
				});

			const { packageSurfaces } = rules;
			if (packageSurfaces !== undefined)
				it("uses each closed package in the files and through the values its surface names, and refuses each member and option its surface refuses", () => {
					expect(described(packageSurfaceFindings(sources, packageSurfaces)), "use the package through a value its surface lists, in a file it names").toEqual([]);
				});
			it("uses each owned name, such as a function that makes a private key, only in the files that own it", () => {
				expect(described(ownedNameFindings(sources, rules.ownedNames)), "reach what the name does through a file that owns it").toEqual([]);
			});
			it("uses each I/O primitive only in the adapters that hold it, which only shrink, apart from what io-primitives.baseline.json records (review C3, C7, C10)", async () => {
				const baselineFile = baseline("io-primitives");
				const holders = existsSync(baselineFile) ? ioAdaptersIn(readBaseline(baselineFile)) : "";
				const fix = `route the request, the socket, the process or the thread through an adapter that holds its primitive and states its limits (${holders})`;
				await expectWithinBaseline({ baselineFile, found: ioPrimitiveFindings(sources), testFile, fix, ...scopedOpt });
			});
			it("exports fewer than three functions of a file that take one port, apart from what port-functions.baseline.json records (CR9)", async () => {
				const imported = new Map(sources);
				const moduleOf = (importer: string, specifier: string) => {
					const path = resolvedSource(repository, importer, specifier, rules.packages);
					if (path === undefined) return undefined;
					const held = imported.get(path) ?? parsedSource(repository, path);
					imported.set(path, held);
					return held;
				};
				const fix = "move the functions that take the port into one class that receives it in its constructor, and name the class for what it does";
				await expectWithinBaseline({ baselineFile: baseline("port-functions"), found: repeatedPortFindings(sources, moduleOf, rules.ports), testFile, fix, ...scopedOpt });
			});
			it("states what bounds what each file sends that opens a connection through an exit", () => {
				const { exits } = rules;
				expectListed(Object.keys(exits), "each exits entry");
				expect(
					described(exitFindings(sources, exits)),
					"state in `exits` which records the file sends and what bounds their level, or remove the entry of a file that sends nothing",
				).toEqual([]);
			});
			it("runs each command as an executable and an argument array, without a shell (review C8, C9)", () => {
				expect(described(shellCommandFindings(sources)), "spawn or execFile the executable with an argument array, so a path or a name stays one argument").toEqual([]);
			});
			it("states the environment of each program a source starts, which otherwise holds what a launcher handed this process alone", () => {
				expect(described(unstatedEnvFindings(sources)), "pass `env: shellEnvironment()`, or the environment the program is given").toEqual([]);
			});
			// The repositories built on a library read its exports, so each of them checks the library's exports with its own.
			if (rules.downstreamNames === undefined && scoped === undefined)
				it("exports a name only where another line names it, in this repository and in each it builds on", () => {
					expect(described(unnamedExportsIn(repository, [{ repository, roots: rules.codeRoots }, ...rules.declaredWith])), "remove the declaration").toEqual([]);
				});
			const { routeMounters, envReaders, callPrimitives, levelComparisons } = rules;
			it("imports each call primitive only in the boundaries its callPrimitives entry lists", () => {
				expectListed(
					Object.values(callPrimitives).flatMap((listed) => Object.keys(listed)),
					"each callPrimitives entry",
				);
				expect(
					described(callPrimitiveFindings(sources, callPrimitives)),
					"take a call's authority from a verdict at a listed boundary, and run the work beneath through the narrow helpers",
				).toEqual([]);
				expect(described(callerKindFindings(sources)), "derive a call from the call in force, which keeps or narrows its kind, and never state the kind").toEqual([]);
			});
			it("compares a level only in the files levelComparisons lists, each with what it decides", () => {
				expectListed(Object.keys(levelComparisons), "each levelComparisons entry");
				expect(described(levelComparisonFindings(sources, levelComparisons)), "decide which records a read returns with readableBy(accessBound(), level) and isReadable").toEqual(
					[],
				);
			});
			const { variableReaders } = rules;
			if (variableReaders !== undefined)
				it("reads each variable that variableReaders states through the functions of the one file it states", () => {
					expectListed(Object.values(variableReaders), "each variableReaders entry");
					expect(described(variableReadFindings(sources, variableReaders)), "call a function of the file that reads the variable").toEqual([]);
				});
			it("builds the refusal of a count past its bound with boundRefusal", () => {
				expect(described(boundRefusalFindings(sources)), "return boundRefusal(bound, stated, held, remedy)").toEqual([]);
			});
			it("mounts HTTP routes and touches the web app only in the files routeMounters lists", () => {
				expectListed(routeMounters, "each routeMounters entry");
				expect(described(routeSurfaceFindings(sources, routeMounters)), "mount routes through IWebServer in a listed mounter").toEqual([]);
			});
			const { viewComponents } = rules;
			if (viewComponents !== undefined)
				it("writes every link and option of a view through the components viewComponents lists", () => {
					expectListed(Object.values(viewComponents.homes).flat(), "each component");
					expect(described(handBuiltFindings(sources, viewComponents)), "render the element with the component its finding names").toEqual([]);
				});
			if (viewComponents !== undefined)
				it("shows a view's text in its template, bounds a host's height with its overflow, and calls the site from a pipeline", () => {
					const fix = "write the text in the template, state the host's overflow or a shared layout of the views' styles, and call the site from a pipeline a controller runs";
					expect(described(viewFindings(sources, viewComponents)), fix).toEqual([]);
				});
			if (viewComponents !== undefined)
				it("draws every button by one of the page's looks, and writes a word that two controls share as one constant", () => {
					expect(described(buttonLookFindings(sources, viewComponents)), "give the button the class of one of shuButtonCss's looks, and state its place alone").toEqual([]);
					expect(described(buttonWordFindings(sources, viewComponents)), "read the label's constant, or state one that each control reads").toEqual([]);
				});
			if (viewComponents !== undefined)
				it("explains how something works in a phrase of the guide, which a view links, and states what is so here in one sentence", () => {
					const fix = "state the explanation as a phrase of the guide and link it with phraseTpl, or state what is so here in one sentence";
					expect(described(explanationFindings(sources, viewComponents)), fix).toEqual([]);
				});
			it("sets a page up and mounts a view in a test through the test kit", () => {
				expect(described(viewTestFindings(testSources())), "use setupShuTest and mounted, of shu's test/setup.ts").toEqual([]);
			});
			it("names each symbol through a table of symbols, and states a symbol as a literal only there", () => {
				const views = viewComponents === undefined ? [] : viewComponents.views;
				expect(described(markFindings(new Map([...sources, ...testSources()]), views)), "read the symbol from core's domains/symbols.ts, or from the table beside its own").toEqual(
					[],
				);
			});
			it("states one thing with each symbol, over every table of this repository and of each it builds on", () => {
				const tables = [{ repository, roots: rules.codeRoots }, ...rules.declaredWith].flatMap((scope) =>
					typescriptFiles(scope.repository, scope.roots)
						.filter((file) => SYMBOL_TABLE.test(file))
						.map((file) => relative(repository, join(scope.repository, file))),
				);
				expect(described(symbolFindings(parsedSources(repository, tables))), "give the symbol a glyph of its own, a word that names it and what it means").toEqual([]);
			});
			it("reads a module option by its name only in the files optionReaders lists", () => {
				expectListed(rules.optionReaders, "each optionReaders entry");
				expect(
					described(optionReadsByName(sources, rules.optionReaders)),
					"read the option through getStepperOption, which returns its set value, else its base option's, else its default",
				).toEqual([]);
			});
			it("never mutates process.env and reads it only in the files envReaders lists", () => {
				expectListed(envReaders, "each envReaders entry");
				expect(described(processEnvFindings(sources, envReaders)), "pass heldEnvironment instead of reading or mutating process.env").toEqual([]);
			});

			it("waits on exposed state in a test, apart from the timer waits test-timer-waits.baseline.json records (review T3, T4)", async () => {
				const fix = "wait on the state the code under test exposes, or, for a test of a timer or of something that doesn't happen, state why the span is the test";
				await expectWithinBaseline({ baselineFile: baseline("test-timer-waits"), found: testTimerWaitFindings(testSources()), testFile, fix, ...scopedOpt });
			});

			it("names each test that performs I/O for the integration tier", () => {
				const outside = testTierFindings(testSources()).filter(({ file }) => file !== testFile);
				expect(described(outside), "name the test *.integration.test.ts, which runs it in the capped group").toEqual([]);
			});

			it("starts a test's server on a port that is free, which freePort returns", () => {
				expect(described(statedPortFindings(testSources())), "take the port from freePort, of core's test/lib.ts").toEqual([]);
			});

			it("checks each message the code under test produces through the constant or builder its module exports", () => {
				const fix = "export the message beside the code that produces it, as a constant or a builder, and have the code and the test both use it";
				expect(described(messageLiteralFindings(testSources())), fix).toEqual([]);
			});

			it("reads each message a line tests through the constant or builder its module exports", () => {
				const fix = "export the message beside the code that produces it, as a constant or a builder, and write the line's text through it";
				expect(described(lineMessageFindings(writtenLines())), fix).toEqual([]);
			});

			it("states each access level through the constant access-levels.ts declares for it, in a field, an argument, an action, a line and a text of JSON", () => {
				const fix = "write Access.<level>, or AccessQuery.<level> in a read, and build an action with readAction or writeAction";
				expect(described(levelTextFindings(writtenLines())), fix).toEqual([]);
			});

			it("parses what an adapter reads with its domain's schema, and doesn't assert a type with `as`", () => {
				const fix = "parse the value with its domain's schema, as core's json-text.ts parses a stored record, and use the parsed value";
				expect(described(adapterAssertionFindings(sources)), fix).toEqual([]);
			});

			it("writes declarations only from a compile that passed, through noEmitOnError in each composite config that emits", () => {
				expect(described(failedCompileConfigs(repository)), "state noEmitOnError: true in the config, or in the config it extends").toEqual([]);
			});

			it("declares each field of each exported schema with its type, apart from the files declarations.allowedAny names", () => {
				const { roots, sample, allowedAny } = rules.declarations;
				const found = anyDeclarations(repository, roots, allowedAny);
				expect(existsSync(join(repository, sample)), `${sample} exists, so the build wrote the declarations the rule reads`).toBe(true);
				expect(described(found), "build again, since a failed compile writes any where a type didn't resolve, and fix the type the compile refused").toEqual([]);
			});

			it("names in each declaration only modules whose types its reader reads, apart from the libraries declarations.untyped names", () => {
				const { roots, untyped } = rules.declarations;
				const found = unreadDeclarationModules(repository, roots, untyped);
				expect(described(found), "state the path in the exports of the module's package, or a type of the repository's own in place of an untyped library's").toEqual([]);
			});

			it("names each compact IRI through the constant vocabularies.ts declares for it", () => {
				expect(described(compactIriFindings(sources)), "import the IRI's constant from vocabularies.ts, and declare it there where it isn't declared").toEqual([]);
			});

			it("names each IRI under a namespace vocabularies.ts declares through the constant it declares for it", () => {
				expect(described(coinedIriFindings(sources)), "import the IRI's constant from vocabularies.ts, and declare it there where it isn't declared").toEqual([]);
			});

			it("states an address on another host as something to load only where an operator's setting selects the host", () => {
				const fix = "serve what the address names from the instance, or take the host from an option. The module that declares the hosts an option selects is domains/hosts.ts";
				expect(described(outsideAddressFindings(sources)), fix).toEqual([]);
			});

			it("reads a relation of a hierarchy through isSubPropertyOf, not by an equality test", () => {
				expect(described(oneRelationFindings(sources)), "test the relation with isSubPropertyOf(rel, LinkRelations.KEY.rel), which reads each relation beneath it").toEqual([]);
			});

			it("reaches step dispatch and a step's action only through the logic engine's prover", () => {
				expect(described(onePathFindings(sources)), "prove the step through proveStep, which dispatches each call of its proof").toEqual([]);
			});

			it("reads the store in the logic engine only through its reader", () => {
				const fix = "read the store through readerOf in haibun's modules/logic/src/pipelines/reads.ts, which returns the engine's reads";
				expect(described(oneReadFindings(sources)), fix).toEqual([]);
			});

			it("states each stepper's name in one constant, and reads a class's name through constructorName", async () => {
				const names = new Set((await steppersUnder(repository, rules.stepperRoots)).map(({ stepper }) => constructorName(stepper)));
				const fix = "import the constant that states the stepper's name, and read an instance's class name through constructorName";
				expect(described(stepperNameFindings(sources, names)), fix).toEqual([]);
			});

			it("leaves all the text of its pages selectable", () => {
				const found = unselectableTextFindings(repository, rules.codeRoots, rules.prose.exclude);
				expect(described(found), "remove the style; where a drag would select text, prevent the default of the pointer event that starts it").toEqual([]);
			});

			it("states each safety check over a class expression positively", () => {
				const found = absenceCheckFindings(repository, proseRoots, rules.prose.exclude);
				const fix = "prove containment, such as `every {class} is a {class}`, which fails closed with its witness; the open world doesn't prove an absence";
				expect(described(found), fix).toEqual([]);
			});

			const { downstreamNames } = rules;
			if (downstreamNames !== undefined)
				it("doesn't name an application built on it", () => {
					const found = downstreamNameFindings(repository, downstreamRoots, { names: downstreamNames, statedIn: testFile }, rules.prose.exclude);
					expect(described(found), "state the general concept, and move the application's example into the application's own repository").toEqual([]);
				});
		},
		REPOSITORY_SCAN_MS,
	);

	describePart(
		"steps",
		"the steps of this repository",
		() => {
			it("are each exercised, are counted, don't page their own lists, declare their lists, take no access level in a slot of their own, state each modifier's condition by its own group, and read as lines of the flat grammar, apart from what steps.baseline.json records", async () => {
				if (!touchesStepSurface) return;
				const steppers = [...(await steppersUnder(repository, rules.stepperRoots)), ...(await steppersIn(repository, rules.testSteppers))];
				const steps = declaredSteps(steppers);
				const found = [
					...unexercised(repository, steps),
					...stepCount(steps),
					...listOperations(steps, rules.inputSelections),
					...undeclaredLists(steppers, steps),
					...unindexedFilters(repository, steppers),
					...checkAnswers(steppers),
					...recordTexts(repository),
					...qualifierRestatements(steps),
					...accessLevelRestatements(steppers, steps),
					...modifierRestatements(steps),
					...ungrammaticalPatterns(steps),
				];
				const fix =
					"exercise it in a feature or a unit test, remove the step another replaces, read a list through its combinators, declare the domain's list, index the field a quantifier filters by, return a check's finding as its verdict (actionJudged or actionRefuted) with its products beside it, take a reference to the record a waypoint is about ({name: <type>-ref}), state a level by the line's qualifier, end the pattern with the modifier's own group (withModifiers), state a time limit with `until … within`, or declare the pattern in the flat grammar's words, which hold no operator of their own, no comma between words and no comparison name";
				await expectWithinBaseline({ baselineFile: baseline("steps"), found, testFile, fix });
			});

			it("requires of each step the actions required-actions.json records for it", async () => {
				if (!touchesStepSurface) return;
				const steps = (await steppersUnder(repository, rules.stepperRoots)).flatMap(({ stepper }) =>
					Object.entries(stepper.steps).map(
						([key, step]) => [`${constructorName(stepper)}.${key}`, actionsRequired(stepRequirements(constructorName(stepper), key, step)).join(",")] as const,
					),
				);
				const targetFile = join(rules.baselines, "required-actions.json");
				const schema = schemaHrefFor(targetFile, SCHEMA_PACKAGES.core, CORE_SCHEMAS.requiredActions);
				const sorted = Object.fromEntries(steps.sort(([a], [b]) => a.localeCompare(b)));
				const required = schema === undefined ? sorted : { [SCHEMA_KEY]: schema, ...sorted };
				await expect(`${JSON.stringify(required, null, "\t")}\n`).toMatchFileSnapshot(targetFile);
			});

			it("keeps what each step returns from a reader of unrestricted records alone, where the step doesn't state who may read it", async () => {
				if (!touchesStepSurface) return;
				const returned = await publicReturns((await steppersUnder(repository, rules.stepperRoots)).map(({ stepper }) => stepper));
				expect(Object.keys(returned).length, "steps return products without a stated level").toBeGreaterThan(0);
				expect(Object.fromEntries(Object.entries(returned).filter(([, places]) => places.length > 0))).toEqual({});
			});

			it("requires an action of the host's files of each step that takes a path of the host and of no other, takes each such path in a parameter that is judged, and states what the instance keeps at each path an option names", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const fix =
					"take a path of the host as DOMAIN_FILE_PATH, or a git repository as DOMAIN_REPOSITORY, and state `alsoRequires` with READ_FILES_ACTION or WRITE_FILES_ACTION, or take another kind of place in a domain of its own; state an option's `keeps` as `keepsPath` where the instance keeps its own files there, and as `keepsNothing` where a person supplies them";
				expect(described([...misstatedFiles(steppers), ...unstatedPathOptions(steppers)]), fix).toEqual([]);
			});

			it("states the common noun of each persisted domain and the action phrase of each step, apart from the arguments its pattern takes", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const fix =
					"declare the domain's `noun` with its singular and its plural, and state each step's phrase in its stepper's `getConcerns()` phrases: the words a surface shows for the step beside the arguments its pattern takes";
				expect(described(lexiconGaps(steppers, declaredSteps(steppers))), fix).toEqual([]);
			});

			it("declares the media of each step's and each domain's description that holds markdown", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				expect(described(undeclaredMedia(steppers)), "declare `descriptionMedia: MEDIA_TYPE.markdown`, so each surface renders the description as markdown").toEqual([]);
			});

			it("records each root beyond the instance's that a step admits, and each component's delegation, with its reason, as grants.json records it", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const admitting = steppers.flatMap(({ stepper }) =>
					Object.entries(stepper.steps).flatMap(([key, step]) =>
						step.admitsOwnRoot === undefined ? [] : [[`${constructorName(stepper)}.${key}`, { admitsOwnRoot: step.admitsOwnRoot.because }] as const],
					),
				);
				const delegated = steppers.flatMap(({ stepper }) =>
					declaredComponents(stepper).map(({ component, allows, because }) => {
						const target = componentTargetPath({ component, reads: allows.reads });
						return [`${constructorName(stepper)}.${component}`, { component: { target, allows, because } }] as const;
					}),
				);
				const targetFile = join(rules.baselines, "grants.json");
				const schema = schemaHrefFor(targetFile, SCHEMA_PACKAGES.core, CORE_SCHEMAS.grants);
				const sorted = Object.fromEntries([...admitting, ...delegated].sort(([a], [b]) => a.localeCompare(b)));
				const grants = schema === undefined ? sorted : { [SCHEMA_KEY]: schema, ...sorted };
				await expect(`${JSON.stringify(grants, null, "\t")}\n`).toMatchFileSnapshot(targetFile);
			});

			// C-DECISION: the types' schemas change with their own files, which a scope of steppers and features doesn't name, so this reads them in every scope.
			it("holds the JSON Schema of each persisted type stored-types.json records, which a reviewer reads before a stored record's shape changes", async () => {
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				await expect(wireSchemasText(storedTypeSchemas(steppers.flatMap(({ stepper }) => declaredDomains(stepper))))).toMatchFileSnapshot(
					join(rules.baselines, "stored-types.json"),
				);
			});

			it("holds an update of each stored type whose shape changes, which brings the records a store holds to it", async () => {
				const steppers = (await steppersUnder(repository, rules.stepperRoots)).map(({ stepper }) => stepper);
				const [held, updates] = [readStoredTypes(join(rules.baselines, "stored-types.json")), await updatesIn(steppers.flatMap(declaredUpdates))];
				const fix =
					"state the shape the type had in a file of the module's `updates` folder, with what a record of it becomes (`TRecordUpdate`), and name the file in the stepper's `concerns.updates`; a type stored-types.json doesn't hold needs none";
				expect(unupdatedTypes(held, steppers.flatMap(declaredDomains), updates), fix).toEqual([]);
			});

			it("requires an expiry of each type whose records keep a document a key signed, apart from the types unexpiring lists", async () => {
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const found = unexpiringTypes(steppers.flatMap(({ stepper }) => declaredDomains(stepper)));
				const fix =
					"declare a property of the type that states when the record ends (expires or validUntil) and require it in the type's schema, so what its key signed for ends where no one revokes it, or list the type in unexpiring with why its records confer no authority";
				expect(found, fix).toEqual(Object.keys(rules.unexpiring).sort());
			});

			it("states which field or edge of each persisted type titles its records", async () => {
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const fix =
					"declare the topology's `displayLabel`: the field whose value names a record of the type to a reader, or the edge to the record whose title names it, or `id` where the id is itself a name";
				expect(untitledTypes(steppers.flatMap(({ stepper }) => declaredDomains(stepper))), fix).toEqual([]);
			});

			it("declares each type an edge reaches, in this repository or one it builds on", async () => {
				const own = (await steppersUnder(repository, rules.stepperRoots)).map(({ stepper }) => stepper);
				const { domains } = declarationsOf([...(await builtSteppersOf(rules.declaredWith)), ...own]);
				const fix = "name the type by its label's constant, declare it, or widen the edge to any record, since no store holds a record of the type and the link would open nothing";
				expect(undeclaredTargets(Object.values(domains)), fix).toEqual([]);
			});

			it("states each stepper option's default once, in its declaration's `default`, which getStepperOption returns, and the secrets a credential holds", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const fix =
					"declare the value in the option's `default`, a value its parse reads, read it through getStepperOption, and remove the fallback in code and the default its description restates. Declare the `secrets` of an option whose value is a credential or holds one";
				expect(described([...optionDeclarationFindings(steppers), ...optionFallbackFindings(sources)]), fix).toEqual([]);
			});

			it("declares no more options, of those an operator sets and of those that are internal, than options.baseline.json records", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const options: Pick<TStepperOption, "internal" | "desc">[] = [
					...Object.values(rules.ownOptions ?? {}),
					...steppers.flatMap(({ stepper }) => Object.values((stepper as IHasOptions).options ?? {})),
				];
				const fix =
					"state a limit, a time limit or a value only a test changes as a constant of the code, have the option read its base option, and remove an option that another replaces. An option exists only where a deployment has a reason to differ";
				await expectWithinBaseline({ baselineFile: baseline("options"), found: optionCount(options), testFile, fix });
			});

			it("names the persisted types each declared ticker works over", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const domains = mapDefinitionsToDomains(
					steppers.flatMap(({ stepper }) => declaredDomains(stepper)),
					resolveOrigin,
				);
				const tickers = steppers.flatMap(({ stepper }) =>
					declaredTickers(stepper).map(({ id, targetCollection }) => ({ stepper: constructorName(stepper), id, targetCollection, starts: false })),
				);
				expect(tickerRefusals(tickers, true, domains)).toEqual([]);
			});

			it("resolve each line of this repository's library waypoints, whose proofs each read a parameter where the waypoint takes one, and don't read only what their own wayfare binds", async () => {
				if (!touchesStepSurface) return;
				const own = [...(await steppersUnder(repository, rules.stepperRoots)), ...(await steppersIn(repository, rules.testSteppers))].map(({ stepper }) => stepper);
				const fix = `state the line as a step declares it; ${LINT_FINDING_FIX[LINT_FINDING.UNREAD_PARAMETERS]}; ${LINT_FINDING_FIX[LINT_FINDING.OWN_WAYFARE_PROOF]}`;
				expect(described(await libraryWaypointFindings(repository, [...own, ...(await builtSteppersOf(rules.declaredWith))])), fix).toEqual([]);
			});

			it("describe each step so that its first sentence is enough to choose it by", async () => {
				if (!touchesStepSurface) return;
				const fix = `say what the step does in a first sentence of at most ${FIRST_SENTENCE_WORDS} words, and put the rest after it`;
				expect(described(longFirstSentences(await steppersUnder(repository, rules.stepperRoots))), fix).toEqual([]);
			});

			it("list each write beyond a step's products in its contract's changes, have dispatch write each step's stored products, and state what a step does outside the store", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const steps = declaredSteps(steppers);
				const fix =
					"declare contract.changes on the step: the field of each record type it writes beyond its products, or an empty list where it writes only its products; declare contract.written where the step returns its stored products for dispatch to write; name a step that writes a type in the type's writtenByEngine, where the type names its writers; and state the schema.org Action type of what a stepper's steps do outside the store in its declareSteps, with a ReadAction on a step that only reads, or a ViewAction on a step that opens a view, whose call actuality records. State a CheckAction in place of readsAt on a step that sends a request to the address it takes";
				const found = [
					...unlistedChanges(steps),
					...ownProducts(steppers, steps),
					...misnamedWriters(steppers, steps),
					...actualityContracts(steppers, steps),
					...undeclaredEffects(repository, steppers),
					...addressReads(repository, steppers),
				];
				expect(described(found), fix).toEqual([]);
			});
		},
		REPOSITORY_SCAN_MS,
	);

	describePart(
		"prose",
		"the prose of this repository",
		() => {
			it("breaks each rule at most as often as its baseline records", async () => {
				const found = proseFindings(repository, { ...rules.prose, roots: proseRoots, allowedFile: join(rules.baselines, "prose.allowed.json") });
				const fix = "rewrite the prose, or allow its text in prose.allowed.json with the reason it doesn't break the rule";
				await expectWithinBaseline({ baselineFile: baseline("prose"), found, testFile, fix, ...scopedOpt });
			});

			it("links each path a document names, relative or on a GitHub branch, to a file that holds it (D4)", () => {
				const found = unresolvedLinkFindings(repository, proseRoots, rules.prose.exclude);
				expect(described(found), "correct the link's path, push the branch that holds its file, or remove the link where its file was removed").toEqual([]);
			});
		},
		REPOSITORY_SCAN_MS,
	);

	describePart("groups", "the groups, scripts and first-read documents of this repository", () => {
		it("leaves every option of haibun out of a script, so the config the script's command reads holds it (TX9)", () => {
			expect(described(optionAssignments(repository)), "move each option to the options or moduleOptions of the config the script's command reads").toEqual([]);
		});

		it("states in each package.json the repository and the package's directory in it, so a declaration's source link is the same in a checkout and in an image", () => {
			expect(described(unstatedRepositories(repository)), "state the package's repository, with its url and its directory").toEqual([]);
		});

		it("has scripts that stay valid shell where an argument follows, as a command that passes an option appends one (TX3)", () => {
			const scripts = trackedFiles(repository, "*package.json").flatMap((file) =>
				Object.entries((JSON.parse(readFileSync(join(repository, file), "utf-8")) as { scripts?: Record<string, string> }).scripts ?? {}).map(([name, script]) => ({
					file,
					name,
					script,
				})),
			);
			for (const { file, name, script } of scripts) {
				const checked = spawnSync("sh", ["-n", "-c", `${script} --with-steppers=debugger-stepper`], { encoding: "utf-8" });
				expect(checked.status, `${file} script ${name}: ${checked.stderr}`).toBe(0);
			}
		});

		it("doesn't commit a symbolic link, or name a parent path in a group's config, a package's script or a feature's import of a package's code", () => {
			expect(described(linksAndParentPaths(repository)), "name what the path names by its package, or move it into the group").toEqual([]);
		});

		it("tracks the actualities file of every config the suite lists, and of each instance under it, and every baseline", () => {
			const listed = [...new Set(rules.suite().map((config) => dirname(config)))];
			expect(listed, "the suite lists the configs").toContain(rules.suiteSample);
			expect(described(untrackedRecords(repository, listed)), "commit each file with the code it measures").toEqual([]);
		});

		it("lists a config of the group that reads every surface of an instance as each caller that reads less than all of it", () => {
			const configs = rules.suite().map((config) => GroupConfigSchema.parse(JSON.parse(readFileSync(join(repository, config), "utf-8"))));
			expect(listsReadersGroup(configs, rules.readers), READERS_GROUP_MISSING).toBe(true);
		});

		it("merges the actualities file of every config the suite lists by its entries", () => {
			const listed = [...new Set(rules.suite().map((config) => dirname(config)))];
			expect(described(recordsMergedByLine(repository, listed)), "name the merge driver in .gitattributes").toEqual([]);
		});

		it("names only paths that the repository holds (TX13)", () => {
			expect(described(brokenPaths(repository, rules.firstRead, rules.packages)), "correct each path or remove it").toEqual([]);
		});

		if (rules.servedConfigs !== undefined) {
			const { servedConfigs } = rules;
			it("doesn't load a test module in a config an instance is served from", () => {
				expect(described(servedTestModules(repository, servedConfigs)), "load the test module in a test group's config").toEqual([]);
			});
		}

		it("gives the reason of each setting that a config of its tools states, in the list toolSettings holds", () => {
			const found = toolSettingFindings({ ...trackedToolConfigs(repository), ...rules.toolSettings.configs }, rules.toolSettings.reasons);
			expect(described(found), "remove a setting the tool applies by default, or state in toolSettings.reasons the fault the setting prevents").toEqual([]);
		});

		it("states a resolving $schema on every haibun JSON file", () => {
			expect(described(jsonSchemaFindings(repository)), "add the file's $schema pointing to its generated schema in node_modules/@haibun").toEqual([]);
		});
	});
}
