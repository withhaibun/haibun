import { proverOf, type TWorld, type TProtoOptions, type TBaseOptions } from "../actuality/domains/world.js";
import { newActualityId, requestRemedy } from "../transport/domains/rpc-wire.js";
import type { AStepper, CStepper } from "../steps/domains/stepper.js";
import { DEFAULT_DEST, LOG_LEVEL_INFO, LOGIC_STEPPER, TExecutorResult } from "../domains/protocol.js";
import { actualityTag } from "../domains/ttag.js";
import { DEFAULT_HOST_ID } from "../domains/host-id.js";
import { resolveSitePrincipal } from "../domains/host-id.js";
import { getCreateSteppers, getSteppers } from "../adapters/workspace-lib.js";
export { getCreateSteppers };
import { actualityClock, declarationOrigins, hostEntries } from "../actuality/root.js";
import { taskStatesPorts } from "../records/root.js";
import { callerAt, CALLER_KIND, inCall, inStep, runInCall, verifiedCallerAt, type TCallContext } from "../domains/capability-context.js";
import { outsideReceiver, turnRefusal } from "../conversation/domains/egress-ceiling.js";
import { readAction } from "../domains/actions.js";
import { CAVEAT_TYPE, HOLDER_KIND, type TCaveatedAction, type TOpeningCaveat } from "../domains/caveats.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { ActionSchema, EVERY_ACTION } from "../domains/actions.js";
import { actualityMachine } from "../actuality/machines/actuality.js";
import { StepLevels } from "../actuality/machines/step-levels.js";
import { asFeatures, TEST_BASE } from "./resolver-features.js";
import TestSteps from "./TestSteps.js";
import { Runner } from "../pipelines/runner.js";
import type { TProver } from "../actuality/ports.js";
import { FeatureVariables, secretsOf } from "../actuality/pipelines/feature-variables.js";
import { Prompter } from "../prompts/pipelines/prompter.js";
import { consolePrompter } from "../prompts/root.js";
import type { IPrompter, TPromptResponse } from "../prompts/ports.js";
import { getCoreDomains } from "../pipelines/core-domains.js";
import { Access, UNSERVED_RECORDS, type AccessLevel, type Visibility } from "../domains/resources.js";
import type { TCallTurn } from "../domains/turn.js";
import assert from "assert";
import { createServer } from "node:net";
import { EventLogger } from "../steps/pipelines/event-logger.js";
import { eventSink } from "../steps/root.js";
import { listenOn } from "../adapters/listen.js";
import { holdReadsHosts, READS_HOSTS_MARK, ReadsHostRefused } from "../adapters/egress-gate.js";
import { connectionOf } from "../domains/egress.js";
import { LOOPBACK_INTERFACE } from "../domains/local-origin.js";

/** The base options a test world states: the options the cli states where a run doesn't set them. */
export const TEST_BASE_OPTIONS: TBaseOptions = { DEST: DEFAULT_DEST, LOG_LEVEL: LOG_LEVEL_INFO };
export const DEF_PROTO_OPTIONS: TProtoOptions = { options: TEST_BASE_OPTIONS, moduleOptions: {} };
/** The base options of a test whose steps open the files of `read` and write those of `write`. */
export const reachingFiles = ({ read = [], write = [] }: { read?: string[]; write?: string[] }): TBaseOptions => ({
	...TEST_BASE_OPTIONS,
	READ_DIRECTORIES: read,
	WRITE_DIRECTORIES: write,
});

export const HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS = "HAIBUN_O_TESTSTEPSWITHOPTIONS_EXISTS";

type TTestFeatures = { path: string; content: string; base?: string }[];

/** The stepper class `Stepper` as a config loads it, under its own name, constructed with `args`: a test gives a stepper a value its constructor takes, such as a limit, in
 *  place of the constant a run constructs it with. */
export function constructedWith<A extends unknown[]>(Stepper: new (...args: A) => AStepper, ...args: A): CStepper {
	// A function that `new` calls returns the object it returns, so the stepper is an instance of `Stepper` itself.
	const construct = function (): AStepper {
		return new Stepper(...args);
	};
	return Object.defineProperties(construct, { name: { value: Stepper.name }, prototype: { value: Stepper.prototype } }) as unknown as CStepper;
}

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
				{ failure: res.failure?.error.message || res.failure, featureResults: res.featureResults.map((sr) => sr.stepResults.map((ar) => [ar.in, ar.ok].join(": "))) },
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
	world.options = { ...protoOptions.options, envVariables: protoOptions.options.envVariables || {} };
	world.moduleOptions = protoOptions.moduleOptions;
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
	world.prompter.unsubscribe(world.prompter.getDefaultPrompter());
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
		hostPaths: hostEntries(),
		recordStatesPorts: taskStatesPorts,
		tag: actualityTag(DEFAULT_HOST_ID),
		prompter: new Prompter(consolePrompter()),
		runtime: {
			actualityId: newActualityId(),
			records: UNSERVED_RECORDS,
			servedAt: [],
			actuality: actualityMachine(),
			levels: new Map(),
			stepResults: [],
			steps: { count: 0 },
			seqPaths: new Map(),
			stepLevels: new StepLevels(),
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

/** An address of another machine, from RFC 5737's documentation range: no machine a test starts, so the gate's host check, and no
 *  network, determines whether a connection to it is attempted at all. */
export const ELSEWHERE = "198.51.100.7";
export const ELSEWHERE_AT = `${ELSEWHERE}:9999`;
export const ELSEWHERE_URL = `http://${ELSEWHERE_AT}/`;
/** Runs `act` as an actuality whose config names `hosts` in its readsHosts runs it, and then holds what the process held before. */
export async function withReadsHosts<T>(hosts: readonly string[], act: () => Promise<T>): Promise<T> {
	const before = Reflect.get(globalThis, READS_HOSTS_MARK);
	holdReadsHosts(hosts);
	try {
		return await act();
	} finally {
		Reflect.set(globalThis, READS_HOSTS_MARK, before);
	}
}
/** The fields of the gate's refusal of a connection to `address`, whose host the config's readsHosts doesn't name. */
export const unlistedHostRefusal = (address: string) => {
	const { host, port } = connectionOf(address);
	const { refused, remedy } = new ReadsHostRefused(host, port, "");
	return { refused, remedy };
};

/** The caveat that bounds what a capability opens to this machine's loopback address. */
export const LOOPBACK_CAVEAT: TOpeningCaveat = { type: CAVEAT_TYPE.host, host: [LOOPBACK_INTERFACE] };
/** Runs `act` as a call of a capability that allows each action of `held` under `caveat`. */
export const underCaveat = <T>(caveat: TOpeningCaveat, held: readonly string[], act: () => T): T =>
	runInCall(callerAt({ principal: "did:key:zCaveatedCaller", held: [...held], caveats: [caveat] }), act);
/** The fields of the refusal of an opening that states `stated`, which `caveat` doesn't admit, for the action `action`. */
export const caveatRefusal = (action: TCaveatedAction, caveat: TOpeningCaveat, stated: string) => ({
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: caveat.type, stated },
	remedy: requestRemedy(action),
});

/** Writes `node` at `level` and returns its id. A record is stored at disclosed only by the change of a held confidential one, so a node at that level is written confidential and then made unrestricted. */
export async function mergedAt<N extends object>(store: { merge(node: N & { accessLevel: AccessLevel }): Promise<string> }, node: N, level: AccessLevel): Promise<string> {
	if (level === Access.disclosed) await store.merge({ ...node, accessLevel: Access.confidential });
	return store.merge({ ...node, accessLevel: level });
}

/** The model a test's turn is of. */
export const TURN_MODEL = "example:thinker";
/** A turn of that model that opened at `ceiling`. */
export const aTurn = (ceiling: Visibility): TCallTurn => ({ ceiling, agents: [TURN_MODEL] });

/** Runs `act` in a step of a model's turn that reads at confidential, on an instance that serves the origins of `servedAt`, of a deployment that states that its operator runs the hosts of `operatorRuns`. */
export const inPrivateTurn = <T>(act: () => T, servedAt: readonly string[] = [], operatorRuns: readonly string[] = []): T => {
	const turn = callerAt({ principal: undefined, held: [readAction(Access.confidential)], turn: aTurn(Access.confidential) });
	return runInCall(inStep(turn, { seqPath: "0.1", reportsAt: undefined, servedAt, operatorRuns }), act);
};
/** The fields of the refusal of what a turn that reads at confidential sends to `to`, which receives what an unrestricted reader does. */
export const turnRefusalFrom = (to: string) => turnRefusal(outsideReceiver(to), { ceiling: Access.confidential });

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
			delegators: [{ key: PERSON_INSTANCE, allowedAction: [ActionSchema.parse(EVERY_ACTION)] }],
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
