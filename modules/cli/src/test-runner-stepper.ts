/**
 * TestRunnerStepper implements the development-flow agent. It starts a named test run, follows it, examines its output,
 * and calls steps of a standing test run. The supervisor writes each test run's records: the SeqPath records of its
 * actuality, its features and its scenarios. The agent reports its findings in the discourse, where a person replies.
 *
 * The agent's tools are this stepper's steps. A feature line, an RPC request or another agent calls each tool the same way.
 * The same capabilities gate each call, and each call is recorded as the same individuals. This stepper doesn't add a
 * second way to call a tool, hold a session or record an act. The graph stores its records. The discourse stores its
 * transcript. The sequence view shows its steps in order.
 *
 * The code refuses these cases:
 *   - Two test runs at once. One test run is in flight per stepper. A start while one is in flight is refused with the
 *     id of the test run in flight, since two test runs of the same features wouldn't show which one failed.
 *   - A repeat test run of features whose dependencies haven't changed. The supervisor refuses it until a dependency
 *     changes or a caller notes a change with noteSourceChanged or noteEverythingChanged.
 *   - More test runs than MAX_RUNS. The step fails with a message that states the count.
 *   - More standing test runs than MAX_STANDING. A standing test run holds its port until it is stopped, so a start
 *     past the limit is refused with the ids of the test runs to stop.
 *
 * The environment sets the model, its endpoint and the steps it may call. Source doesn't set them. The endpoint can be a
 * self-hosted model router or a hosted API. The steps, features and defaults here don't name a model.
 */
import { forgetOutcomes } from "./pipelines/group-evidence.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { TInputSchema, TStepDescriptor } from "@haibun/core/lib/step-discovery.js";
import * as z from "zod";
import { fromJsonText, JsonObjectTextSchema } from "@haibun/core/lib/domains/json-text.js";
import { CountedFields } from "@haibun/core/lib/domains/hypermedia.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { AStepper, type IHasCycles, type IHasOptions, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { actionNotOK, actionOK, actionOKWithProducts, basesFrom, boolOrError, getStepperOption, intOrError } from "@haibun/core/lib/domains/util.js";
import { actionRefused, REMEDY, type TRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { callStepFrom } from "@haibun/core/lib/call-step.js";
import { inCall, runAttributedTo } from "@haibun/core/lib/domains/capability-context.js";
import { persistPrincipalIndividual } from "@haibun/core/lib/domains/principal-individual.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { RECORDED_STATUS, type TRecordedStatus } from "@haibun/core/lib/domains/protocol.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { PRINCIPAL_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { recordChange } from "@haibun/core/lib/steps/domains/contract.js";
import { RunFailureSchema, SUPERVISOR_CAPABILITIES, TEST_RUN, runDomainDefinitions, runReadSchema, runStartedSchema } from "./domains/run.js";
import { RUN_DOMAIN, featureOfTestId, runOfFeatures } from "@haibun/core/lib/records/domains/suite.js";
import { bareMethodName, hostOfMethodName, hostScopedMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { runRegistry } from "@haibun/core/lib/step-registry.js";
import { isLevelEnd } from "@haibun/core/lib/actuality/machines/actuality.js";
import { locatedConfig, ownEvidencePorts } from "./root.js";
import { DOMAIN_FILE_PATH, refDomainKey } from "@haibun/core/lib/domains/domains.js";
import { earlDomainDefinitions, TEST_CASE_DOMAIN } from "@haibun/core/lib/domains/earl.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { FORKS_HAIBUN } from "./domains/permission.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

/** A call of the supervisor that didn't return its products: why, and the refusal its step stated, where it stated one. */
type TNotCalled = { ok: false; why: string; refusal?: { refused: TRefusalCause; remedy: TRemedy } };
/** The step that reads a test run that didn't pass, which such a refusal names as its remedy. */
const EXAMINE_TEST_RUN = "TestRunnerStepper-examineTestRun";

/** The InstanceStepper steps this stepper's tools call. InstanceStepper starts, reads and stops each test run. This
 *  stepper determines which test runs may start and records their outcomes. It doesn't hold a process or a port.
 *
 *  Each tool declares the capability of the supervisor step it calls, so starting a test run through this stepper
 *  requires the same capability as starting one through InstanceStepper. Each action requires one capability through either stepper. */
const SUPERVISOR = { start: "InstanceStepper-startRun", read: "InstanceStepper-readRun", ended: "InstanceStepper-runEnded", stop: "InstanceStepper-stopRun" } as const;

/** Converts the products of a step called on a test run into a tool result. `text` holds a summary and `answer` holds
 *  every field. Each is truncated at ANSWER_LIMIT characters, since a busy test run's listing can exceed a model's
 *  context window. */
export function answerOfRun(products: Record<string, unknown>): { text: string; answer: string } {
	// Non-array fields come first. `text` replaces each array with its length where the products state a `total`, since a
	// reader of a count doesn't read the entries. A step listing doesn't state a `total`, so `text` keeps its arrays.
	// `answer` holds the arrays for a caller that requests them.
	const entries = Object.entries(products);
	const ordered = [...entries.filter(([, value]) => !Array.isArray(value)), ...entries.filter(([, value]) => Array.isArray(value))];
	const counts = "total" in products;
	const counted = ordered.map(([name, value]) => [name, counts && Array.isArray(value) ? `${value.length} entries; read one through TestRunnerStepper-askTestRun` : value]);
	return { text: bounded(JSON.stringify(Object.fromEntries(counted))), answer: bounded(JSON.stringify(Object.fromEntries(ordered))) };
}

/** Truncates text at ANSWER_LIMIT characters and appends its full length. */
function bounded(answer: string): string {
	return answer.length <= ANSWER_LIMIT ? answer : `${answer.slice(0, ANSWER_LIMIT)} ... (${answer.length} characters in all)`;
}

const ANSWER_LIMIT = 4000;

/** The domains of the step name and the parameters a caller passes to askTestRun. */
/** The statement that a test run is in flight under `filter`, which a refused start states before the run's id. */
export const testRunInFlightStatement = (filter: string): string => `a test run is already in flight: "${filter}"`;
/** The message for a start past the test runs an ask may start, which names the count and tells the agent to report. */
export const maxRunsRefusal = (runs: number): string => `the MAX_RUNS limit was reached after ${runs} test runs. Report the findings instead of starting another test run`;
/** The message for a step that finds no test run to `what`, which includes the failure of the last start where one failed. */
export const noTestRunRefusal = (what: string, notStarted: string | undefined): string =>
	notStarted
		? `there is no test run to ${what}, because the last one didn't start: ${notStarted}`
		: `there is no test run to ${what}. Start one with TestRunnerStepper-runTest or TestRunnerStepper-runAllTests`;
/** The advice that closes a refused wait for a test run that hasn't ended, which states what the agent does next. */
export const READ_AGAIN_ADVICE = "read the test run, wait again or stop it";
const DOMAIN_ASKED_STEP = "asked-step";
const DOMAIN_ASKED_PARAMS = "asked-params";
const AskedStepSchema = z.string().min(1, "doesn't name a step");
declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_ASKED_STEP]: z.output<typeof AskedStepSchema>;
		[DOMAIN_ASKED_PARAMS]: string;
	}
}
/** Removes the quotes a feature line puts around an argument that contains spaces. A model writes the argument without quotes. */
const unquote = (value: string): string => value.trim().replace(/^"(.*)"$/s, "$1");

/** Returns the step that a method name addresses on a host: the step with that host-scoped method name, or else the one
 *  step on that host whose step name matches. `listTyped` selects `Something-listTyped` where that host registers one
 *  `listTyped` step. */
export function stepAtRun(atRun: TStepDescriptor[], host: number, method: string): TStepDescriptor | undefined {
	const named = atRun.find((step) => step.method === hostScopedMethodName(host, method));
	if (named) return named;
	const byStep = atRun.filter((step) => step.stepName === method);
	return byStep.length === 1 ? byStep[0] : undefined;
}

/** Returns a hint that names up to three of the test run's listing steps, for a caller that named a step the test run
 *  doesn't register. A full list of the test run's steps doesn't show which step counts records, and a listing step
 *  does. LISTS_WHAT_IT_HOLDS selects those steps from the test run's own step declarations, so this process doesn't
 *  define what another process offers. */
function recipeAtRun(atRun: TStepDescriptor[]): string {
	const listing = atRun.filter((step) => LISTS_WHAT_IT_HOLDS.test(`${step.pattern} ${step.description}`)).map((step) => bareMethodName(step.method));
	return listing.length > 0 ? `To count or list the test run's records of a type, call ${listing.slice(0, 3).join(" or ")}. ` : "";
}

/** Matches a step whose pattern or description contains "list" or "lists": such a step lists records. */
const LISTS_WHAT_IT_HOLDS = /\blists?\b/i;

/**
 * Parses the parameters a feature line or a model passes to askTestRun: `name=value` pairs, or JSON. A quoted feature
 * line argument can't contain double quotes, so a feature line writes pairs. A step that takes one parameter also
 * accepts a bare value for it, and JSON that doesn't name that parameter is its value. A parameter whose schema type is
 * object or array accepts its JSON text, as a feature line writes it.
 */
export function askParams(params: string, takes: TInputSchema["properties"] = {}): Record<string, unknown> {
	const [first, ...others] = Object.keys(takes);
	const only = others.length === 0 ? first : undefined;
	const text = unquote(params);
	if (text === "" || text === "{}") return {};
	const written = (): Record<string, unknown> => {
		if (text.startsWith("{")) {
			const parsed = JsonObjectTextSchema.parse(text);
			return only !== undefined && !(only in parsed) ? { [only]: parsed } : parsed;
		}
		if (!text.includes("=") && only !== undefined) return { [only]: text };
		const asValue = (value: string): unknown => {
			if (value === "true" || value === "false") return value === "true";
			return value !== "" && !Number.isNaN(Number(value)) ? Number(value) : value;
		};
		return Object.fromEntries(
			text.split(",").flatMap((pair) => {
				const at = pair.indexOf("=");
				const name = pair.slice(0, at).trim();
				return at < 0 || !name ? [] : [[name, asValue(pair.slice(at + 1).trim())]];
			}),
		);
	};
	const structured = (name: string, value: unknown): boolean => typeof value === "string" && ["object", "array"].includes(String(takes[name]?.type));
	return Object.fromEntries(Object.entries(written()).map(([name, value]) => [name, structured(name, value) ? fromJsonText(z.json()).parse(value) : value]));
}

/** Describes the values a parameter's schema accepts: its enum values, else its type. A message that names only the
 *  missing parameter doesn't show the caller what value to send. */
function whatItTakes(schema: Record<string, unknown> | undefined): string {
	if (Array.isArray(schema?.enum)) return ` (one of ${schema.enum.join(", ")})`;
	return typeof schema?.type === "string" ? ` (${/^[aeiou]/.test(schema.type) ? "an" : "a"} ${schema.type})` : "";
}

/** The message for a step called without its required parameters: it names the parameters the step takes, the ones the call gave,
 *  and each missing parameter with the values it accepts. */
export const parameterMissingRefusal = (
	method: string,
	host: number,
	takes: string[],
	given: string[],
	missing: { name: string; schema: Record<string, unknown> | undefined }[],
): string =>
	`${method} at host ${host} takes ${takes.join(", ")}, and ${given.length > 0 ? `was given ${given.join(", ")}` : "wasn't given a parameter"}: ${missing.map(({ name, schema }) => `${name}${whatItTakes(schema)}`).join(", ")} missing`;

/** The number of trailing output characters testRunPassed returns. A suite's outcome is at the end of its output. The
 *  supervisor keeps a bounded tail of the output, and examineTestRun reads that tail from cursor 0. */
const RUN_ANSWER_CHARS = 8_000;
const lastOf = (output: string): string => (output.length <= RUN_ANSWER_CHARS ? output : output.slice(-RUN_ANSWER_CHARS));

/** The id of the agent's Principal. Each instance has one such author, so a session's findings share one author, and an
 *  attribution references a Principal record instead of a string. The id names the agent, since a graph may hold several. */
export const TEST_RUNNER_AUTHOR = "agent:test-runner";

/** Defaults for the options the environment sets. maxRuns and maxStanding bound an agent without configuration. */
export const RUNNER_DEFAULTS = { maxRuns: 3, port: 0, maxStanding: 2, hostId: 9 } as const;

/** A test run this stepper started, as it is tracked between tool calls. The supervisor holds the process. This holds
 *  the filter, the id of its actuality's record, and how far its output has been read. */
type TTrackedRun = {
	id: string;
	filter: string;
	where: string;
	record: string;
	cursor: number;
	/** The host id under which a standing test run's steps register; zero for a test run that ends with its features. */
	host: number;
};

/** How a test run ended, as its record states it: from its exit code where it exited, else from its actuality's end. */
const outcomeOf = (read: z.infer<typeof runReadSchema>): TRecordedStatus =>
	read.status === "ended" || !isLevelEnd(read.actuality) ? (read.exitCode === 0 ? RECORDED_STATUS.completed : RECORDED_STATUS.failed) : RECORDED_STATUS[read.actuality];

/** The products of readTestRun and testRunPassed: the test run's output since the last read, and its status. */
const TestRunReadSchema = z.object({ run: z.string(), status: z.string(), exitCode: z.number().nullable(), output: z.string() });
/** The products of examineTestRun: how the test run ended, each failed step, the images it captured, its report path, and its feature and step
 *  counts. */
const TestRunExaminedSchema = z.object({
	run: z.string(),
	status: z.string(),
	failures: z.array(RunFailureSchema),
	images: z.array(z.string()),
	report: z.string().optional(),
	steps: z.number().optional(),
	features: z.number().optional(),
	...CountedFields,
});
/** The products of askTestRun: `text` holds the summary a model receives, and `answer` holds the full response. */
const TestRunAnswerSchema = z.object({ run: z.string(), host: z.string(), method: z.string(), text: z.string(), answer: z.string() });
const DOMAIN_TEST_RUN_READ = "test-run-read";
const DOMAIN_TEST_RUN_EXAMINED = "test-run-examined";
const DOMAIN_TEST_RUN_ANSWER = "test-run-answer";

/** A test run's name at the supervisor, from its filter and the time it started. */
const runId = (filter: string, startedAt: string): string => `run:${filter}:${startedAt}`;

export default class TestRunnerStepper extends AStepper implements IHasOptions, IHasCycles {
	description = "An agent that starts named test runs, follows them, calls steps of the test runs left standing, and reports its findings in the discourse";

	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: {
				runTest: "run the tests",
				runTestCase: "run the test",
				runAllTests: "run all the tests",
				readTestRun: "read the test run",
				testRunPassed: "the test run has passed",
				examineTestRun: "examine the test run",
				askTestRun: "ask the test run",
				noteSourceChanged: "note the changed files",
				noteEverythingChanged: "note every test changed",
				stopTestRun: "stop the test run",
			},
			domains: [
				...runDomainDefinitions,
				...earlDomainDefinitions,
				declareDomain({ selectors: [DOMAIN_TEST_RUN_READ], schema: TestRunReadSchema, description: "A test run's output since the last read, and its status" }),
				declareDomain({
					selectors: [DOMAIN_TEST_RUN_EXAMINED],
					schema: TestRunExaminedSchema,
					list: listOf(TestRunExaminedSchema, "failures"),
					description: "A test run's outcome: its summary, its failed steps and its report path",
				}),
				declareDomain({ selectors: [DOMAIN_TEST_RUN_ANSWER], schema: TestRunAnswerSchema, description: "A standing test run's response to a call of one of its own steps" }),
				declareDomain({
					selectors: [DOMAIN_ASKED_STEP],
					schema: AskedStepSchema,
					description: "A step to call on a test run, by its host-scoped method name or the step part of that name",
				}),
				declareDomain({
					selectors: [DOMAIN_ASKED_PARAMS],
					schema: z.string(),
					description:
						"The parameters of a step called on a test run: name=value pairs, JSON, or the bare value of a step that takes one parameter; empty for a step that doesn't take a parameter",
				}),
			],
		}),
	};

	options = {
		MAX_RUNS: { desc: "maximum test runs started until beginAsk resets the count", default: String(RUNNER_DEFAULTS.maxRuns), parse: (input: string) => intOrError(input) },
		RUN_FROM: {
			desc: "working directory of a test run, where it differs from the base. Set it to the parent of a base whose config names steppers by paths relative to that parent. The base's own command line starts in that parent too",
			parse: (input: string) => ({ result: input }),
		},
		RUN_STANDS: {
			desc: "keep a test run up after its features finish, with its port still open for askTestRun. RUN_PORT sets a test run's port whether or not it stays up, so RUN_PORT alone moves a test run off a busy port",
			default: "false",
			parse: (input: string) => boolOrError(input),
		},
		MAX_STANDING: {
			default: String(RUNNER_DEFAULTS.maxStanding),
			desc: `maximum number of test runs standing at once for askTestRun. A standing test run keeps its port until it is stopped, so a session that starts test runs without stopping them is refused at this limit instead of taking more ports`,
			parse: (input: string) => intOrError(input),
		},
		RUN_HOST_ID: {
			desc: "host id a standing test run takes. Its steps register here under that host and are called with `on host {id}, <step>`",
			default: String(RUNNER_DEFAULTS.hostId),
			parse: (input: string) => intOrError(input),
		},
		RUN_PORT: {
			port: {},
			desc: "port a test run's own web server binds, so the test run doesn't bind the same default port as another process. Zero binds the ports the test run's features declare. A suite that asserts a default port requires zero",
			default: String(RUNNER_DEFAULTS.port),
			parse: (input: string) => intOrError(input),
		},
	};

	/** The test run in flight, if any. One test run is in flight at a time, since a finding about two concurrent test
	 *  runs wouldn't show which one it describes. */
	private inFlight: TTrackedRun | undefined;
	/** Every test run started since beginAsk last reset this list. MAX_RUNS caps its length. */
	private runsThisAsk: TTrackedRun[] = [];
	/** The last test run this stepper started, kept across beginAsk resets. An operator's question about a test often
	 *  follows the exchange that started it, so askTestRun selects this test run where it doesn't track a newer one,
	 *  instead of stating that a test run wasn't started. */
	private lastRun: TTrackedRun | undefined;
	/** Why the last start attempt failed, cleared by a start that succeeds. A step that doesn't find a test run reports it. */
	private notStarted: string | undefined;
	/** Standing test runs by id. Each holds its port after its features finish, until it is stopped. */
	private standing = new Map<string, TTrackedRun>();
	private principalWritten = new WeakSet<object>();
	/** Actuality's steppers. The agent's tools are their steps, called by name. */
	steppers: AStepper[] = [];

	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	steps = declareSteps(
		{
			runTest: {
				processGrants: FORKS_HAIBUN,
				gwta: `run the tests in {where: ${DOMAIN_FILE_PATH}} matching {filter: ${RUN_DOMAIN.featureFilter}}`,
				capability: SUPERVISOR_CAPABILITIES.run,
				description:
					"Start a test run of the named features. The products give its name and the id of its actuality's record, which the supervisor writes from the test run's events, so later findings can reference it. Only one test run is in flight at a time: starting another while one is in flight is refused with the id of that test run. Features that already ran with their dependencies as they are now don't run again until a dependency changes or a caller notes a change.",
				// The products are the started test run, so `run-started` is a goal. Resolving it selects this step as a plan,
				// so the resolver offers starting a test run as a step.
				contract: { products: RUN_DOMAIN.started, changes: [recordChange(PRINCIPAL_LABEL)] },
				action: async ({ where, filter }) => await this.askedToRun(where, filter),
			},
			runTestCase: {
				processGrants: FORKS_HAIBUN,
				gwta: `run the test {test: ${refDomainKey(TEST_CASE_DOMAIN)}}`,
				capability: SUPERVISOR_CAPABILITIES.run,
				description:
					"Start a test run of the feature a test case names, in the config that declares it, so a view that shows the test case runs it again from there. The limits of a test run of named features apply. A test case that isn't a feature's, such as a waypoint's, is refused.",
				contract: { products: RUN_DOMAIN.started, changes: [recordChange(PRINCIPAL_LABEL)] },
				action: async ({ test }) => {
					const { config, path } = featureOfTestId(test.id);
					const { where, filter } = runOfFeatures(config, [path]);
					return await this.askedToRun(where, filter);
				},
			},
			runAllTests: {
				processGrants: FORKS_HAIBUN,
				gwta: `run all the tests in {where: ${DOMAIN_FILE_PATH}}`,
				capability: SUPERVISOR_CAPABILITIES.run,
				description:
					"Start a test run of every feature in a directory. The products give its name and the id of its actuality's record. The limits of a filtered test run apply: one at a time, and not again until a dependency of the features changes.",
				contract: { products: RUN_DOMAIN.started, changes: [recordChange(PRINCIPAL_LABEL)] },
				action: async ({ where }) => await this.askedToRun(where, ""),
			},
			readTestRun: {
				gwta: `read the test run`,
				capability: SUPERVISOR_CAPABILITIES.read,
				description:
					"Read the output of the test run in flight since the last read, and its status. This step clears the test run in flight when the test run has exited or its actuality has ended, so the next test run can start. The status comes from the exit code, or from the actuality's status of a standing test run.",
				contract: { actionType: OUTSIDE_ACTION.check, products: DOMAIN_TEST_RUN_READ, changes: [] },
				action: async () => {
					const tracked = this.inFlight;
					if (!tracked) return actionNotOK(this.nothingToRead("read"));
					const read = await this.callSupervisor(runReadSchema, SUPERVISOR.read, { run: tracked.id, cursor: tracked.cursor });
					if (read.ok === false) return actionNotOK(read.why);
					const { status, exitCode, cursor, output, actuality } = read.products;
					tracked.cursor = cursor;
					if (status === "ended" || isLevelEnd(actuality)) this.finishRun();
					return actionOKWithProducts({ run: tracked.id, status, exitCode: exitCode ?? null, output });
				},
			},
			testRunPassed: {
				exact: "the test run has passed",
				descriptionMedia: MEDIA_TYPE.markdown,
				waitsForEvent: true,
				capability: SUPERVISOR_CAPABILITIES.read,
				description:
					"Passes once the test run in flight has ended and passed, and returns its status and the end of its output. It waits for the test run to end, up to the time limit of the `until` around it, as in `until the test run has passed within 300s`. The supervisor responds when the test run exits or its features finish, so `until` calls this step once whatever the limit. When a test run ends without passing, this step fails with its last output and `until` ends at once. When the limit passes first, the step fails, so a test run that hangs doesn't block the process.",
				contract: { actionType: OUTSIDE_ACTION.check, products: DOMAIN_TEST_RUN_READ, changes: [] },
				action: async () => {
					const tracked = this.inFlight;
					if (!tracked) return actionNotOK(this.nothingToRead("await"));
					// The supervisor holds the child process and responds when the test run ends, so this step doesn't poll.
					const waited = await this.callSupervisor(runReadSchema, SUPERVISOR.ended, { run: tracked.id, cursor: tracked.cursor });
					if (waited.ok === false) return actionNotOK(`${waited.why}; ${READ_AGAIN_ADVICE}`);
					const seen = waited.products;
					tracked.cursor = seen.cursor;
					const said = lastOf(seen.output);
					const status = outcomeOf(seen);
					this.finishRun();
					// A test run that doesn't pass fails this step. An OK result would report a passing suite for a test run
					// that didn't collect a feature.
					if (status !== RECORDED_STATUS.completed) {
						this.getWorld().eventLogger.info(`the test run "${tracked.filter}" ${status} (exit ${seen.exitCode}). Its last output:\n${said}`);
						const record = { persistedAs: TEST_RUN, id: tracked.id };
						return actionRefused({ cause: REFUSAL_CAUSE.lifecycle, record, state: status, requires: [RECORDED_STATUS.completed] }, { do: REMEDY.call, step: EXAMINE_TEST_RUN });
					}
					return actionOKWithProducts({ run: tracked.id, status, exitCode: seen.exitCode ?? null, output: said });
				},
			},
			examineTestRun: {
				gwta: `examine the test run`,
				capability: SUPERVISOR_CAPABILITIES.read,
				description:
					"Examine the test run in flight or else the last test run started since beginAsk: how it ended, each step that failed with its seqPath and the id of its SeqPath record, which a note on the finding names, the paths of the latest images it captured, and the path of its report. Each field comes from the test run's own events, as the supervisor read them. Output formatted for a person doesn't carry step events, so its feature and step counts are zero, and the report shows the outcome.",
				contract: { actionType: OUTSIDE_ACTION.check, products: DOMAIN_TEST_RUN_EXAMINED, changes: [] },
				action: async () => {
					const tracked = this.inFlight ?? this.runsThisAsk.at(-1);
					if (!tracked) return actionNotOK(this.nothingToRead("examine"));
					const read = await this.callSupervisor(runReadSchema, SUPERVISOR.read, { run: tracked.id, cursor: tracked.cursor });
					if (read.ok === false) return actionNotOK(read.why);
					const { failures, images, report, steps, features, total, saturated } = read.products;
					return actionOKWithProducts({ run: tracked.id, status: outcomeOf(read.products), failures, images, report, steps, features, total, saturated });
				},
			},
			askTestRun: {
				gwta: `ask the test run to {method: ${DOMAIN_ASKED_STEP}} with {params: ${DOMAIN_ASKED_PARAMS}}`,
				capability: SUPERVISOR_CAPABILITIES.read,
				// Offered to a model only after a test run has started. A model offered it earlier calls it on a test run that
				// doesn't exist instead of starting one.
				offeredBeforeDiscovery: () => this.startedARun(),
				description:
					"Call one of the standing test run's own steps by its method name on the test run's host. Calling showSteps on that host returns those names, and a wrong name fails with names that host registers. The step runs on the test run under the same capability check as any step, and returns results from the test run's own records, not from actuality's. Parameters are name=value pairs or JSON. A step that takes one parameter also accepts a bare value or a bare object, and an object parameter accepts its JSON text. Use this for each question about the test and not about actuality. Every other step reads from actuality.",
				// A model receives the `text` product of a tool call, so `text` holds the summary. `answer` holds the full
				// response and a listing's entries for a caller that requests them.
				contract: { actionType: OUTSIDE_ACTION.send, products: DOMAIN_TEST_RUN_ANSWER, changes: [] },
				action: async ({ method, params }) => {
					const tracked = this.inFlight ?? [...this.standing.values()].at(-1) ?? this.runsThisAsk.at(-1) ?? this.lastRun;
					if (!tracked)
						return actionNotOK(
							"no test run has been started here, so askTestRun can't call a step. Start one first with TestRunnerStepper-runTest or TestRunnerStepper-runAllTests",
						);
					// A test run that doesn't stand or has ended doesn't register steps here, and the store holds its record. A
					// message that states a test run wasn't started would be false, so this message names the steps that read it.
					if (!tracked.host || (!this.inFlight && !this.standing.has(tracked.id)))
						return actionNotOK(
							`the test run "${tracked.filter}" in "${tracked.where}" wasn't kept up after its features finished, or has since stopped, so askTestRun can't call its steps. Examine it with TestRunnerStepper-examineTestRun, or read its ${SEQ_PATH_LABEL} record ${tracked.record}`,
						);
					const atRun = this.stepsAtRun(tracked.host);
					const target = stepAtRun(atRun, tracked.host, unquote(method));
					const scoped = target?.method ?? hostScopedMethodName(tracked.host, unquote(method));
					if (atRun.length && !target)
						return actionNotOK(
							`the test run at host ${tracked.host} doesn't register a step named ${method}. ${recipeAtRun(atRun)}Its steps include ${atRun
								.map((step) => bareMethodName(step.method))
								.slice(0, 12)
								.join(", ")}`,
						);
					const takes = target?.inputSchema.properties === undefined ? [] : Object.keys(target.inputSchema.properties);
					const given = askParams(params, target?.inputSchema.properties);
					// A step called without a required parameter fails inside the test run with a message that appears to describe
					// a fault of the test run. This message names the step's own parameters so the caller can correct the call.
					const missing = (target?.inputSchema.required ?? takes).filter((name) => given[name] === undefined);
					if (missing.length)
						return actionNotOK(
							parameterMissingRefusal(
								method,
								tracked.host,
								takes,
								Object.keys(given),
								missing.map((name) => ({ name, schema: target?.inputSchema.properties[name] })),
							),
						);
					const asked = await this.callSupervisor(z.object({}).passthrough(), scoped, given);
					// This message states that the test run is up and includes the reason for the refusal. A model treats a bare
					// refusal as an unreachable test run and calls steps on the wrong instance. `list: "Step" is not a declared type`
					// is one such refusal.
					if (asked.ok === false) return actionNotOK(`the test run at host ${tracked.host} is up, and it refused ${method}: ${asked.why}`);
					return actionOKWithProducts({ run: tracked.id, host: String(tracked.host), method, ...answerOfRun(asked.products) });
				},
			},
			noteSourceChanged: {
				gwta: `note that {filter: ${RUN_DOMAIN.featureFilter}} in {where: ${DOMAIN_FILE_PATH}} has changed`,
				description:
					"Note that a change was applied to the named features, so they run again even when their dependencies look unchanged, together with each feature that depends on what they write. Without this note, the supervisor refuses to run features again while their dependencies are unchanged, because that test run would repeat the last outcome whether it passed or failed.",
				// The note clears the group's evidence in its repository's store of records, a file the feature's own store doesn't hold.
				contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
				action: async ({ filter, where }) => {
					await this.noteApplied(filter, where);
					return actionOK();
				},
			},
			noteEverythingChanged: {
				gwta: `note that the tests in {where: ${DOMAIN_FILE_PATH}} have changed`,
				description: "Notes the same change for every feature in a base. It is a separate step because an empty filter argument can't stand for every feature.",
				contract: { actionType: OUTSIDE_ACTION.control, changes: [] },
				action: async ({ where }) => {
					await this.noteApplied("", where);
					return actionOK();
				},
			},
			stopTestRun: {
				gwta: `stop the test run`,
				capability: SUPERVISOR_CAPABILITIES.stop,
				description:
					"End the test run in flight or else the last standing test run, and release its port. A standing test run keeps its port after its features finish, so stop it once there are no more steps to call on it.",
				contract: { actionType: OUTSIDE_ACTION.update, changes: [] },
				action: async () => {
					// A test run whose features have finished can still stand and hold its port for askTestRun. Stopping ends it,
					// so this step also stops a standing test run that isn't in flight.
					const tracked = this.inFlight ?? [...this.standing.values()].at(-1);
					if (!tracked) return actionNotOK("there is no test run to stop: none is in flight and none is standing");
					const stopped = await this.callSupervisor(z.object({ run: z.string() }), SUPERVISOR.stop, { run: tracked.id });
					if (stopped.ok === false) return actionNotOK(stopped.why);
					this.standing.delete(tracked.id);
					this.inFlight = this.inFlight === tracked ? undefined : this.inFlight;
					return actionOK();
				},
			},
		},
		OUTSIDE_ACTION.create,
	);

	/** Starts a test run for runTest and runAllTests, and checks the limits for both. An empty filter runs every feature
	 *  of the base. */
	private async askedToRun(where: string, filter: string) {
		if (this.inFlight) return actionNotOK(`${testRunInFlightStatement(this.inFlight.filter)} (${this.inFlight.id}). Read it or wait for it to end before starting another`);
		const standingCap = this.cap("MAX_STANDING");
		if (this.runStands() && this.standing.size >= standingCap)
			return actionNotOK(
				`${this.standing.size} test runs are standing, which is the MAX_STANDING limit. Stop one of ${[...this.standing.keys()].join(", ")} before starting another`,
			);
		if (this.runsThisAsk.length >= this.cap("MAX_RUNS")) return actionNotOK(maxRunsRefusal(this.runsThisAsk.length));
		// The supervisor refuses a test run of features that already ran against their present state. The supervisor
		// holds the outcome record, so a change since that test run is read from the features' dependencies, not held here.
		const run = await this.startRun(where, filter);
		// Records step failure details directly so subsequent steps return this cached failure rather than re-querying.
		if (run.ok === false) {
			this.notStarted = run.why;
			return run.refusal === undefined ? actionNotOK(run.why) : actionRefused(run.refusal.refused, run.refusal.remedy);
		}
		this.notStarted = undefined;
		return actionOKWithProducts(run.started);
	}

	/** Returns the message for a step that doesn't find a test run. The message includes the failure of the last start
	 *  attempt where one failed, so the caller receives the cause and not only its effect. */
	private nothingToRead(what: string): string {
		return noTestRunRefusal(what, this.notStarted);
	}

	/** Whether this stepper has a test run for askTestRun: one in flight, one standing, or an earlier one whose record
	 *  remains. */
	private startedARun(): boolean {
		return !!(this.inFlight ?? [...this.standing.values()].at(-1) ?? this.runsThisAsk.at(-1) ?? this.lastRun);
	}

	/** Returns the steps this process's registry holds under a standing test run's host: the steps its transport injected,
	 *  with their input schemas. An empty list means the transport didn't inject steps, so askTestRun sends the call as
	 *  written. */
	private stepsAtRun(host: number): TStepDescriptor[] {
		return runRegistry(this.getWorld())
			.descriptors()
			.filter((step) => hostOfMethodName(step.method) === host);
	}

	/** Calls a supervisor step or a standing test run's step, and parses its products with the given schema, so a wrong
	 *  shape fails here. callStepFrom throws with the name of the missing step in a process that doesn't load InstanceStepper. */
	private async callSupervisor<S extends z.ZodTypeAny>(schema: S, method: string, input: Record<string, unknown>): Promise<{ ok: true; products: z.infer<S> } | TNotCalled> {
		const called = await callStepFrom(this, method, input);
		if (!called.result.ok) {
			const { errorMessage, refused, remedy } = called.result;
			return { ok: false, why: `${method}: ${errorMessage}`, ...(refused === undefined || remedy === undefined ? {} : { refusal: { refused, remedy } }) };
		}
		const parsed = schema.safeParse(called.result.products);
		if (!parsed.success) return { ok: false, why: `${method} returned products that don't match its declared schema: ${parsed.error.message}` };
		return { ok: true, products: parsed.data as z.infer<S> };
	}

	/** Returns the option's value, which its declaration's `default` states where the environment doesn't. This function throws on an
	 *  invalid value, so a misconfigured limit doesn't leave the agent unbounded. `zeroMeans` states what zero means where the option takes it. */
	private cap(option: "MAX_RUNS" | "MAX_STANDING" | "RUN_PORT" | "RUN_HOST_ID", zeroMeans?: string): number {
		const configured = getStepperOption(this, option, this.getWorld().moduleOptions);
		const parsed = Number(configured);
		const floor = zeroMeans ? 0 : 1;
		if (!Number.isInteger(parsed) || parsed < floor)
			throw new Error(`${option} must be a whole number ${zeroMeans ? `of at least zero, where zero means ${zeroMeans}` : "of at least one"}, not "${configured}"`);
		return parsed;
	}

	/** Whether a test run started now stands after its features finish. */
	private runStands(): boolean {
		return boolOrError(getStepperOption(this, "RUN_STANDS", this.getWorld().moduleOptions)).result === true;
	}

	/** Writes the agent's Principal once per store, so each finding it writes is attributed to a record. */
	private async ensureAgentPrincipal(): Promise<void> {
		const store = this.getWorld().shared.getStore() as object;
		if (this.principalWritten.has(store)) return;
		this.principalWritten.add(store);
		await persistPrincipalIndividual(this.getWorld(), {
			id: TEST_RUNNER_AUTHOR,
			name: "test runner agent",
			controller: TEST_RUNNER_AUTHOR,
			generatedAtTime: recordTime(this.getWorld()),
		});
	}

	/** Starts a test run through the supervisor, as the principal that the call's boundary verified or else attributed to this agent,
	 *  so the record of the test run's actuality names who started it. */
	private async startRun(where: string, filter: string): Promise<{ ok: true; started: z.infer<typeof runStartedSchema> } | TNotCalled> {
		await this.ensureAgentPrincipal();
		const port = this.cap("RUN_PORT", "the ports the test run's features declare");
		const stands = this.runStands();
		if (stands && port === 0) return { ok: false, why: "a standing test run needs a port. Set RUN_PORT, or turn RUN_STANDS off" };
		const id = runId(filter, new Date().toISOString());
		const from = getStepperOption(this, "RUN_FROM", this.getWorld().moduleOptions) ?? where;
		// A standing test run takes a host id, and later calls address it by that id. A test run that ends with its features
		// doesn't take one.
		const hostId = stands ? this.cap("RUN_HOST_ID") : 0;
		const start = () => this.callSupervisor(runStartedSchema, SUPERVISOR.start, { where, filter, from, port, run: id, hostId });
		const started = inCall()?.principal === undefined ? await runAttributedTo(TEST_RUNNER_AUTHOR, start) : await start();
		if (started.ok === false) return started;
		const tracked: TTrackedRun = { id, filter, where, record: started.products.record, cursor: 0, host: hostId };
		this.inFlight = tracked;
		this.lastRun = tracked;
		this.runsThisAsk.push(tracked);
		if (stands) this.standing.set(id, tracked);
		return { ok: true, started: started.products };
	}

	/** Clears the recorded source of the named features, so they run again whatever their state, or every recorded outcome of the base where
	 *  the filter is empty, in this process's store, which holds the outcomes of the runs it starts. A caller notes a change that doesn't show
	 *  in the features' dependencies, or notes one to require another test run regardless. */
	async noteApplied(filter: string, where: string): Promise<void> {
		await forgetOutcomes(ownEvidencePorts(this.getWorld().shared.getStore()), locatedConfig(String(basesFrom(where)[0]), process.cwd()), filter || undefined);
	}

	/** Clears the test run in flight, so the next one can start. */
	finishRun(): void {
		this.inFlight = undefined;
	}

	/** Resets the count MAX_RUNS caps. The cap then bounds the test runs started since this call, not those of the whole
	 *  process. */
	beginAsk(): void {
		this.runsThisAsk = [];
	}

	/** The number of test runs counted against MAX_RUNS, and the id of the test run in flight. Tests read it. */
	usage(): { runs: number; inFlight: string | undefined } {
		return { runs: this.runsThisAsk.length, inFlight: this.inFlight?.id };
	}
}
