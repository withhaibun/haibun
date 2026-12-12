import { proverOf, type TWorld, type TProtoOptions, type TBaseOptions } from "../actuality/domains/world.js";
import { newActualityId } from "../transport/domains/rpc-wire.js";
import { CStepper } from "../steps/domains/stepper.js";
import { DEFAULT_DEST, LOG_LEVEL_INFO, LOGIC_STEPPER, TExecutorResult } from "../domains/protocol.js";
import { getRunTag } from "../domains/ttag.js";
import { DEFAULT_HOST_ID } from "../domains/host-id.js";
import { resolveSitePrincipal } from "../domains/host-id.js";
import { getCreateSteppers, getSteppers } from "../adapters/workspace-lib.js";
export { getCreateSteppers };
export { getDefaultTag } from "../domains/ttag.js";
import { actualityClock, declarationOrigins } from "../actuality/root.js";
import { staleRecordsPorts } from "../records/root.js";
import { CALLER_KIND, inCall, verifiedCallerAt, type TCallContext } from "../domains/capability-context.js";
import { HOLDER_KIND } from "../domains/caveats.js";
import { actualityMachine } from "../actuality/machines/actuality.js";
import { asFeatures, TEST_BASE } from "./resolver-features.js";
import TestSteps from "./TestSteps.js";
import { Runner } from "../pipelines/runner.js";
import type { TProver } from "../actuality/ports.js";
import { FeatureVariables, secretsOf } from "../actuality/pipelines/feature-variables.js";
import { Prompter } from "../prompts/pipelines/prompter.js";
import { consolePrompter } from "../prompts/root.js";
import type { IPrompter, TPromptResponse } from "../prompts/ports.js";
import { ReadlinePrompter } from "../prompts/adapters/readline-prompter.js";
import { getCoreDomains } from "../pipelines/core-domains.js";
import { HAIBUN_RECORD_NAMESPACE } from "../domains/resources.js";
import assert from "assert";
import { createServer } from "node:net";
import { EventLogger } from "../steps/pipelines/event-logger.js";
import { eventSink } from "../steps/root.js";
import { listenOn } from "../adapters/listen.js";
import { LOOPBACK_INTERFACE } from "../domains/local-origin.js";

/** The base options a test world states: the options the cli states where a run doesn't set them. */
export const TEST_BASE_OPTIONS: TBaseOptions = { DEST: DEFAULT_DEST, LOG_LEVEL: LOG_LEVEL_INFO };
export const DEF_PROTO_OPTIONS: TProtoOptions = { options: TEST_BASE_OPTIONS, moduleOptions: {} };

export const HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS = "HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS";

type TTestFeatures = { path: string; content: string; base?: string }[];

export async function passWithDefaults(
	featuresIn: TTestFeatures | string,
	useSteppers: CStepper[],
	protoOptions: TProtoOptions = DEF_PROTO_OPTIONS,
	backgroundsIn: TTestFeatures = [],
) {
	const res = await testWithDefaults(featuresIn, useSteppers, protoOptions, backgroundsIn);
	if (!res.ok) {
		console.error(
			"🥺passWithDefaults",
			JSON.stringify(
				{
					failure: res.failure?.error.message || res.failure,
					featureResults: res.featureResults && res.featureResults.map((sr) => sr.stepResults.map((ar) => [ar.in, ar.ok].join(": "))),
				},
				null,
				2,
			),
		);
	}
	return res;
}
/** Runs a trivial feature, so the module graph a pipeline run loads lazily is loaded before the tests of a file measure their own work. A test
 *  runs under a 2 second budget, and a first run that loads that graph on a machine in full parallel load exceeds it. Call it in `beforeAll`,
 *  whose hook has a budget of its own. */
export async function warmPipeline(): Promise<void> {
	const [Logic] = await getSteppers([LOGIC_STEPPER]);
	if (Logic === undefined) throw new Error(`${LOGIC_STEPPER} didn't load; install @haibun/logic`);
	await testWithDefaults("", [Logic]);
}
/** Warms as `warmPipeline` does, then proves one line through `useSteppers`, so the clauses their steps declare are translated for the
 *  process too. A stepper that declares steps brings a rule set the engine hasn't seen, and the first proof of one of its lines waits on
 *  that translation; a file whose own stepper declares steps calls this with them, so no test of the file waits on it. Call it in
 *  `beforeAll`, whose hook has a budget of its own. */
export async function warmSteppers(useSteppers: CStepper[]): Promise<void> {
	await warmPipeline();
	await testWithDefaults("passes", [TestSteps, ...useSteppers]);
}
export async function failWithDefaults(
	featuresIn: TTestFeatures | string,
	useSteppers: CStepper[],
	protoOptions: TProtoOptions = DEF_PROTO_OPTIONS,
	backgroundsIn: TTestFeatures = [],
) {
	const res = await testWithDefaults(featuresIn, useSteppers, protoOptions, backgroundsIn);
	if (res.ok) {
		console.error("🥺failWithDefaults", JSON.stringify({ featureResults: res.featureResults }, null, 2));
	}
	return res;
}
async function testWithDefaults(featuresIn: TTestFeatures | string, useSteppers: CStepper[], protoOptions: TProtoOptions = DEF_PROTO_OPTIONS, backgroundsIn: TTestFeatures = []) {
	const world = getTestWorldWithOptions(protoOptions);
	return await testWithWorld(world, featuresIn, useSteppers, backgroundsIn);
}

export async function testWithWorld(
	world: TWorld,
	featuresIn: TTestFeatures | string,
	useSteppers: CStepper[],
	backgroundsIn: TTestFeatures = [],
): Promise<TExecutorResult & { world: TWorld }> {
	assert(useSteppers.length > 0, "useSteppers must have at least one stepper");
	const inFeatures = typeof featuresIn === "string" ? [{ path: "/features/test", content: featuresIn }] : featuresIn;

	const withBases = (i: { path: string; content: string; base?: string }) => (i.base ? i : { ...i, base: TEST_BASE });
	const features = asFeatures(inFeatures.map(withBases));
	const backgrounds = asFeatures(backgroundsIn.map(withBases));

	const ran = await new Runner(world).runFeaturesAndBackgrounds(useSteppers, { features, backgrounds });
	return { ...ran, world };
}

/** The logic engine's prover of a world a test builds, loaded on its first proof from the stepper a configuration lists. A
 *  test that builds its world and calls a step without running a feature proves the step through it. */
function testProver(): TProver {
	let loaded: Promise<TProver> | undefined;
	const load = async (): Promise<TProver> => {
		const [Logic] = await getSteppers([LOGIC_STEPPER]);
		if (Logic === undefined) throw new Error(`${LOGIC_STEPPER} didn't load; install @haibun/logic`);
		const scratch = { runtime: {} } as TWorld;
		await new Logic().setWorld(scratch, []);
		return proverOf(scratch);
	};
	const prover = (): Promise<TProver> => {
		if (loaded === undefined) loaded = load();
		return loaded;
	};
	return {
		prove: async (ctx, featureStep) => (await prover()).prove(ctx, featureStep),
		proveStatements: async (ctx, parent, statements, targetHostId) => (await prover()).proveStatements(ctx, parent, statements, targetHostId),
		exceeding: async (candidate, bound) => (await prover()).exceeding(candidate, bound),
		entailed: async (world, expression) => (await prover()).entailed(world, expression),
		checkContract: async (world, checking, call) => (await prover()).checkContract(world, checking, call),
		assumedClaims: async (world, written) => (await prover()).assumedClaims(world, written),
	};
}

export function getTestWorldWithOptions(protoOptions: TProtoOptions = DEF_PROTO_OPTIONS, env = { HAIBUN_LOG_LEVEL: "none" }) {
	const world = getDefaultWorld(env);
	if (protoOptions) {
		world.options = { ...protoOptions.options, envVariables: protoOptions.options.envVariables || {} };
		world.moduleOptions = protoOptions.moduleOptions;
	}
	// Allow test to override prompter after creation
	return world;
}

/** A prompter that responds to each prompt with what `respond` returns for the prompt's place, from 0. */
export function respondingPrompter(respond: (at: number) => TPromptResponse): IPrompter {
	let at = 0;
	return { prompt: () => Promise.resolve(respond(at++)), cancel: () => undefined, resolve: () => undefined };
}

/** A test world whose prompts `prompter` responds to, in place of the terminal's. */
export function worldPrompted(prompter: IPrompter): TWorld {
	const world = getTestWorldWithOptions(DEF_PROTO_OPTIONS);
	world.prompter.unsubscribe(new ReadlinePrompter());
	world.prompter.subscribe(prompter);
	return world;
}

/** An events hub that doesn't hold a secret and doesn't write to the console. A test reads its events through subscribers. */
export function eventHubOfTest(): EventLogger {
	const hub = new EventLogger({ values: () => [] }, eventSink(), false);
	hub.suppressConsole = true;
	return hub;
}

export function getDefaultWorld(env: NodeJS.ProcessEnv = process.env): TWorld {
	const world: Partial<TWorld> = {
		clock: actualityClock(),
		resolveOrigin: declarationOrigins(),
		recordStatesPorts: staleRecordsPorts,
		tag: getRunTag(0, undefined, {}, false, DEFAULT_HOST_ID),
		prompter: new Prompter(consolePrompter()),
		runtime: {
			actualityId: newActualityId(),
			records: HAIBUN_RECORD_NAMESPACE,
			actuality: actualityMachine(),
			levels: new Map(),
			stepResults: [],
			steps: { count: 0 },
			seqPaths: new Map(),
			steppers: [],
			feature: "test-feature",
			stepUsage: new Map(),
			keys: { principal: resolveSitePrincipal() },
			prover: testProver(),
		},
		options: { ...TEST_BASE_OPTIONS, envVariables: Object.fromEntries(Object.entries(env).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]]))) },
		moduleOptions: {},
		bases: ["/features/"],
	};
	const eventLogger = new EventLogger(secretsOf(world), eventSink(), false);
	// A test doesn't write its events to the console.
	eventLogger.suppressConsole = true;
	world.eventLogger = eventLogger;
	world.domains = getCoreDomains(world as TWorld);
	world.shared = new FeatureVariables(world as TWorld);
	return world as TWorld;
}

/** A port that a server doesn't listen on now, so a test's server and another test file's never share one. */
export const freePort = (): Promise<number> =>
	new Promise((resolve, reject) => {
		const probe = createServer();
		listenOn(probe, "a probe for a free port", 0, LOOPBACK_INTERFACE).then((port) => probe.close(() => resolve(port)), reject);
	});

/** The call in progress, which a test derives a call from, as a boundary or a step does, or actuality's own call outside every call. */
export const callOfTest = (): TCallContext => inCall() ?? { callerKind: CALLER_KIND.instance };

/** The call of a person's request that the request-verification boundary verified: `principal` signed it under the instance root's
 *  delegation to its key, which states a person whose passkey's assertion verified, holding `held`, so the call is `direct`. */
export const personCall = (principal: string, held: string[]): TCallContext =>
	verifiedCallerAt({
		held,
		principal,
		restsOn: {
			capabilities: [PERSON_ROOT, `${PERSON_ROOT}:${principal}`],
			controllers: [PERSON_INSTANCE, principal],
			delegation: { label: "Capability", id: `${PERSON_ROOT}:${principal}` },
			holder: HOLDER_KIND.person,
			person: PERSON_PASSKEY,
			provenBy: PERSON_ASSERTION,
			perCall: false,
		},
	});
/** The did:key of the passkey a person's call is proven by, and the record of its verified assertion. */
const PERSON_PASSKEY = "did:key:zDnaePersonPasskey";
const PERSON_ASSERTION = "urn:webauthn:assertion:person";
const PERSON_ROOT = "urn:zcap:root:test-instance";
/** The controller of the root a person's call rests on. */
const PERSON_INSTANCE = "did:web:test-instance";
