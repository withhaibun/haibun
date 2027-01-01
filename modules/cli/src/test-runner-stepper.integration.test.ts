/**
 * Tests the test-runner agent's limits, the principal it starts each test run as, and the functions that read a test run's output.
 * The code enforces the limits, so they don't depend on the model's response. The agent allows one test run in flight
 * at a time. MAX_RUNS caps the test runs one question to a model starts. A start past that cap is refused with a message
 * that states the limit is reached. The supervisor refuses a test run of features that already ran against their present
 * state. noteApplied deletes the record of those test runs, so the features run again.
 *
 * The store is an in-memory QuadStore. The tests assert the agent's own bookkeeping and the Principal it writes. The
 * supervisor's tests assert the records of a test run's levels. They don't test a graph engine. A consumer's agent feature tests the agent loop against a live model.
 */
import { lineRecordId, type TLevelNaming } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { ENTRY_KIND } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { describe, expect, it, beforeEach } from "vitest";
import TestRunnerStepper, {
	RUNNER_DEFAULTS,
	TEST_RUNNER_AUTHOR,
	EXAMINE_TEST_RUN,
	STOP_TEST_RUN,
	askedRunRefusal,
	noTestRunRefusal,
	parameterMissingRefusal,
} from "./test-runner-stepper.js";
import { notRegisteredStepRefusal } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { answerOfRun, askParams, stepAtRun } from "./test-runner-stepper.js";
import type { TStepDescriptor } from "@haibun/core/lib/step-discovery.js";
import { recordedFailures } from "./pipelines/run-records.js";
import { artifactOutsideRunRefusal, emptyOutcome, IMAGES_KEPT, readRunEvents } from "./pipelines/run-outcome.js";
import { EVENT_KIND, RECORDED_STATUS, STATUS, type TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { CAUSE } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { evidenceAgainst } from "./adapters/actualities.js";
import { planOf } from "./pipelines/plan-features.js";
import { aCheckout, recordRunIn, verifiedIn } from "./test/recorded-runs.js";
import { existsSync } from "node:fs";
import { EARL_LABEL, earlDomainDefinitions, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { principalDomainDefinition } from "@haibun/core/lib/domains/resource-domains.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { AStepper, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { getDefaultWorld, TURN_MODEL } from "@haibun/core/lib/test/lib.js";
import { addStepperConcerns } from "@haibun/core/phases/Executor.js";
import { hostScopedMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { openRunRegistry, runRegistry } from "@haibun/core/lib/step-registry.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { QuadStore, newStoreChain } from "@haibun/core/lib/quad-store.js";
import { inCall, RUN_AUTHORITY, runAuthorizedWith, runBefore, runInTurn, stepAttributedTo } from "@haibun/core/lib/domains/capability-context.js";
import { RUN_STATE, SUPERVISOR_CAPABILITIES, runDomainDefinitions, runStateRefusal } from "./domains/run.js";
import { RUN_DOMAIN, featureTestId, runOfFeatures } from "@haibun/core/lib/records/domains/suite.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { WRITE_VERB, type TNode } from "@haibun/core/lib/records/domains/unit.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { actionRefused, callRefused, REMEDY, refusedResult, requestRemedy, type TRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { boundRefusal, fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { pageBound } from "@haibun/core/lib/quad-types.js";

type TResult = { ok: boolean; errorMessage?: string; refused?: TRefusalCause; remedy?: TRemedy; products?: { run: string; status: string; record: string } };

/** The names of the test run's records, whose child leads its step paths with the host 0. */
const CHILD: TLevelNaming = { key: "1", hostId: 0 };

/** A run's outcome from all of its events, as the supervisor accrues it chunk by chunk. */
const outcomeOf = (events: readonly string[]) => {
	const outcome = emptyOutcome(CHILD.key);
	readRunEvents(outcome, events.map((event) => `${event}\n`).join(""));
	return outcome;
};

/** Test double for the CLI's run supervisor. Its class name matches the stepper name the agent calls. It declares the run domains and
 *  EARL's, as the supervisor does, so the store holds the records of the runs it starts. Its steps require
 *  the same capabilities as the real supervisor's steps. The agent calls it by dispatching a step, so the tests exercise
 *  the call the real supervisor handles, not an entry point added for the test. It returns fixed output and a fixed
 *  cursor, so each read is deterministic. */
class InstanceStepper extends AStepper implements IHasCycles {
	description = "A test double for the run supervisor. Its steps return fixed output.";
	cycles: IStepperCycles = { getConcerns: () => ({ domains: [...runDomainDefinitions, ...earlDomainDefinitions] }) };
	calls: Array<{ step: string; input: Record<string, unknown>; actingAs?: string }> = [];
	ended: number | null = null;
	/** The output the test run has logged, and the events it has written to its supervisor. */
	output = "a line of output";
	events: readonly string[] = [];
	/** The reason the supervisor refuses the next start, as it refuses features that ran against their present dependencies. */
	refusal: string | undefined;
	/** The reason the next stop fails, as a store that refuses the records of the stopped levels fails it. */
	stopFailure: string | undefined;
	steps = declareSteps({
		startRun: {
			description: TEST_STEP,
			gwta: `start a haibun run of {where} matching {filter} from {from} on port {port: number} as run {run} host {hostId: number}`,
			capability: SUPERVISOR_CAPABILITIES.run,
			contract: { products: RUN_DOMAIN.started },
			action: (input) => {
				this.calls.push({ step: "startRun", input, actingAs: inCall()?.principal ?? stepAttributedTo() });
				if (this.refusal !== undefined) return Promise.resolve(actionNotOK(this.refusal));
				return Promise.resolve(actionOKWithProducts({ run: input.run, where: input.where, filter: input.filter, record: "1700000000000-0" }));
			},
		},
		readRun: {
			description: TEST_STEP,
			gwta: `read the haibun run {run} since {cursor: number}`,
			capability: SUPERVISOR_CAPABILITIES.read,
			contract: { products: RUN_DOMAIN.read },
			action: (input) => {
				this.calls.push({ step: "readRun", input });
				return this.readOutcome(input.run);
			},
		},
		runEnded: {
			description: TEST_STEP,
			gwta: `the haibun run {run} has ended since {cursor: number}`,
			waitsForEvent: true,
			capability: SUPERVISOR_CAPABILITIES.read,
			contract: { products: RUN_DOMAIN.read },
			action: (input) => {
				this.calls.push({ step: "runEnded", input });
				// As the supervisor's step does, the double fails at the limit where the run it holds hasn't ended.
				return this.ended === null
					? Promise.resolve(refusedResult(runStateRefusal(String(input.run), RUN_STATE.running, RUN_STATE.ended, "InstanceStepper-readRun")))
					: this.readOutcome(input.run);
			},
		},
		stopRun: {
			description: TEST_STEP,
			gwta: `stop the haibun run {run}`,
			capability: SUPERVISOR_CAPABILITIES.stop,
			contract: { products: RUN_DOMAIN.stopped },
			action: (input) => {
				this.calls.push({ step: "stopRun", input });
				return Promise.resolve(this.stopFailure === undefined ? actionOKWithProducts({ run: input.run }) : actionNotOK(this.stopFailure));
			},
		},
	});

	/** The test run's status and the outcome of its fixed output, as the supervisor's read and wait return them. */
	private readOutcome(run: string) {
		const status = this.ended === null ? "running" : "ended";
		// The real supervisor moves the actuality machine with a test run's events as they arrive. This double reads fixed events.
		const { actuality, images, report } = outcomeOf(this.events);
		return Promise.resolve(
			actionOKWithProducts({
				run,
				images,
				status,
				exitCode: this.ended,
				cursor: 12,
				output: this.output,
				dropped: 0,
				features: actuality.features.length,
				actuality: actuality.status,
				steps: actuality.steps,
				failures: recordedFailures(CHILD, actuality),
				...counted(actuality.failures.length),
				...(report === undefined ? {} : { report }),
			}),
		);
	}
}

/** Builds the agent, the supervisor double and an in-memory store. The harness lists each individual the store writes,
 *  in order. The list lets the tests check the record that the agent writes for each test run. */
function harness({ supervised = true, standing = false }: { supervised?: boolean; standing?: boolean } = {}) {
	const written: Array<{ label: string; data: Record<string, unknown> }> = [];
	const stepper = new TestRunnerStepper();
	const supervisor = new InstanceStepper();
	const world = getDefaultWorld();
	// Wraps the writes of the framework's in-memory QuadStore, which reads the types the world declares as a world's store does, to list
	// each record it writes, in order.
	const store = new QuadStore(newStoreChain(), undefined, () => readDeclarationsOf(world.domains));
	for (const verb of [WRITE_VERB.create, WRITE_VERB.merge] as const) {
		const write = store[verb].bind(store);
		store[verb] = async (node: TNode) => {
			const { "@type": label, ...data } = node;
			written.push({ label, data });
			return await write(node);
		};
	}
	if (standing) world.moduleOptions = { [getStepperOptionName(stepper, "RUN_STANDS")]: "true", [getStepperOptionName(stepper, "RUN_PORT")]: "8331" };
	world.shared.getStore = () => store;
	// persistPrincipalIndividual writes the agent's Principal only where world.domains registers the Principal domain. A
	// step's products domain resolves its schema through world.domains too. The harness doesn't load the stepper that
	// declares the Principal domain, so it registers that domain here. addStepperConcerns registers the domains the
	// harness's steppers declare, as Runner does in its Concerns phase.
	world.domains = { ...world.domains, ...mapDefinitionsToDomains([principalDomainDefinition], resolveOrigin) };
	const steppers = supervised ? [stepper, supervisor] : [stepper];
	addStepperConcerns(world, steppers);
	for (const s of steppers) void s.setWorld(world, steppers);
	// Opens the step registry with openRunRegistry, as the Executor does. A step calls another step through this registry.
	openRunRegistry(world, steppers);
	// Calls the agent's steps under RUN_AUTHORITY, as actuality calls a feature's own steps. RUN_AUTHORITY allows every
	// action, so it covers the capabilities the supervisor's steps require.
	const asRun = <T>(step: () => Promise<T>) => runAuthorizedWith(RUN_AUTHORITY, step);
	const run = (where: string, filter: string) => asRun(() => (stepper.steps.runTest.action as (a: { where: string; filter: string }) => Promise<TResult>)({ where, filter }));
	const read = () => asRun(() => (stepper.steps.readTestRun.action as () => Promise<TResult & { products?: Record<string, string> }>)());
	const stop = () => asRun(() => (stepper.steps.stopTestRun.action as () => Promise<TResult>)());
	/** The step that states the test run has passed, called as `until` calls it: in a call whose waits end `seconds` from now. */
	const waitFor = (seconds: number) =>
		asRun(() =>
			runBefore(stepper.getWorld().clock.now() + seconds * 1000, () => (stepper.steps.testRunPassed.action as () => Promise<TResult & { products?: Record<string, string> }>)()),
		);
	return { stepper, supervisor, written, asRun, run, read, stop, waitFor };
}

describe("the test-runner agent's limits", () => {
	let h: ReturnType<typeof harness>;
	beforeEach(() => {
		h = harness();
	});

	it("refuses a second test run while one is in flight and names the test run in flight", async () => {
		const first = await h.run("tests", "polymorphic");
		expect(first.ok).toBe(true);
		const second = await h.run("tests", "graph-frontend");
		expect(second.ok, "the agent can't report which of two concurrent test runs failed").toBe(false);
		const { refused, remedy } = runStateRefusal(String(first.products?.run), RUN_STATE.inFlight, RUN_STATE.ended, "TestRunnerStepper-readTestRun");
		expect(second).toMatchObject({ ok: false, refused, remedy });
		expect(h.supervisor.calls.filter((c) => c.step === "startRun")).toHaveLength(1);
	});

	it("starts one of two test runs requested at once, and names it to the other", async () => {
		const [first, second] = await Promise.all([h.run("features", "first"), h.run("features", "second")]);
		expect(first.ok).toBe(true);
		expect(second).toMatchObject(runStateRefusal(String(h.stepper.inFlightId()), RUN_STATE.inFlight, RUN_STATE.ended, "TestRunnerStepper-readTestRun"));
		expect(h.supervisor.calls.filter(({ step }) => step === "startRun")).toHaveLength(1);
	});

	it("releases a test run whose stop fails, so the next one can start", async () => {
		await h.run("features", "first");
		h.supervisor.stopFailure = "the store is closed";
		expect(await h.stop()).toMatchObject({ ok: false, errorMessage: expect.stringContaining("the store is closed") });
		expect((await h.run("features", "second")).ok).toBe(true);
	});

	it("runs the feature a test case names in the config that declares it, and refuses a test case that isn't a feature's", async () => {
		const [config, path] = ["tests/config.json", "/features/one.feature"];
		const runCase = (id: string) => h.asRun(async () => h.stepper.steps.runTestCase.action({ test: { id } }));
		expect(await runCase(featureTestId({ config, path, name: "one" }))).toMatchObject({ ok: true, products: { filter: runOfFeatures(config, [path]).filter } });
		const { id } = waypointTestCase("Opened");
		await expect(runCase(id)).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "id" }, remedy: typeCollectionRemedy(EARL_LABEL.testCase) });
	});

	const [one, two] = ["/features/one.feature", "/features/two.feature"];
	/** A checkout of a config of two features whose runs the test runner's store holds, with a run in which both passed. */
	const passedBoth = async () => {
		const { dir, config } = aCheckout([one, two]);
		const store = h.stepper.getWorld().shared.getStore();
		const ran = [one, two].map((at) => ({ path: at, status: STATUS.completed }));
		await recordRunIn(store, await verifiedIn(dir, config, {}, store), config, STATUS.completed, ran);
		return { dir, config, verified: () => verifiedIn(dir, config, {}, store) };
	};

	it("clears the digests of every actuality of a base's features when a change to every feature is noted, so the features run again in any state", async () => {
		const { dir, verified } = await passedBoth();
		expect(evidenceAgainst(await verified())).toBeDefined();
		expect((await h.stepper.steps.noteSourceChanged.action({ where: dir })).ok).toBe(true);
		expect(evidenceAgainst(await verified()), "the supervisor doesn't refuse the test run").toBeUndefined();
		expect(existsSync((await verified()).store), "the note changes the test runner's store, and the repository's store isn't written").toBe(false);
	});

	it("clears the source of each feature a noted change names, so those features run again in any state, and keeps the others'", async () => {
		const { dir, verified } = await passedBoth();
		expect((await h.stepper.steps.noteSourceChanged.action({ filter: "one", where: dir })).ok).toBe(true);
		const evidence = evidenceAgainst(await verified());
		if (evidence === undefined) throw new Error("the note cleared more than the source of one feature");
		expect(planOf(evidence), "one runs for its source, and two after it, since one informed it and runs again").toMatchObject([
			{ path: one, cause: { kind: CAUSE.source, of: one, was: null } },
			{ path: two, cause: { kind: CAUSE.informed, of: one } },
		]);
	});

	/** Starts a test run of `filter` in the turn that the question `ask` asked for, and ends it. */
	const askedRun = async (ask: string, filter: string) => {
		const started = await runInTurn({ agent: TURN_MODEL, ask }, () => h.run("tests", filter));
		h.stepper.finishRun();
		return started;
	};

	it("refuses a test run past MAX_RUNS of one question, and starts one for the next question and for a caller outside a turn", async () => {
		for (const filter of ["one", "two", "three"]) expect((await askedRun("first question", filter)).ok).toBe(true);
		const past = await askedRun("first question", "four");
		const { maxRuns } = RUNNER_DEFAULTS;
		expect(past).toMatchObject({ ok: false, ...boundRefusal(EXCEEDED_BOUND.runsOfQuestion, maxRuns + 1, maxRuns, { do: REMEDY.call, step: EXAMINE_TEST_RUN }) });
		expect((await askedRun("second question", "four")).ok, "each question has its own count").toBe(true);
		expect((await h.run("tests", "five")).ok, "a caller outside a turn isn't counted").toBe(true);
	});
});

describe("who a test run names as its starter", () => {
	let h: ReturnType<typeof harness>;
	beforeEach(() => {
		h = harness();
	});

	it("starts the test run as the agent where the call didn't verify a principal, so the run's record names the agent", async () => {
		const started = await h.run("tests", "polymorphic");
		expect(started.products?.record, "the products name the actuality record of the test run, which a finding can reference").toBe("1700000000000-0");
		expect(h.supervisor.calls.find((c) => c.step === "startRun")?.actingAs, "the supervisor writes the run's record as the principal that started it").toBe(TEST_RUNNER_AUTHOR);
		expect(
			h.written.some((w) => w.data.id === TEST_RUNNER_AUTHOR),
			"the agent writes its own Principal, so the attribution references a record",
		).toBe(true);
	});

	it("fails a start the supervisor refuses with why, and a later read returns that cause", async () => {
		const why = "start run: every feature in tests passed against its present dependencies";
		h.supervisor.refusal = why;
		const refused = await h.run("tests", "");
		const refusedAs = `InstanceStepper-startRun: ${why}`;
		expect(refused.errorMessage, "the refusal names the supervisor's step that refused").toBe(refusedAs);
		expect(await h.read()).toMatchObject({ errorMessage: noTestRunRefusal("read", refusedAs), remedy: { do: REMEDY.call, step: "TestRunnerStepper-runTest" } });
	});
});

describe("following a test run", () => {
	let h: ReturnType<typeof harness>;
	beforeEach(() => {
		h = harness();
	});

	it("starts the test run through the supervisor and doesn't hold a process itself", async () => {
		const started = await h.run("tests", "polymorphic");
		const call = h.supervisor.calls.find((c) => c.step === "startRun");
		expect(call?.input, "the agent selects what runs, and the supervisor forks it").toMatchObject({
			where: "tests",
			filter: "polymorphic",
			from: "tests",
			port: RUNNER_DEFAULTS.port,
		});
		expect(RUNNER_DEFAULTS.port, "a test run uses the ports its own features declare by default").toBe(0);
		expect(started.ok).toBe(true);
	});

	it("fails when the test run failed, so a suite that didn't collect a feature isn't reported as passing", async () => {
		await h.run("tests", "polymorphic");
		h.supervisor.ended = 1;
		const waited = await h.waitFor(30);
		expect(waited.ok, "the test run's exit code determines the result; a successful wait doesn't").toBe(false);
		expect(waited.ok ? undefined : waited.refused, "the test run's state and the state the step requires").toMatchObject({
			cause: REFUSAL_CAUSE.lifecycle,
			state: "failed",
			requires: ["passed"],
		});
		expect(waited.ok ? undefined : waited.remedy, "examining the test run").toEqual({ do: REMEDY.call, step: "TestRunnerStepper-examineTestRun" });
	});

	it("runs every feature in a base through runAllTests, so a caller doesn't pass an empty filter", async () => {
		await h.asRun(() => (h.stepper.steps.runAllTests.action as (a: { where: string }) => Promise<TResult>)({ where: "tests" }));
		expect(h.supervisor.calls.find((c) => c.step === "startRun")?.input.filter).toBe("");
	});

	it("follows a test run to its end within the given time and returns its status", async () => {
		await h.run("tests", "polymorphic");
		h.supervisor.ended = 0;
		const waited = await h.waitFor(30);
		expect(waited.ok).toBe(true);
		expect(waited.products?.status).toBe(RECORDED_STATUS.completed);
		expect(h.stepper.inFlightId(), "a test run followed to its end isn't in flight").toBeUndefined();
	});

	it("fails when a test run hasn't ended within the given time and doesn't wait longer", async () => {
		const started = await h.run("tests", "polymorphic");
		const waited = await h.waitFor(0);
		expect(waited.ok).toBe(false);
		const { refused, remedy } = runStateRefusal(String(started.products?.run), RUN_STATE.running, RUN_STATE.ended, "TestRunnerStepper-readTestRun");
		expect(waited, "the remedy is this stepper's own read").toMatchObject({ ok: false, refused, remedy });
	});

	it("reads from the cursor where the last read ended, so it doesn't read the same output twice", async () => {
		await h.run("tests", "polymorphic");
		expect((await h.read()).products?.output).toBe("a line of output");
		await h.read();
		const reads = h.supervisor.calls.filter((c) => c.step === "readRun");
		expect(
			reads.map((c) => c.input.cursor),
			"the first read starts at cursor 0 and the next at the cursor the first returned",
		).toEqual([0, 12]);
	});

	it("clears the test run in flight once it has ended, so the next one can start", async () => {
		await h.run("tests", "polymorphic");
		h.supervisor.ended = 1;
		await h.read();
		expect(h.stepper.inFlightId()).toBeUndefined();
	});

	it("stops a test run through the supervisor, which records its levels as stopped", async () => {
		await h.run("tests", "polymorphic");
		expect((await h.stop()).ok).toBe(true);
		expect(h.supervisor.calls.some((c) => c.step === "stopRun")).toBe(true);
		expect(h.stepper.inFlightId()).toBeUndefined();
	});

	it("throws with the name of the missing supervisor step when InstanceStepper isn't registered, and doesn't track a test run that didn't start", async () => {
		const h = harness({ supervised: false });
		await expect(h.run("tests", "polymorphic")).rejects.toThrow(notRegisteredStepRefusal("InstanceStepper-startRun"));
		expect(h.stepper.inFlightId(), "a test run that wasn't forked isn't in flight").toBeUndefined();
	});
});

describe("what a test run reports", () => {
	const EVENTS = [
		'{"id":"0.1.1.1","timestamp":1,"kind":"lifecycle","stage":"end","status":"completed","verdict":"proved","type":"step","stepperName":"TestStepper","actionName":"act","in":"given answer as ready"}',
		'{"id":"0.1.1.2","timestamp":2,"kind":"lifecycle","stage":"start","status":"running","type":"step","stepperName":"TestStepper","actionName":"act","in":"variable answer is other"}',
		'{"id":"0.1.1.2","timestamp":2,"kind":"lifecycle","stage":"end","status":"failed","verdict":"refuted","type":"step","stepperName":"TestStepper","actionName":"act","in":"variable answer is other","error":"answer is ready, not other"}',
		'{"id":"log.1","kind":"log","level":"info","message":"shu standalone report: file:///tmp/capture/featn-1/shu.html"}',
		'{"id":"actuality","timestamp":3,"kind":"lifecycle","stage":"end","status":"failed","type":"actuality"}',
	];

	it("returns the failed step with its seqPath and logged message", () => {
		const { actuality } = outcomeOf(EVENTS);
		expect(actuality.steps).toBe(2);
		expect(actuality.failures).toEqual([{ id: "0.1.1.2", step: "variable answer is other", message: "answer is ready, not other" }]);
	});

	const artifact = (artifactType: string, path: string) => JSON.stringify({ kind: EVENT_KIND.artifact, artifactType, path });

	it("reads the report path from the artifact event alone, since a log line is text a page or a model may have written", () => {
		const path = `${CHILD.key}/featn-1-One/shu.html`;
		expect(outcomeOf([artifact("html", path)]).report).toBe(path);
		expect(outcomeOf(EVENTS).report).toBeUndefined();
	});

	it("doesn't take a path that leads out of the test run's own artifact directory, and states it as an event it couldn't read", () => {
		const inside = `${CHILD.key}/featn-1-One/image/one.png`;
		for (const path of ["/etc/passwd", "file:///etc/passwd", "../passwd.png", `${CHILD.key}/../2/one.png`, `${CHILD.key}/%2e%2e/2/one.png`, "2/featn-1-One/one.png", CHILD.key]) {
			const { images, unread } = outcomeOf([artifact("image", path), artifact("image", inside)]);
			expect(images, path).toEqual([inside]);
			expect(unread).toBe(artifactOutsideRunRefusal(path, CHILD.key));
		}
	});

	it("reads the paths of the latest images its features captured, up to the most an outcome keeps", () => {
		const captured = Array.from({ length: IMAGES_KEPT + 1 }, (_, at) => `${CHILD.key}/featn-1-One/image/${at}.png`);
		expect(outcomeOf(captured.map((path) => artifact("image", path))).images).toEqual(captured.slice(1));
	});
});

describe("the working directory of a test run", () => {
	let h: ReturnType<typeof harness>;
	beforeEach(() => {
		h = harness();
	});

	it("starts a base's test run in the base's directory, as the base's own command line does", async () => {
		await h.run("../tests", "polymorphic");
		expect(h.supervisor.calls.find((c) => c.step === "startRun")?.input.from, "a relative stepper path in the base's config resolves from the base").toBe("../tests");
	});
});

describe("examining a finished test run", () => {
	it("returns how it ended, its counts and its failed steps, as the supervisor read them from every event", async () => {
		const h = harness();
		await h.run("tests", "polymorphic");
		h.supervisor.ended = 1;
		h.supervisor.events = [
			'{"id":"feat-1","timestamp":1,"kind":"lifecycle","stage":"start","status":"running","type":"feature"}',
			'{"id":"feat-1","timestamp":1,"kind":"lifecycle","stage":"start","status":"running","type":"feature"}',
			'{"id":"0.1.1.1","timestamp":2,"kind":"lifecycle","stage":"end","status":"completed","verdict":"proved","type":"step","stepperName":"TestStepper","actionName":"act","in":"a step"}',
			'{"id":"0.1.1.2","timestamp":3,"kind":"lifecycle","stage":"start","status":"running","type":"step","stepperName":"TestStepper","actionName":"act","in":"another"}',
			'{"id":"0.1.1.2","timestamp":3,"kind":"lifecycle","stage":"end","status":"failed","verdict":"refuted","type":"step","stepperName":"TestStepper","actionName":"act","in":"another","error":"it logged no"}',
			'{"id":"feat-1","timestamp":4,"kind":"lifecycle","stage":"end","status":"failed","type":"feature"}',
			'{"id":"actuality","timestamp":5,"kind":"lifecycle","stage":"end","status":"failed","type":"actuality"}',
		];
		await h.waitFor(30);
		const examined = await h.asRun(() => (h.stepper.steps.examineTestRun.action as () => Promise<TResult & { products?: Record<string, unknown> }>)());
		expect(examined.products, "a feature reported twice is one feature").toMatchObject({
			status: RECORDED_STATUS.failed,
			steps: 2,
			features: 1,
			failures: [{ id: "0.1.1.2", step: "another", message: "it logged no", record: lineRecordId(CHILD, "0.1.1.2") }],
		});
	});

	describe("running a test as a goal", () => {
		it("resolves run-started to the steps that start a test run, so the resolver offers running a test as a step and not only as prose", async () => {
			// The started test run is the step's declared product, so the goal graph holds a producer edge to it. Resolving
			// `run-started` returns runTest or runAllTests as the plan. The resolver selects the step by its declared
			// product and not by a naming convention.
			const { goalFactsOf, stepSignatures } = await import("@haibun/logic/derivations/goals.js");
			const { reasoner } = await import("@haibun/logic/root.js");
			const { goalProofs } = await import("@haibun/logic/pipelines/goals.js");
			const { verdictsHeld } = await import("@haibun/logic/test/verdicts-held.js");
			const domains = mapDefinitionsToDomains(runDomainDefinitions, resolveOrigin);
			const signatures = stepSignatures([new TestRunnerStepper() as never]);
			const producers = signatures.filter((one) => one.outputDomains.includes(DomainKeySchema.parse(RUN_DOMAIN.started))).map((one) => one.stepName);
			expect(producers, "both steps that start a test run produce the record").toEqual(expect.arrayContaining(["runTest", "runAllTests"]));
			const proofs = await goalProofs(reasoner(), goalFactsOf(signatures, domains, verdictsHeld(["Instance:run"]), [], [RUN_DOMAIN.started]));
			expect(
				proofs.flatMap((proof) => proof.plans.map((plan) => ("do" in plan ? plan.do : ""))),
				"the reasoner proves the goal with a plan",
			).toContain("TestRunnerStepper-runTest");
		});
	});

	describe("calling a step of a standing test run", () => {
		it("parses name=value pairs, JSON, and a bare value for a step that takes one parameter", () => {
			const text = { type: "string" };
			expect(askParams("domain=note"), "the form a model writes").toEqual({ domain: "note" });
			expect(askParams(`perTypeLimit=300, accessLevel=${Access.confidential}`), "several pairs with each value parsed to its type").toEqual({
				perTypeLimit: 300,
				accessLevel: Access.confidential,
			});
			expect(askParams('{"domain": "note"}'), "JSON from a caller that can write it").toEqual({ domain: "note" });
			expect(askParams("note", { domain: text }), "a bare value where the step takes one parameter").toEqual({ domain: "note" });
			expect(askParams("note", { domain: text, sort: text }), "a bare value isn't accepted where the step takes more than one parameter").toEqual({});
			expect(askParams(""), "an empty string parses to empty parameters").toEqual({});
		});

		it("parses an object parameter written bare or as JSON text", () => {
			const query = { type: "object" };
			expect(askParams('{"label": "Note", "bound": {"limit": 1, "per": "page"}}', { query }), "an object is a bare value for a step that takes one parameter").toEqual({
				query: { label: "Note", bound: pageBound(1) },
			});
			expect(askParams('{"query": {"label": "Note"}}', { query }), "JSON that names the parameter sets that parameter").toEqual({ query: { label: "Note" } });
			expect(askParams('{"query": "{\\"label\\": \\"Note\\"}"}', { query }), "an object written as JSON text parses to the object").toEqual({ query: { label: "Note" } });
		});

		it("matches a bare step name when a single step at the host has that name", () => {
			const atHost = (stepperName: string) => ({ method: `host9_${stepperName}-listTyped`, stepperName, stepName: "listTyped" }) as TStepDescriptor;
			expect(stepAtRun([atHost("RemoteSteps")], 9, "listTyped")?.method, "a single step has that name, so it matches").toBe("host9_RemoteSteps-listTyped");
			expect(stepAtRun([atHost("RemoteSteps")], 9, "RemoteSteps-listTyped")?.method, "the full name matches too").toBe("host9_RemoteSteps-listTyped");
			expect(stepAtRun([atHost("A"), atHost("B")], 9, "listTyped"), "a name two steps share doesn't match").toBeUndefined();
		});

		it("refuses a start past MAX_STANDING standing test runs, whose remedy stops one, and starts one once a standing one is stopped", async () => {
			const h = harness({ standing: true });
			const { maxStanding } = RUNNER_DEFAULTS;
			const started = async (filter: string) => {
				const run = await h.run("features", filter);
				h.stepper.finishRun();
				return run;
			};
			for (let at = 0; at < maxStanding; at++) expect((await started(`feature-${at}`)).ok).toBe(true);
			expect(await started("past")).toMatchObject({
				ok: false,
				...boundRefusal(EXCEEDED_BOUND.standingRuns, maxStanding + 1, maxStanding, { do: REMEDY.call, step: STOP_TEST_RUN }),
			});
			expect((await h.stop()).ok).toBe(true);
			expect((await started("past")).ok).toBe(true);
		});

		/** The type of the parameter that the step a test run holds takes. */
		const ending = { type: "string", enum: ["OK", "not OK"] };
		const ENDS_WITH = hostScopedMethodName(9, "Haibun-endsWith");
		/** What `ask the test run to endsWith` with `params` returns, where the step of the standing test run ends as `answers` does. */
		const askedOf = async (params: string, answers: () => TActionResult) => {
			const h = harness({ standing: true });
			expect((await h.run("features", "")).ok, "the standing test run starts").toBe(true);
			runRegistry(h.stepper.getWorld()).inject([
				{
					descriptor: {
						kind: ENTRY_KIND.step,
						method: ENDS_WITH,
						stepperName: "Haibun",
						stepperDescription: "the test run's own steps",
						stepName: "endsWith",
						pattern: "ends with {result: ending}",
						description: TEST_STEP,
						paramDomains: { result: DomainKeySchema.parse("ending") },
						capability: readAction(Access.confidential),
						contract: { read: true },
						kaname: false,
						fallback: false,
						answersTheTurn: false,
						remoteOrigin: "http://localhost:8331",
						inputSchema: { type: "object", properties: { result: ending }, required: ["result"] },
					},
					paramDomainKeys: new Map(),
					transport: "remote",
					isAsync: true,
					handler: () => Promise.resolve(answers()),
				},
			]);
			return runAuthorizedWith(RUN_AUTHORITY, () =>
				(h.stepper.steps.askTestRun.action as (a: { method: string; params: string }) => Promise<TActionResult>)({ method: "endsWith", params }),
			);
		};

		it("reports the values a missing parameter takes, so a caller can send it", async () => {
			const asked = await askedOf("", () => actionOKWithProducts({}));
			expect(asked).toMatchObject(fieldRefusal("params", parameterMissingRefusal("endsWith", RUNNER_DEFAULTS.hostId, ["result"], [], [{ name: "result", schema: ending }])));
		});

		it("carries the cause and the remedy of a call the test run refused, and states that the test run is up", async () => {
			const [refused, remedy] = [{ cause: REFUSAL_CAUSE.lacksAction, action: "Haibun:endsWith" } as const, requestRemedy("Haibun:endsWith")];
			const asked = await askedOf('{"result":"OK"}', () => actionRefused(refused, remedy));
			expect(asked).toMatchObject({ ok: false, refused, remedy, errorMessage: askedRunRefusal(RUNNER_DEFAULTS.hostId, "endsWith", callRefused(ENDS_WITH, refused, remedy).error) });
		});

		it("returns a summary in `text` for a model and the full response with its entries in `answer`", () => {
			const asked = answerOfRun({ vertices: [{ id: "cmt-1" }], total: 1 });
			expect(asked.text, "`text` puts the non-array fields first and replaces each array with its length").toBe(
				'{"total":1,"vertices":"1 entries; read one through TestRunnerStepper-askTestRun"}',
			);
			expect(asked.answer, "`answer` holds the entries for a caller that requests them").toBe('{"total":1,"vertices":[{"id":"cmt-1"}]}');
			const shown = answerOfRun({ apps: ["/site"] });
			expect(shown.text, "a response without a total keeps its entries").toBe('{"apps":["/site"]}');
			const long = answerOfRun({ total: 40, vertices: Array.from({ length: 500 }, (_, at) => ({ id: `cmt-${at}`, body: "x".repeat(40) })) });
			expect(long.answer, "an `answer` longer than ANSWER_LIMIT ends with its full length in characters").toMatch(/characters in all\)$/);
		});
	});
});
