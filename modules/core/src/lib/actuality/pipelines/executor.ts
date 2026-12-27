/**
 * The Executor: it executes resolved features, proving each line through the logic engine, and moves the actuality machine at each
 * level's start and end. The actuality starts before the first feature and ends after the last; a feature starts before
 * its first step and ends after its failure cycle; a scenario starts at its heading and ends where the next scenario,
 * the next feature heading or the feature's last step ends it.
 */
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { basename } from "path";
import { RUN_AUTHORITY, runAuthorizedWith } from "../../domains/capability-context.js";
import { proverOf, type TWorld } from "../domains/world.js";
import { concernsOf, titleOf, type AStepper, type TResolvedFeature, type TEndFeature, type TEndActuality } from "../../steps/domains/stepper.js";
import { STAY, STEP_DELAY, CONTINUE_AFTER_ERROR, FEATURE_START, STATUS, ResolvedFeaturesArtifact, lineSeqPath } from "../../domains/protocol.js";
import { itemAt } from "../../domains/item-at.js";
import { linePlaces, SCENARIO_STARTS } from "../derivations/line-places.js";
import type { TLevelEnd } from "../machines/actuality.js";
import type { TExecutorResult, TFeatureResult, TStepResult, THaibunEvent } from "../../domains/protocol.js";
import { setStepperWorldsAndDomains } from "../../domains/util.js";
import { constructorName } from "../../domains/constructor-name.js";
import { proveStep } from "./step-dispatch.js";
import { openRunRegistry, type StepRegistry } from "../../steps/pipelines/step-registry.js";
import { featureAsData } from "../../domains/features.js";
import { FeatureVariables } from "./feature-variables.js";
import { FACT_LABEL, type TDomainDefinition } from "../../domains/resources.js";
import { Representations, type TRepresentation } from "../../records/domains/representations.js";
import { actorResolversOf, assertActorResolvers, augmentedDomains, type TStepperAugment, type TStepperResolvers } from "../../steps/derivations/augmented-domains.js";
import { registerDomains, registerStepperNames } from "../../domains/domains.js";
import { doStepperCycle, doStepperCycleSync } from "../../steps/pipelines/stepper-cycles.js";
import {
	calculateShouldClose,
	actualityFailure,
	everyUntested,
	featureEnd,
	reachedWaypoints,
	untestedBeneath,
	scenarioDigest,
	scenarioEndDigest,
	staysAfterActuality,
} from "../derivations/actuality-end.js";
import { declaredPathOf } from "./waypoint-cycles.js";
import { actualityEvent, featureEvent, scenarioEvent } from "../derivations/lifecycle-events.js";
import { statedSecrets } from "../../steps/derivations/stated-secrets.js";
import { moveActuality } from "./move-actuality.js";
import { actualityDigest, digestFields } from "../../domains/digest.js";
import { SERVING } from "../../domains/serving.js";
import { FeatureEffects, type TWriters } from "./feature-effects.js";
import { FeatureSchedule } from "./feature-schedule.js";
import { endedTrace } from "../domains/feature-trace.js";

/**
 * Releases the payloads of a finished feature's passing steps. A reader reads a passing step's products and artifact while
 * its feature executes. The caller that receives the feature's result reads them too. A reader doesn't
 * read them after actuality starts another feature. Holding them would hold every graph slice, response body and rendered
 * document that actuality produces. Over many features the process then exhausts the heap and exits without reporting a
 * failure. releasePayload doesn't clear a failed step, because the onFailure cycle and the verdict read it.
 */
export function releasePayloads(featureResult: TFeatureResult): void {
	for (const step of featureResult.stepResults) releasePayload(step);
}

/** Clears a passing step's payload fields. */
function releasePayload(step: TStepResult): void {
	if (!step.ok) return;
	step.products = undefined;
	step.artifact = undefined;
}

/** Clears the facts between features, so a feature doesn't read another feature's facts. The variables remain. */
async function initFeatureRuntime(world: TWorld): Promise<void> {
	await runEngineWrite(() => world.shared.defaultStore().clear(FACT_LABEL));
}

/**
 * Calls attach() on every stepper that implements a transport. A transport is a stepper with `attach` and `detach`
 * methods. The Executor calls this after it opens actuality's registry, so every transport attaches before the first
 * feature executes. This function passes attach() only the registry, so a config that doesn't have a webserver attaches
 * its transports too. An agent config that has a `{remote}` entry and doesn't have a webserver is one such config.
 */
function attachTransportsToRegistry(steppers: AStepper[], registry: StepRegistry): void {
	for (const s of steppers) if ("attach" in s && typeof s.attach === "function" && "detach" in s && typeof s.detach === "function") s.attach(registry);
}

/** A feature's name: the per-feature key of a kireji split, or else its file's basename without its extensions. */
export const featureNameOf = (feature: TResolvedFeature): string => feature.name || basename(feature.path).replace(/\..*$/, "");

/** The path of `feature`'s file from the top of its repository, where `world`'s runtime holds the declared sources and a package holds the
 *  file: what the feature's events state, so a reader of a run names the file without its bases. */
const featureSourcePath = (world: TWorld, feature: TResolvedFeature): string | undefined => declaredPathOf(world, { path: feature.base + feature.path });

/** How a level ends: with `status`, or completed where it passed and failed where it didn't. */
const endWith = (status: TLevelEnd) => ({ stage: "end", status }) as const;
const endOf = (ok: boolean) => endWith(ok ? STATUS.completed : STATUS.failed);

export class Executor {
	/** Executes the features under RUN_AUTHORITY. Every line, cycle and finalizer executes as the instance and holds its authority.
	 *  An outside caller reaches a step only through a transport. The transport passes the action the caller names and held
	 *  actions to dispatchStep. */
	static executeFeatures(steppers: AStepper[], world: TWorld, features: TResolvedFeature[]): Promise<TExecutorResult> {
		return runAuthorizedWith(RUN_AUTHORITY, () => Executor.runFeatures(steppers, world, features));
	}

	private static async runFeatures(steppers: AStepper[], world: TWorld, features: TResolvedFeature[]): Promise<TExecutorResult> {
		proverOf(world);
		world.runtime.steppers = steppers;
		const stepRegistry = openRunRegistry(world, steppers);
		// Every transport attaches to actuality's one registry. A remote proxy injects the remote host's steps into the
		// registry. The MCP stepper reads the registry each time it lists or dispatches a step.
		attachTransportsToRegistry(steppers, stepRegistry);

		const onEventHandler = (event: THaibunEvent) => {
			doStepperCycleSync(steppers, "onEvent", event);
		};
		world.eventLogger.subscribe(onEventHandler);

		const continueAfterError = !!world.options[CONTINUE_AFTER_ERROR];
		const schedule = new FeatureSchedule(features, world, continueAfterError);
		// A line's secrets are obscured from the first event, which states every line.
		world.shared.stateSecrets(features.flatMap(({ featureSteps }) => featureSteps.flatMap(statedSecrets)));
		world.eventLogger.emit(
			ResolvedFeaturesArtifact.parse({
				id: `artifact.resolvedFeatures`,
				timestamp: world.clock.now(),
				kind: "artifact",
				artifactType: "resolvedFeatures",
				resolvedFeatures: schedule.planned.map(featureAsData),
				mimetype: MEDIA_TYPE.json,
			}),
		);

		await moveActuality(
			world,
			actualityEvent({ stage: "start" }, world.clock.now(), [...new Set(schedule.planned.map((f) => f.base))].join(", ")),
			digestFields(world.runtime.digest === undefined ? undefined : actualityDigest(world.runtime.digest)),
		);
		await doStepperCycle(steppers, "startActuality", features);
		let okSoFar = true;
		const featureResults: TFeatureResult[] = [];
		let featureNum = 0;
		// What each feature of this actuality wrote under each store key, which each feature's trace states beside a read of the key.
		let writers: TWriters = new Map();

		for (let feature = schedule.next(); feature !== undefined; feature = schedule.next()) {
			featureNum++;
			// What the feature starts from, which it starts from again where it lacked what another feature writes.
			const start = { shared: world.shared, writers: new Map([...writers].map(([key, written]) => [key, new Map(written)])) };
			const featureName = featureNameOf(feature);
			const newWorld = { ...world, tag: { ...world.tag, featureNum, featureName } };
			// The feature's trace starts before its variables are carried and its steppers' start cycles run, so what those write is the
			// feature's own, and its store and each scenario's store record in it what they read and write.
			// U-DECISION: a write of a start cycle, such as a delegation a stepper renews as each feature starts, is the starting feature's.
			const effects = new FeatureEffects(newWorld, feature.path, writers);
			newWorld.runtime.featureEffects = effects;
			// The feature's variables are written by a store of the feature's world, so each names the step that set it within
			// this feature of the actuality.
			newWorld.shared = await FeatureVariables.carrying(newWorld, await world.shared.carried());

			await initFeatureRuntime(newWorld);

			newWorld.shared.observeWith(effects);
			const featureExecutor = new FeatureExecutor(steppers, stepRegistry, newWorld, effects);

			await setStepperWorldsAndDomains(steppers, newWorld);
			await doStepperCycle(steppers, "startFeature", { resolvedFeature: feature, index: featureNum });
			stepRegistry.refresh(steppers, newWorld);
			await doStepperCycle(steppers, "featureStarted", { resolvedFeature: feature, index: featureNum });
			world.eventLogger.info(`feature ${featureNum}/${schedule.planned.length}: ${feature.path}${feature.name && feature.name !== featureName ? ` [${feature.name}]` : ""}`);

			const ended = await featureExecutor.doFeature(feature);
			const lacked = schedule.lacked(feature, ended);
			// C-DECISION: a run that lacked what another feature writes ends untested, EARL's outcome of a test that wasn't carried out, and states no trace, so no later run reads it as evidence.
			const featureResult =
				lacked === undefined
					? ended
					: {
							...ended,
							ok: true,
							trace: undefined,
							untested: { line: world.runtime.stepResults.at(-1)?.in ?? feature.path, why: `it read what ${lacked} writes before ${lacked} ran` },
						};
			// The next feature starts from the records this feature's store holds.
			world.shared = newWorld.shared;
			const thisFeatureOK = featureResult.ok;
			if (!thisFeatureOK) {
				const failedStep = featureResult.steps.failed;
				await doStepperCycle(steppers, "onFailure", { featureResult, failedStep });
			}
			await moveActuality(
				world,
				featureEvent(
					featureNum,
					{
						path: feature.path,
						name: featureName,
						sourcePath: featureSourcePath(world, feature),
						cause: world.runtime.featureCauses?.[feature.path],
						trace: endedTrace(featureResult.trace, world.runtime.featureSources?.[feature.path]),
						untested: featureResult.untested,
					},
					endWith(featureEnd(featureResult)),
					world.clock.now(),
				),
			);
			const ending: Omit<TEndFeature, "shouldClose" | "isLast"> = { featurePath: feature.path, okSoFar: okSoFar && thisFeatureOK, continueAfterError, thisFeatureOK };
			if (lacked !== undefined) {
				[world.shared, writers] = [start.shared, start.writers];
				schedule.again(feature, ended, lacked);
				await doStepperCycle(steppers, "endFeature", <TEndFeature>{ ...ending, shouldClose: true, isLast: false });
				continue;
			}
			okSoFar = ending.okSoFar;
			// The feature that finished keeps its payloads for the caller that receives this result. The previous feature's
			// payloads don't have a reader, so releasePayloads clears its passing steps' payloads.
			const previous = featureResults[featureResults.length - 1];
			if (previous) releasePayloads(previous);
			featureResults.push(featureResult);

			const { isLast, continues } = schedule.end(feature, featureResult);
			const shouldClose = calculateShouldClose({ thisFeatureOK, isLast, continueAfterError: continues, stay: world.options[STAY] });
			await doStepperCycle(steppers, "endFeature", <TEndFeature>{ ...ending, shouldClose, isLast });
		}

		// HAIBUN_STAY keeps the process serving requests after executeFeatures returns. An instance that stays after its features
		// passed is marked serving before actuality's end is reported, so a caller that reads the end reads it as serving.
		// An actuality whose every feature is untested didn't check its features, so it fails rather than passing silently.
		const ok = okSoFar && !everyUntested(featureResults);
		const stays = staysAfterActuality(world.options[STAY], ok);
		world.runtime[SERVING] = stays && ok;
		await moveActuality(world, actualityEvent(endOf(ok), world.clock.now()));
		const failure = ok ? undefined : actualityFailure(featureResults);
		const results: TExecutorResult = { ok, featureResults, actuality: world.runtime.actuality.state.get(), tag: world.tag, shared: world.shared, steppers, failure };

		// Unsubscribing would stop routing events to consumers while the server emits them, so the handler stays subscribed while actuality stays.
		await doStepperCycle(steppers, "endActuality", <TEndActuality>{ ...results, stays });
		if (!stays) world.eventLogger.unsubscribe(onEventHandler);
		return results;
	}
}

export class FeatureExecutor {
	constructor(
		private steppers: AStepper[],
		private registry: StepRegistry,
		private world: TWorld,
		private effects: FeatureEffects,
	) {}

	/** Executes a feature's steps. The feature starts here and its caller ends it, after the feature's failure cycle. */
	async doFeature(feature: TResolvedFeature): Promise<TFeatureResult> {
		const world = this.world;
		const { featureNum } = world.tag;
		let ok = true;
		world.runtime.stepResults = [];
		world.runtime.steps = { count: 0 };
		world.runtime.seqPaths = new Map<string, number>();
		world.runtime.currentFeaturePath = feature.base + feature.path;
		const { effects } = this;
		await moveActuality(
			world,
			featureEvent(featureNum, { path: feature.path, name: featureNameOf(feature), sourcePath: featureSourcePath(world, feature) }, { stage: "start" }, world.clock.now()),
		);

		// The scenario a step is in, and the lines that start one, as linePlaces states them. A feature heading after a scenario starts
		// its scenario from the variables the feature's steps before its first scenario left.
		const places = linePlaces(feature.featureSteps);
		let running: { ordinal: number; name: string; at: number } | undefined;
		let ordinal = 0;
		let baseVars = new FeatureVariables(world);
		const pending: string[] = [];
		let untested: TFeatureResult["untested"];
		/** A line as its record states it, with each secret obscured. */
		const recorded = (line: string): string => world.shared.obscured(line);
		/** Ends the running scenario as `ended`: its event, then the cycle that closes what its steppers opened for it. */
		const endScenario = async (ended: TLevelEnd): Promise<void> => {
			if (running === undefined) throw new Error(`the feature ${feature.path} tried to end a scenario when none had started. Only a scenario heading starts a scenario.`);
			// The scenario's level states the verdicts of the waypoints it reached beside its lines, so a later run reads it as changed where one differs.
			const reached = reachedWaypoints(world.runtime.stepResults, [world.tag.hostId, featureNum, running.ordinal]);
			const event = scenarioEvent(featureNum, running.ordinal, running.name, endWith(ended), world.clock.now());
			await moveActuality(world, event, digestFields(scenarioEndDigest(feature.featureSteps, running.at, recorded, reached)));
			running = undefined;
			await doStepperCycle(this.steppers, "endScenario", undefined);
		};

		for (const [at, step] of feature.featureSteps.entries()) {
			const { actionName } = step.action;
			const { scenario, starts } = itemAt(places, at);
			// A pending scenario doesn't start a level. Its heading ends the running scenario, takes the next ordinal and runs as a step.
			if (starts === SCENARIO_STARTS.pending) {
				if (running) await endScenario(STATUS.completed);
				if (ordinal === 0) baseVars = await FeatureVariables.carrying(world, await world.shared.carried());
				ordinal = scenario;
				pending.push(titleOf(step.action));
			}
			if (starts === SCENARIO_STARTS.running) {
				if (running) await endScenario(STATUS.completed);
				// The steps before the first scenario end where it starts: every scenario, and the next feature, starts from
				// what they left. Taken here once rather than after each of them, since a copy of the variables after every
				// step grows with the steps a long background has run.
				if (ordinal === 0) baseVars = await FeatureVariables.carrying(world, await world.shared.carried());
				else if (actionName === FEATURE_START) world.shared = await FeatureVariables.carrying(world, await baseVars.carried());
				ordinal = scenario;
				running = { ordinal, name: titleOf(step.action), at };
				const started = scenarioEvent(featureNum, running.ordinal, running.name, { stage: "start" }, world.clock.now());
				await moveActuality(world, started, digestFields(scenarioDigest(feature.featureSteps, at, recorded)));
				await doStepperCycle(this.steppers, "startScenario", { scopedVars: await FeatureVariables.carrying(world, await world.shared.carried()) });
			}

			const augmentedStep = { ...step, seqPath: lineSeqPath(world.tag.hostId, featureNum, ordinal, step.seqPath) };

			const result = await proveStep({ registry: this.registry, world, steppers: this.steppers }, augmentedStep);
			// A line that is unknown for a cause outside the actuality, a service that doesn't respond or a required task that isn't completed,
			// leaves the feature open: it stops, untested. Any other unknown, such as an exception or a wayfare that failed, fails it.
			if (!result.ok && untestedBeneath(result, augmentedStep.seqPath, world.runtime.stepResults)) untested = { line: result.in, why: result.errorMessage };
			ok = ok && (result.ok || untested !== undefined);
			if (!result.ok) break;

			const stepDelay = world.options[STEP_DELAY];
			if (stepDelay) await world.clock.wait(stepDelay);
		}

		const digest = world.runtime.digest;
		const result: TFeatureResult = {
			path: feature.path,
			ok,
			steps: world.runtime.steps,
			stepResults: world.runtime.stepResults,
			pending,
			...(untested === undefined ? {} : { untested }),
			...(digest === undefined ? {} : { trace: effects.trace(this.steppers.map(constructorName), digest) }),
		};
		if (running) await endScenario(featureEnd(result));
		return result;
	}
}

export const addStepperConcerns = (world: TWorld, steppers: AStepper[]) => {
	const allDomains: TDomainDefinition[] = [];
	const augments: TStepperAugment[] = [];
	const resolving: TStepperResolvers[] = [];
	const representing: TRepresentation[] = [];
	for (const stepper of steppers) {
		const concerns = concernsOf(stepper);
		const name = constructorName(stepper);
		if (concerns.domains) {
			for (const domain of concerns.domains) {
				allDomains.push({ ...domain, stepperName: domain.stepperName ?? name });
			}
		}
		if (concerns.augment) augments.push({ stepperName: name, augment: concerns.augment });
		if (concerns.representations) representing.push(...concerns.representations);
		if (concerns.actorResolvers) resolving.push({ stepperName: name, resolvers: concerns.actorResolvers });
	}
	const resolvers = actorResolversOf(resolving);
	const augmented = augmentedDomains(allDomains, augments);
	assertActorResolvers(augmented, Object.keys(resolvers));
	world.runtime.actorResolvers = resolvers;
	world.runtime.representations = new Representations(representing);
	registerStepperNames(
		world,
		steppers.map((stepper) => constructorName(stepper)),
	);
	registerDomains(world, [augmented]);
};
