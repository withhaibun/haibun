/** A feature's narration: the audio of each line the narrator speaks, its prose and its feature and scenario headings. */
import { isPendingScenario, type TResolvedFeature } from "../../lib/steps/domains/stepper.js";
import { HEADINGS } from "../../lib/domains/protocol.js";
import type { TRenderedAudioMap, TSpeech } from "../ports.js";

/** The audio of each line of `feature` that the narrator speaks: its prose, and each heading but a pending scenario's. */
export function narratedAudio(speech: TSpeech, feature: TResolvedFeature): Promise<TRenderedAudioMap> {
	const spoken = feature.featureSteps.filter((step) => step.action.step.prose || (HEADINGS.includes(step.action.actionName) && !isPendingScenario(step.action)));
	return speech.rendered(new Set(spoken.map((step) => step.in)));
}
