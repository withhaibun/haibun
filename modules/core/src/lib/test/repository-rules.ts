/**
 * The rules every repository built on haibun holds itself to, as one suite a repository's rules test calls with its roots: its source
 * held to the kinds of code, refusals and defaults of docs/architecture.md, to the one path of a call through the logic engine's
 * prover and the one read of the store through its reader; its steps held to the step rules; its prose held to the Writing rules;
 * and its groups, scripts and first-read documents held to the group rules. A file holds each finding at most as often as the
 * rule's baseline file, in the repository's baselines directory, records.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as z from "zod";
import { configCredentials } from "./config-credentials.js";
import { describe, expect, it } from "vitest";
import { CORE_SCHEMAS, SCHEMA_KEY, SCHEMA_PACKAGES, schemaHrefFor } from "../adapters/schema-href.js";
import { expectWithinBaseline, readBaseline, REPOSITORY_SCAN_MS } from "./baseline.js";
import { adapterAssertionFindings, codeKindFindings, privateImportFindings, testCastFindings, testTimerWaitFindings, UNPOSITIONED, type TPrivateModules } from "./code-kinds.js";
import { defaultFindings } from "./default-rules.js";
import { anyDeclarations, failedCompileConfigs } from "./declaration-rules.js";
import { compactIriFindings, repeatedTermFindings } from "./literal-rules.js";
import { duplicateBlockFindings, duplicateSchemaNameFindings } from "./duplication-rules.js";
import { ioAdaptersIn, ioPrimitiveFindings, packageSurfaceFindings, shellCommandFindings, type TPackageSurfaces } from "./package-surfaces.js";
import { brokenPaths, jsonSchemaFindings, linksAndParentPaths, optionAssignments, recordsMergedByLine, trackedFiles, untrackedRecords } from "./group-rules.js";
import { requiredAction } from "../domains/actions.js";
import { declaredSources } from "../../steps/root.js";
import type { TStepDescriptor } from "../steps/domains/step-discovery.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { domainDeclaredAt } from "../domains/declared-at.js";
import { constructorName, errorDetail } from "../domains/util.js";
import { tickerRefusals } from "../steps/derivations/ticker-declarations.js";
import { declaredComponents, declaredDomains, declaredTickers } from "../steps/domains/stepper.js";
import { componentPath } from "../domains/authority-types.js";
import { proseFindings } from "./prose-baseline.js";
import { testIdRegistrationFindings } from "./feature-targets.js";
import { statementsAsWrittenFindings } from "./feature-statements.js";
import { KIREJI_FEATURE_EXTENSION } from "../domains/features.js";
import { isProseFile } from "./prose-sources.js";

/** The JSON schema of `scripts/required-actions.json`. */
export const RequiredActionsFileSchema = z.object({ [SCHEMA_KEY]: z.string().optional() }).catchall(z.string());

/** The JSON schema of `scripts/grants.json`. */
export const GrantsFileSchema = z
	.object({ [SCHEMA_KEY]: z.string().optional() })
	.catchall(
		z.union([
			z.object({ admitsOwnRoot: z.string() }),
			z.object({
				component: z.object({ target: z.string(), allows: z.union([z.object({ actions: z.array(z.string()) }), z.object({ steps: z.array(z.string()) })]), because: z.string() }),
			}),
		]),
	);
import { refusalFindings, thrownMessageFindings } from "./refusal-rules.js";
import { parsedSources, sourceFiles, TEST_MODULE, typescriptFiles, type TPackages } from "./repository-files.js";
import {
	declaredSteps,
	fixedStatements,
	unindexedFilters,
	listOperations,
	nearDuplicates,
	oneCallSite,
	startsWithoutParameters,
	stepCount,
	unlistedChanges,
	ownProducts,
	actualityContracts,
	steppersUnder,
	undeclaredLists,
	unexercised,
} from "./step-rules.js";
import {
	absenceCheckFindings,
	unresolvedLinkFindings,
	downstreamNameFindings,
	oneReadFindings,
	onePathFindings,
	processEnvFindings,
	callPrimitiveFindings,
	type TCallPrimitives,
	routeSurfaceFindings,
	unboundedReadFindings,
	untypedStepsFindings,
	vocabularyFindings,
} from "./surface-rules.js";

/** What a repository's rules read, each path from its root. */
export type TRepositoryRules = {
	/** The repository's root. */
	repository: string;
	/** The rules test, which an update of a baseline runs. */
	testFile: string;
	/** The source files that mount HTTP routes or touch the web server's app. */
	routeMounters: readonly string[];
	/** The source files that read `process.env`. */
	envReaders: readonly string[];
	/** The source files that import each call primitive, which sets or widens a call's authority: the boundaries of a call. */
	callPrimitives: TCallPrimitives;
	/** The directory that holds the baselines and the prose allowance file. */
	baselines: string;
	/** The roots of the code the code rules read: the source, the libraries of waypoints and the scripts. */
	codeRoots: readonly string[];
	/** Files of the code roots the read holds, which show it reads each root. */
	codeSamples: readonly string[];
	/** The workspace packages by name, through which one package imports another. */
	packages: TPackages;
	/** Each module private to an adapter, such as a store's writer, with the modules that may import it. */
	privateModules?: TPrivateModules;
	/** Each package whose surface the repository closes: the files that import it, the values they import, and the members and options
	 *  they don't name, such as a library's own HTTP client beside the path the repository guards. */
	packageSurfaces?: TPackageSurfaces;
	/** The roots of the steppers the step rules read. */
	stepperRoots: readonly string[];
	/** The steps whose pattern selects what they act on with a word a list operation also uses, each with why it isn't a list's. */
	inputSelections: Readonly<Record<string, string>>;
	/** The roots of the prose the Writing rules read, and the paths they leave out, such as a person's documents in progress. */
	prose: { roots: readonly string[]; exclude: readonly RegExp[] };
	/** The names of the applications and organizations that build on the repository, which its files don't name, where it is a
	 *  library. The rules test that states them is the one file that names them. */
	downstreamNames?: readonly string[];
	/** The document whose vocabulary table names the terms of the concepts, where the repository holds one. */
	vocabularyTable?: string;
	/** The git pathspecs of the configs the repository tracks, each of which leaves a secret's value empty, as the environment sets it. */
	configFiles: readonly string[];
	/** Each config the suite that CI runs lists, by its path from the root, which runs without a .env file. */
	suite: () => readonly string[];
	/** A config directory the suite lists, which shows the suite is read. */
	suiteSample: string;
	/** The documents a contributor reads first. */
	firstRead: readonly string[];
	/** The directories of the declarations the repository's build writes, which another project's check reads: a declaration the read
	 *  holds, which shows the build ran, and each file allowed to declare `any`, with the reason its declaration's note states. */
	declarations: { roots: readonly string[]; sample: string; allowedAny: Readonly<Record<string, string>> };
};

/** The pathspec that lists every file of a repository. */
const REPOSITORY_ROOT = ".";

const described = (found: { file: string; finding: string }[]): string[] => found.map(({ file, finding }) => `${file} ${finding}`);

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

/** Registers the rules of a repository as tests. */
export function describeRepositoryRules(rules: TRepositoryRules): void {
	const { repository, testFile } = rules;
	const scoped = scopedRuleFiles();
	const baseline = (name: string): string => join(rules.baselines, `${name}.baseline.json`);
	const allFiles = sourceFiles(repository, rules.codeRoots);
	const files = scoped === undefined ? allFiles : allFiles.filter((file) => scoped.has(file));
	const sources = parsedSources(repository, files);
	const scopedOpt = scoped === undefined ? {} : { scopedFiles: scoped };
	const proseRoots = scopedProseRoots(repository, rules.prose.roots, scoped);
	const downstreamRoots = scopedRoots(repository, [...new Set([...rules.prose.roots, ...rules.codeRoots])], scoped);
	const touchesStepSurface = scoped === undefined || [...scoped].some((file) => file.includes("stepper") || file.includes(".feature") || file.includes("waypoints"));

	describe(
		"the code of this repository",
		() => {
			it("reads every code root", () => {
				if (scoped !== undefined) return;
				expect(files).toEqual(expect.arrayContaining([...rules.codeSamples]));
			});

			it("leaves a secret's value empty in each tracked config, as the environment sets it", () => {
				const stated = configCredentials(repository, rules.configFiles).map(({ file, path }) => `${file}: ${path}`);
				expect(stated, "set each from the environment, and leave its value in the config empty").toEqual([]);
			});

			it("places each file in a kind position that imports only its row's kinds, apart from what code-kinds.baseline.json records (CR1)", async () => {
				const fix = `move a file that ${UNPOSITIONED} into its kind's directory, and import only the kinds its row of haibun's docs/architecture.md lists`;
				await expectWithinBaseline({
					baselineFile: baseline("code-kinds"),
					found: codeKindFindings(repository, { sources, packages: rules.packages }),
					testFile,
					fix,
					...scopedOpt,
				});
			});

			const { privateModules } = rules;
			if (privateModules !== undefined)
				it("imports a module private to an adapter, such as a store's writer, only from the modules that adapter names", () => {
					if (scoped === undefined)
						expect(
							Object.keys(privateModules).filter((path) => !sources.has(path)),
							"each private module is a source the rules read",
						).toEqual([]);
					expect(privateImportFindings(repository, { sources, packages: rules.packages }, privateModules)).toEqual([]);
				});

			const { packageSurfaces } = rules;
			if (packageSurfaces !== undefined)
				it("uses each closed package in the files and through the values its surface names, and refuses each member and option its surface refuses", () => {
					expect(described(packageSurfaceFindings(sources, packageSurfaces)), "use the package through a value its surface lists, in a file it names").toEqual([]);
				});
			it("uses each I/O primitive only in the adapters that hold it, which only shrink, apart from what io-primitives.baseline.json records (review C3, C7, C10)", async () => {
				const baselineFile = baseline("io-primitives");
				const holders = existsSync(baselineFile) ? ioAdaptersIn(readBaseline(baselineFile)) : "";
				const fix = `route the request, the socket, the process or the thread through an adapter that holds its primitive and states its limits (${holders})`;
				await expectWithinBaseline({ baselineFile, found: ioPrimitiveFindings(sources), testFile, fix, ...scopedOpt });
			});
			it("runs each command as an executable and an argument array, without a shell (review C8, C9)", () => {
				expect(described(shellCommandFindings(sources)), "spawn or execFile the executable with an argument array, so a path or a name stays one argument").toEqual([]);
			});
			const { routeMounters, envReaders, callPrimitives } = rules;
			it("imports each call primitive only in the boundaries its callPrimitives entry lists", () => {
				if (scoped === undefined)
					expect(
						Object.values(callPrimitives).flatMap((files) => files.filter((path) => !sources.has(path))),
						"each callPrimitives entry is a source the rules read",
					).toEqual([]);
				expect(
					described(callPrimitiveFindings(sources, callPrimitives)),
					"take a call's authority from a verdict at a listed boundary, and run the work beneath through the narrow helpers",
				).toEqual([]);
			});
			it("mounts HTTP routes and touches the web app only in the files routeMounters lists", () => {
				if (scoped === undefined)
					expect(
						routeMounters.filter((path) => !sources.has(path)),
						"each routeMounters entry is a source the rules read",
					).toEqual([]);
				expect(described(routeSurfaceFindings(sources, routeMounters)), "mount routes through IWebServer in a listed mounter").toEqual([]);
			});
			it("never mutates process.env and reads it only in the files envReaders lists", () => {
				if (scoped === undefined)
					expect(
						envReaders.filter((path) => !sources.has(path)),
						"each envReaders entry is a source the rules read",
					).toEqual([]);
				expect(described(processEnvFindings(sources, envReaders)), "pass heldEnvironment instead of reading or mutating process.env").toEqual([]);
			});

			it("builds a test's fixture through the schema the code under test parses, apart from the casts test-casts.baseline.json records (review T6)", async () => {
				const tests = typescriptFiles(repository, rules.codeRoots).filter((file) => TEST_MODULE.test(file) && (scoped === undefined || scoped.has(file)));
				const fix = "build the fixture through the schema the code under test parses, or a test library's builder, in place of casting it";
				await expectWithinBaseline({ baselineFile: baseline("test-casts"), found: testCastFindings(parsedSources(repository, tests)), testFile, fix, ...scopedOpt });
			});
			it("waits on exposed state in a test, apart from the timer waits test-timer-waits.baseline.json records (review T3, T4)", async () => {
				const tests = typescriptFiles(repository, rules.codeRoots).filter((file) => TEST_MODULE.test(file) && (scoped === undefined || scoped.has(file)));
				const fix = "wait on the state the code under test exposes, or, for a test of a timer or of something that doesn't happen, state why the span is the test";
				await expectWithinBaseline({ baselineFile: baseline("test-timer-waits"), found: testTimerWaitFindings(parsedSources(repository, tests)), testFile, fix, ...scopedOpt });
			});

			it("names a feature's targets by their concerns, apart from the test-id registrations page-test-ids.baseline.json records", { timeout: REPOSITORY_SCAN_MS }, async () => {
				const suiteDirectories = [...new Set(rules.suite().map((config) => dirname(config)))];
				const features = typescriptFiles(repository, suiteDirectories).filter((file) => file.endsWith(KIREJI_FEATURE_EXTENSION) && (scoped === undefined || scoped.has(file)));
				const fix = "name the element by its concern (`prefix:name`, which its custom element's name states) in place of registering a test id";
				await expectWithinBaseline({ baselineFile: baseline("page-test-ids"), found: testIdRegistrationFindings(repository, features), testFile, fix, ...scopedOpt });
			});

			it("states each step of a feature through its action from withAction, whose statement renders as its canonical line, apart from the lines with-statements-as-written.baseline.json records", {
				timeout: REPOSITORY_SCAN_MS,
			}, async () => {
				const suiteDirectories = [...new Set(rules.suite().map((config) => dirname(config)))];
				const features = typescriptFiles(repository, [...suiteDirectories, ...rules.codeRoots]).filter(
					(file) => file.endsWith(KIREJI_FEATURE_EXTENSION) && (scoped === undefined || scoped.has(file)),
				);
				const fix = "state the step through its stepper's action from withAction, whose statement renders as the step's canonical line, in place of its line as text";
				await expectWithinBaseline({
					baselineFile: baseline("with-statements-as-written"),
					found: statementsAsWrittenFindings(parsedSources(repository, [...new Set(features)])),
					testFile,
					fix,
					...scopedOpt,
				});
			});

			it("parses what an adapter reads with its domain's schema, and doesn't assert a type with `as`, apart from what adapter-assertions.baseline.json records", async () => {
				const fix = "parse the value with its domain's schema, as core's json-text.ts parses a stored record, and use the parsed value";
				await expectWithinBaseline({ baselineFile: baseline("adapter-assertions"), found: adapterAssertionFindings(sources), testFile, fix, ...scopedOpt });
			});

			it("states each refusal's cause and carries a remedy a caller can act on, apart from what refusals.baseline.json records (CR5)", async () => {
				const fix = "state what failed and why in the refusal's own words, and carry the remedy a caller can act on as data";
				await expectWithinBaseline({ baselineFile: baseline("refusals"), found: refusalFindings(sources), testFile, fix, ...scopedOpt });
			});

			it("states the cause of each error a runtime path throws, apart from what thrown-messages.baseline.json records (D19)", async () => {
				const fix = "state what failed and why, and what a reader does next, in the error's own words";
				await expectWithinBaseline({ baselineFile: baseline("thrown-messages"), found: thrownMessageFindings(sources), testFile, fix, ...scopedOpt });
			});

			it("doesn't state a default value, apart from what defaults.baseline.json records (CR8)", async () => {
				const fix = "refuse the absent value with a message that names what supplies it, or type it as optional and read its absence by name";
				await expectWithinBaseline({ baselineFile: baseline("defaults"), found: defaultFindings(sources), testFile, fix, ...scopedOpt });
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

			it("names each compact IRI through the constant vocabularies.ts declares for it", () => {
				expect(described(compactIriFindings(sources)), "import the IRI's constant from vocabularies.ts, and declare it there where it isn't declared").toEqual([]);
			});

			it("names each term a file writes more than once through a constant, apart from what repeated-terms.baseline.json records", async () => {
				const fix = "declare the term once as a constant, in the domain that holds the concept, and name it through the constant";
				await expectWithinBaseline({ baselineFile: baseline("repeated-terms"), found: repeatedTermFindings(sources), testFile, fix, ...scopedOpt });
			});

			it("doesn't duplicate a code block of 8 or more lines across or within its files", () => {
				expect(described(duplicateBlockFindings(sources)), "extract the repeated lines into one shared helper or data table").toEqual([]);
			});

			it("exports each *Schema under one name across its files", () => {
				expect(described(duplicateSchemaNameFindings(sources)), "reuse the existing schema, or give a distinct concept its own schema name").toEqual([]);
			});

			it("reaches step dispatch and a step's action only through the logic engine's prover, apart from what one-path.baseline.json records", async () => {
				const fix = "prove the step through proveStep, which dispatches each call of its proof";
				await expectWithinBaseline({ baselineFile: baseline("one-path"), found: onePathFindings(sources), testFile, fix, ...scopedOpt });
			});

			it("reads the store in the logic engine only through its reader, apart from what one-read.baseline.json records", async () => {
				const fix = "read the store through readerOf in haibun's modules/logic/src/pipelines/reads.ts, which returns the engine's reads";
				await expectWithinBaseline({ baselineFile: baseline("one-read"), found: oneReadFindings(sources), testFile, fix, ...scopedOpt });
			});

			it("declares each stepper's steps through declareSteps, in every TypeScript file it holds", () => {
				const allTs = typescriptFiles(repository, [REPOSITORY_ROOT]);
				const typescript = parsedSources(repository, scoped === undefined ? allTs : allTs.filter((file) => scoped.has(file)));
				expect(described(untypedStepsFindings(typescript)), "set the steps property from declareSteps({ ... }), which types each action's arguments from its pattern").toEqual([]);
			});

			it("states the bound of each read of pages of records outside an export and the tests", () => {
				expect(described(unboundedReadFindings(sources))).toEqual([]);
			});

			const { vocabularyTable } = rules;
			if (vocabularyTable !== undefined)
				it("names each concept by its term, apart from what vocabulary.baseline.json records", async () => {
					const found = vocabularyFindings(repository, proseRoots, vocabularyTable, rules.prose.exclude);
					const fix = `name the concept by the term the vocabulary table of ${vocabularyTable} states`;
					await expectWithinBaseline({ baselineFile: baseline("vocabulary"), found, testFile, fix, ...scopedOpt });
				});

			it("states each safety check over a class expression positively, apart from what positive-checks.baseline.json records", async () => {
				const found = absenceCheckFindings(repository, proseRoots, rules.prose.exclude);
				const fix = "prove containment, such as `every {class} is a {class}`, which fails closed with its witness; the open world doesn't prove an absence";
				await expectWithinBaseline({ baselineFile: baseline("positive-checks"), found, testFile, fix, ...scopedOpt });
			});

			const { downstreamNames } = rules;
			if (downstreamNames !== undefined)
				it("doesn't name an application built on it, apart from what downstream-names.baseline.json records", async () => {
					const found = downstreamNameFindings(repository, downstreamRoots, { names: downstreamNames, statedIn: testFile }, rules.prose.exclude);
					const fix = "state the general concept, and move the application's example into the application's own repository";
					await expectWithinBaseline({ baselineFile: baseline("downstream-names"), found, testFile, fix, ...scopedOpt });
				});
		},
		REPOSITORY_SCAN_MS,
	);

	describe(
		"the steps of this repository",
		() => {
			it("start what a feature needs through a parameter, have more than one call site, don't repeat a pattern with a word more or less, and are each exercised, apart from what steps.baseline.json records", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const steps = declaredSteps(steppers);
				const found = [
					...startsWithoutParameters(steps),
					...oneCallSite(repository, steps),
					...nearDuplicates(steps),
					...unexercised(repository, steps),
					...stepCount(steps),
					...listOperations(steps, rules.inputSelections),
					...undeclaredLists(steppers, steps),
					...fixedStatements(repository, steps),
					...unindexedFilters(repository, steppers),
				];
				const fix =
					"start it as a feature starts where an option states it, make it a waypoint of a module's library, give a primitive the difference as a parameter, or exercise it in a feature or a unit test";
				await expectWithinBaseline({ baselineFile: baseline("steps"), found, testFile, fix });
			});

			it("requires of each step the action required-actions.json records for it", async () => {
				if (!touchesStepSurface) return;
				const steps = (await steppersUnder(repository, rules.stepperRoots)).flatMap(({ stepper }) =>
					Object.entries(stepper.steps).map(([key, step]) => [`${constructorName(stepper)}.${key}`, requiredAction(constructorName(stepper), key, step)] as const),
				);
				const targetFile = join(rules.baselines, "required-actions.json");
				const schema = schemaHrefFor(targetFile, SCHEMA_PACKAGES.core, CORE_SCHEMAS.requiredActions);
				const sorted = Object.fromEntries(steps.sort(([a], [b]) => a.localeCompare(b)));
				const required = schema === undefined ? sorted : { [SCHEMA_KEY]: schema, ...sorted };
				await expect(`${JSON.stringify(required, null, "\t")}\n`).toMatchFileSnapshot(targetFile);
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
					declaredComponents(stepper).map(
						({ component, allows, because }) => [`${constructorName(stepper)}.${component}`, { component: { target: componentPath(component), allows, because } }] as const,
					),
				);
				const targetFile = join(rules.baselines, "grants.json");
				const schema = schemaHrefFor(targetFile, SCHEMA_PACKAGES.core, CORE_SCHEMAS.grants);
				const sorted = Object.fromEntries([...admitting, ...delegated].sort(([a], [b]) => a.localeCompare(b)));
				const grants = schema === undefined ? sorted : { [SCHEMA_KEY]: schema, ...sorted };
				await expect(`${JSON.stringify(grants, null, "\t")}\n`).toMatchFileSnapshot(targetFile);
			});

			it("links the source that declares each step its steppers declare (X1)", async () => {
				if (!touchesStepSurface) return;
				const steppers = (await steppersUnder(repository, rules.stepperRoots)).map(({ stepper }) => stepper);
				const sourceOf = declaredSources(steppers, {}).step;
				const unlinked = steppers.flatMap((stepper) =>
					Object.keys(stepper.steps).flatMap((stepName) => {
						const step = { stepperName: constructorName(stepper), stepName } as TStepDescriptor;
						try {
							return sourceOf(step) === undefined ? [`${step.stepperName}.${stepName}: its steps don't state the module that declared them`] : [];
						} catch (e) {
							return [`${step.stepperName}.${stepName}: ${errorDetail(e)}`];
						}
					}),
				);
				expect(unlinked, "declare each step by its key in its class's declareSteps").toEqual([]);
			});

			it("declares each domain its steppers declare through declareDomain, apart from what declared-domains.baseline.json records (X1)", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const found = steppers.flatMap(({ file, stepper }) =>
					declaredDomains(stepper)
						.filter((definition) => domainDeclaredAt(definition) === undefined)
						.map((definition) => ({ file, finding: `declares the domain ${definition.selectors.join(" | ")} without declareDomain` })),
				);
				await expectWithinBaseline({
					baselineFile: baseline("declared-domains"),
					found,
					testFile,
					fix: "write the domain's definition as declareDomain({ ... }), so its declaration links the source that declares it",
				});
			});

			it("names the persisted types each declared ticker works over", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const domains = mapDefinitionsToDomains(steppers.flatMap(({ stepper }) => declaredDomains(stepper)));
				const tickers = steppers.flatMap(({ stepper }) =>
					declaredTickers(stepper).map(({ id, targetCollection }) => ({ stepper: constructorName(stepper), id, targetCollection, starts: false })),
				);
				expect(tickerRefusals(tickers, true, domains)).toEqual([]);
			});

			it("list each write beyond a step's products in its contract's changes, and have dispatch write each step's stored products, apart from the steps contracts.baseline.json records", async () => {
				if (!touchesStepSurface) return;
				const steppers = await steppersUnder(repository, rules.stepperRoots);
				const steps = declaredSteps(steppers);
				const fix =
					"declare contract.changes on the step: the field of each record type it writes beyond its products, or an empty list where it writes only its products; and declare contract.written where the step returns its stored products for dispatch to write";
				await expectWithinBaseline({
					baselineFile: baseline("contracts"),
					found: [...unlistedChanges(steps), ...ownProducts(steppers, steps), ...actualityContracts(steppers, steps)],
					testFile,
					fix,
				});
			});
		},
		REPOSITORY_SCAN_MS,
	);

	describe(
		"the prose of this repository",
		() => {
			it("breaks each rule at most as often as its baseline records", async () => {
				const found = proseFindings(repository, { ...rules.prose, roots: proseRoots, allowedFile: join(rules.baselines, "prose.allowed.json") });
				const fix = "rewrite the prose, or allow its text in prose.allowed.json with the reason it doesn't break the rule";
				await expectWithinBaseline({ baselineFile: baseline("prose"), found, testFile, fix, ...scopedOpt });
			});

			it("links each relative path a document names to a file that holds it, apart from what links.baseline.json records (D4)", async () => {
				const found = unresolvedLinkFindings(repository, proseRoots, rules.prose.exclude);
				const fix = "correct the link's path, or remove the link where its file was removed";
				await expectWithinBaseline({ baselineFile: baseline("links"), found, testFile, fix, ...scopedOpt });
			});
		},
		REPOSITORY_SCAN_MS,
	);

	describe("the groups, scripts and first-read documents of this repository", () => {
		it("leaves every option of haibun out of a script, so the config the script's command reads holds it (TX9)", () => {
			expect(described(optionAssignments(repository)), "move each option to the options or moduleOptions of the config the script's command reads").toEqual([]);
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

		it("merges the actualities file of every config the suite lists by its entries", () => {
			const listed = [...new Set(rules.suite().map((config) => dirname(config)))];
			expect(described(recordsMergedByLine(repository, listed)), "name the merge driver in .gitattributes").toEqual([]);
		});

		it("names only paths that the repository holds (TX13)", () => {
			expect(described(brokenPaths(repository, rules.firstRead, rules.packages)), "correct each path or remove it").toEqual([]);
		});

		it("states a resolving $schema on every haibun JSON file", () => {
			expect(described(jsonSchemaFindings(repository)), "add the file's $schema pointing to its generated schema in node_modules/@haibun").toEqual([]);
		});
	});
}
