import { MEDIA_TYPE } from "../lib/domains/media-types.js";
import { resolve } from "path";

import type { TWorld } from "../lib/actuality/domains/world.js";
import { OK, Origin, isPendingScenario } from "../lib/domains/protocol.js";
import { PROCESS_GRANT, IHasCycles, IHasOptions, AStepper, TFeatureStep, IStepperCycles, TStartFeature, SCENARIO_HEADING, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOK, commandOrError, getStepperOption, type TCommand } from "../lib/domains/util.js";
import { narratedAudio } from "./pipelines/narration.js";
import { hostSpeech } from "./root.js";
import type { TRenderedAudioMap } from "./ports.js";
import { captureLocator } from "../lib/domains/capture-locator.js";
import { SpeechArtifact, VideoArtifact } from "../lib/domains/protocol.js";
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
			const world = narrator.getWorld();
			const path = captureLocator(world.options, world.tag);
			const artifact = VideoArtifact.parse({ id: `narrator.video`, timestamp: Date.now(), kind: "artifact", artifactType: "video", path, mimetype: MEDIA_TYPE.webm });
			narrator.getWorld().eventLogger.emit(artifact);
		}
	},
});

class Narrator extends AStepper implements IHasOptions, IHasCycles {
	/** It starts a child process: the speech and screen capture it starts. */
	processGrants = [PROCESS_GRANT.childProcess];
	description = "Text-to-speech narration and screen capture for demos";

	renderedAudio: TRenderedAudioMap = {};
	readonly speech = hostSpeech();
	options = {
		CAPTURE_START: {
			desc: 'The command that starts screen capture, a JSON array of its executable and arguments, such as ["/app/capture-start.sh"]',
			parse: commandOrError,
			required: false,
		},
		CAPTURE_STOP: {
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
		this.captureStart = getStepperOption(this, "CAPTURE_START", world.moduleOptions) as TCommand | undefined;
		this.captureStop = getStepperOption(this, "CAPTURE_STOP", world.moduleOptions) as TCommand | undefined;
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
				description: "Plays the rendered narration of the prose line and emits a speech artifact.",
				precludes: [`Haibun.prose`],
				action: async (_args, featureStep) => this.maybeSay(featureStep),
			},
			feature: {
				precludes: [`Haibun.feature`],
				gwta: `Feature: {feature: ${DOMAIN_TITLE}}`,
				description: "Sets the variable feature to the feature's title and narrates the line.",
				// The title is held as a variable and the narration as an artifact event, outside the store's records.
				contract: { changes: [] },
				action: async ({ feature }, featureStep) => this.rememberAndSay("feature", feature, featureStep),
			},
			scenario: {
				precludes: [`Haibun.scenario`],
				gwta: SCENARIO_HEADING,
				description: "Sets the variable scenario to the scenario's title and narrates the line, and passes where the heading is pending.",
				contract: { changes: [] },
				action: async ({ scenario }, featureStep) => (isPendingScenario(featureStep.in) ? OK : this.rememberAndSay("scenario", scenario, featureStep)),
			},
		},
		OUTSIDE_ACTION.control,
	);

	async maybeSay(featureStep: TFeatureStep) {
		const transcript = featureStep.in;
		const world = this.getWorld();
		const dir = captureLocator(world.options, world.tag);
		const { path, durationS } = this.speech.copy(dir, this.renderedAudio, transcript);
		const runtimePath = resolve(dir);

		try {
			const audioFullPath = `${runtimePath}/${path}`;
			await this.speech.play(audioFullPath);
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
			path,
			mimetype: MEDIA_TYPE.mpeg,
			transcript,
			durationS,
		});
		this.getWorld().eventLogger.emit(artifact);
		return actionOK();
	}
}

export default Narrator;
