import { OPTION_CATEGORY } from "../lib/domains/base-options.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";
import { resolve } from "path";

import type { TWorld } from "../lib/actuality/domains/world.js";
import { OK, Origin } from "../lib/domains/protocol.js";
import {
	PROCESS_GRANT,
	IHasCycles,
	IHasOptions,
	AStepper,
	TFeatureStep,
	IStepperCycles,
	TStartFeature,
	SCENARIO_HEADING,
	isPendingScenario,
	declareSteps,
	keepsNothing,
} from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOK, commandOrError, getStepperOption, stringOrError, type TCommand } from "../lib/domains/util.js";
import { narratedAudio } from "./pipelines/narration.js";
import { hostSpeech } from "./root.js";
import { SPEECH_DIR_OPTION } from "./domains/speech.js";
import type { TRenderedAudioMap } from "./ports.js";
import { artifactPathOf, captureLocator } from "../lib/domains/capture-locator.js";
import { SpeechArtifact } from "../lib/domains/protocol.js";
import { DOMAIN_TITLE } from "../lib/domains/domains.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

/** How long the capture holds the feature's last frame before its stop command runs. */
const CAPTURE_TAIL_MS = 2000;

const cycles = (narrator: Narrator): IStepperCycles => ({
	getConcerns: () => ({ phrases: { feature: "Feature", scenario: "Scenario" } }),
	async startFeature({ resolvedFeature }: TStartFeature) {
		narrator.renderedAudio = await narratedAudio(narrator.speech, resolvedFeature);
		if (narrator.captureStart) {
			narrator.speech.spawn(narrator.captureStart);
		}
	},
	async endFeature() {
		if (narrator.captureStop) {
			await narrator.speech.pause(CAPTURE_TAIL_MS);
			narrator.speech.exec(narrator.captureStop, false);
		}
	},
});

class Narrator extends AStepper implements IHasOptions, IHasCycles {
	/** It starts child processes, the playback and the screen capture, and its speech model loads a native addon. */
	processGrants = [PROCESS_GRANT.childProcess, PROCESS_GRANT.addons];
	description = "Text-to-speech narration and screen capture for demos";

	renderedAudio: TRenderedAudioMap = {};
	speech = hostSpeech(undefined);
	options = {
		[SPEECH_DIR_OPTION]: {
			base: OPTION_CATEGORY.state,
			desc: "The folder that holds the speech model and its package, as `npx -p @haibun/utils fetch-speech <folder>` fills it. A narration reads both from it and fetches neither",
			parse: stringOrError,
			keeps: keepsNothing,
			required: false,
		},
		CAPTURE_START: {
			base: OPTION_CATEGORY.run,
			desc: 'The command that starts screen capture, a JSON array of its executable and arguments, such as ["/app/capture-start.sh"]',
			parse: commandOrError,
			required: false,
		},
		CAPTURE_STOP: {
			base: OPTION_CATEGORY.run,
			desc: 'The command that stops screen capture, a JSON array of its executable and arguments, such as ["/app/capture-stop.sh"]',
			parse: commandOrError,
			required: false,
		},
	};

	cycles = cycles(this);
	steppers: AStepper[] = [];
	captureStart: TCommand | undefined;
	captureStop: TCommand | undefined;

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.speech = hostSpeech(getStepperOption(this, SPEECH_DIR_OPTION, world));
		this.captureStart = getStepperOption(this, "CAPTURE_START", world) as TCommand | undefined;
		this.captureStop = getStepperOption(this, "CAPTURE_STOP", world) as TCommand | undefined;
	}

	private async rememberAndSay(key: string, value: string, featureStep: TFeatureStep) {
		await this.getWorld().shared.set(
			{ term: key, value, domain: "string", origin: Origin.defined },
			{ in: featureStep.in, seq: featureStep.seqPath, when: `${featureStep.action.stepperName}.${featureStep.action.actionName}` },
		);
		return this.maybeSay(featureStep);
	}

	steps = declareSteps(
		{
			prose: {
				prose: true,
				unique: true,
				description: "Plays the rendered narration of the prose line and emits a speech artifact.",
				action: async (_args, featureStep) => this.maybeSay(featureStep),
			},
			feature: {
				unique: true,
				gwta: `Feature: {feature: ${DOMAIN_TITLE}}`,
				description: "Sets the variable feature to the feature's title and narrates the line.",
				// The title is held as a variable and the narration as an artifact event, outside the store's records.
				contract: { changes: [] },
				action: async ({ feature }, featureStep) => this.rememberAndSay("feature", feature, featureStep),
			},
			scenario: {
				unique: true,
				gwta: SCENARIO_HEADING,
				description: "Sets the variable scenario to the scenario's title and narrates the line, and passes where the heading is pending.",
				contract: { changes: [] },
				action: async ({ scenario }, featureStep) => (isPendingScenario(featureStep.action) ? OK : this.rememberAndSay("scenario", scenario, featureStep)),
			},
		},
		OUTSIDE_ACTION.control,
	);

	async maybeSay(featureStep: TFeatureStep) {
		const transcript = featureStep.in;
		const world = this.getWorld();
		const dir = captureLocator(world.options, world.tag);
		const { path, durationS } = this.speech.copy(dir, this.renderedAudio, transcript);
		const audio = resolve(dir, path);

		try {
			await this.speech.play(audio);
		} catch (error: unknown) {
			const e = error as { message: string; stderr?: unknown };
			const stderr = e.stderr ? String(e.stderr) : "";
			return actionNotOK(`Error playing audio: ${e.message}\nOutput: ${stderr}`);
		}

		const artifact = SpeechArtifact.parse({
			id: `narrator.speech`,
			timestamp: Date.now(),
			kind: "artifact",
			artifactType: "speech",
			path: artifactPathOf(world.options, audio),
			mimetype: MEDIA_TYPE.mpeg,
			transcript,
			durationS,
		});
		this.getWorld().eventLogger.emit(artifact);
		return actionOK();
	}
}

export default Narrator;
