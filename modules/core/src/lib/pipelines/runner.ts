import type { TWorld } from "../actuality/domains/world.js";
import { TExecutorResult } from "../domains/protocol.js";
import { AStepper, StepperKinds, CStepper, type TProcessGrant } from "../steps/domains/stepper.js";
import { expand } from "../domains/features.js";
import { createSteppers, optionsByName, setStepperWorldsAndDomains } from "../domains/util.js";
import type { TExpandedFeature, TFeaturesBackgrounds } from "../actuality/domains/actuality.js";
import { reachedGrants, runGrants } from "../actuality/pipelines/process-grants.js";
import { Executor, addStepperConcerns } from "../actuality/pipelines/executor.js";
import { Resolver } from "../actuality/pipelines/resolver.js";
import { EXECUTE_PHASE } from "../actuality/derivations/actuality-end.js";
import { SELECT_PHASE, selectedFeatures } from "../actuality/pipelines/select-features.js";
import { optionSecrets } from "../steps/derivations/setting-secrets.js";
import { PhaseBailError, PhaseRunner } from "../steps/pipelines/phase-runner.js";
import { requireStartableTickers } from "./urakata.js";

export class Runner {
	steppers: AStepper[] = [];
	constructor(private world: TWorld) {}

	async runFeaturesAndBackgrounds(csteppers: CStepper[], featuresBackgrounds: TFeaturesBackgrounds): Promise<TExecutorResult> {
		const phaseRunner = new PhaseRunner(this.world);

		try {
			const expandedFeatures = await this.prepared(phaseRunner, csteppers, featuresBackgrounds);
			const resolver = new Resolver(this.steppers, featuresBackgrounds.backgrounds);
			const resolvedFeatures = await phaseRunner.tryPhase("Resolve", () => resolver.resolveStepsFromFeatures(expandedFeatures));

			const selected = await phaseRunner.tryPhase(SELECT_PHASE, () => selectedFeatures(resolvedFeatures, this.world));

			return await phaseRunner.tryPhase(EXECUTE_PHASE, () => Executor.executeFeatures(this.steppers, this.world, selected));
		} catch (error) {
			if (error instanceof PhaseBailError) {
				return error.result;
			}
			throw error;
		}
	}

	/** Returns the process grants a run of the features needs, as `runGrants` reads them, from the steps each feature reaches as its scope
	 *  holds, without running a step. Throws where a phase fails. */
	async processGrants(csteppers: CStepper[], featuresBackgrounds: TFeaturesBackgrounds): Promise<TProcessGrant[]> {
		const phaseRunner = new PhaseRunner(this.world);
		const expandedFeatures = await this.prepared(phaseRunner, csteppers, featuresBackgrounds);
		const resolver = new Resolver(this.steppers, featuresBackgrounds.backgrounds);
		// Each feature resolves alone and is read before the next, since a waypoint a feature states applies in that feature alone.
		const reached = await phaseRunner.tryPhase("Resolve", async () => {
			const each: ReturnType<typeof reachedGrants>[] = [];
			for (const feature of expandedFeatures) {
				const [resolved] = await resolver.resolveStepsFromFeatures([feature]);
				each.push(reachedGrants(this.steppers, resolved === undefined ? [] : resolved.featureSteps));
			}
			return each;
		});
		return runGrants(this.steppers, reached);
	}

	/** Creates the steppers, sets their worlds, concerns and options, and returns the features expanded with their backgrounds. */
	private async prepared(phaseRunner: PhaseRunner, csteppers: CStepper[], featuresBackgrounds: TFeaturesBackgrounds): Promise<TExpandedFeature[]> {
		this.steppers = await phaseRunner.tryPhase("Steppers", () => createSteppers(csteppers));
		this.world.shared.stateSecrets(optionSecrets(optionsByName(this.steppers), this.world.moduleOptions));
		phaseRunner.steppers = this.steppers;

		await phaseRunner.tryPhase("WorldsAndDomains", () => setStepperWorldsAndDomains(this.steppers, this.world));

		// The Executor reads the domains that addStepperConcerns registers.
		await phaseRunner.tryPhase("Concerns", () => addStepperConcerns(this.world, this.steppers));
		await phaseRunner.tryPhase("Tickers", () => requireStartableTickers(this.steppers, this.world.domains));

		// The phase sets suppressConsole when a monitor stepper is loaded. The event logger doesn't write NDJSON events to the console while suppressConsole is set.
		// The phase doesn't set suppressConsole when ndjsonForced is true, as the NDJSON option and a supervised run set it.
		await phaseRunner.tryPhase("Options", () => {
			if (this.steppers.some((s) => s.kind === StepperKinds.MONITOR) && !this.world.eventLogger.ndjsonForced) {
				this.world.eventLogger.suppressConsole = true;
			}
			// A statement of a call or of code reads runtime.backgrounds where it names a background (`Resolver.within`).
			this.world.runtime.backgrounds = featuresBackgrounds.backgrounds;
		});

		return await phaseRunner.tryPhase("Expand", () => expand(featuresBackgrounds));
	}
}
