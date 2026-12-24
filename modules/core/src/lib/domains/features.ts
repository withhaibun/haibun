import { itemAt } from "./item-at.js";
import { TExpandedFeature, TExpandedLine, TFeature, TFeatures } from "../actuality/domains/actuality.js";
import type { TResolvedFeature } from "../steps/domains/stepper.js";
import { backgroundNamesSchema } from "./domains.js";
import { BACKGROUNDS_HEADING_LINE } from "./feature-headings.js";

/** The extension of a feature written in TypeScript as kireji steps. */
export const KIREJI_FEATURE_EXTENSION = ".feature.ts";
/** The extension of a feature written as prose. */
export const PROSE_FEATURE_EXTENSION = ".feature";
/** Whether a path names a feature or a background, which a run reads from its bases. */
export const isFeaturePath = (path: string): boolean => path.endsWith(PROSE_FEATURE_EXTENSION) || path.endsWith(KIREJI_FEATURE_EXTENSION);

/** A resolved feature as data: each step's action names its stepper and step and holds its values, without the step's
 *  definition, which holds functions and schemas, and without the steps its statements parse to, whose actions hold their own. A
 *  recursive schema a step has parsed with holds a reference cycle, so a feature written with its definitions fails to serialize once
 *  a run has used that schema. */
export function featureAsData({ featureSteps, ...feature }: TResolvedFeature) {
	return { ...feature, featureSteps: featureSteps.map(({ action: { step: _definition, ...action }, statements: _statements, ...featureStep }) => ({ ...featureStep, action })) };
}

export async function expand({ features, backgrounds }: { features: TFeatures; backgrounds: TFeatures }): Promise<TExpandedFeature[]> {
	const expandedFeatures = await expandFeatures(features, backgrounds);
	return expandedFeatures;
}
// Expand backgrounds by prepending 'upper' features to 'lower' features
// biome-ignore lint/suspicious/useAwait: it's nice to be able to .catch this inline
export async function expandFeatures(features: TFeature[], backgrounds: TFeature[]): Promise<TExpandedFeature[]> {
	const expandeds: TExpandedFeature[] = [];

	for (const feature of features) {
		const expanded = expandIncluded(feature as TFeature, backgrounds);
		const ex: TExpandedFeature = { path: feature.path, base: feature.base, name: feature.name, expanded };
		expandeds.push(ex);
	}

	return Promise.resolve(expandeds);
}

/** The lines of `feature`, with each line that names backgrounds replaced by the lines of the backgrounds it names. */
function expandIncluded(feature: TFeature, backgrounds: TFeatures): TExpandedLine[] {
	return featureSplit(feature.content).flatMap((line, i) => {
		const names = BACKGROUNDS_HEADING_LINE.exec(line)?.[1];
		return names === undefined ? [{ line, lineNumber: i + 1, feature }] : linesOfBackgrounds(names, backgrounds);
	});
}

/** The refusal of a background that names no single feature among `backgrounds`, the features' paths the refusal lists. */
export const singleFeatureRefusal = (name: string, backgrounds: TFeatures): string => `can't find single "${name}.feature" from ${backgrounds.map((b) => b.path).join(", ")}`;

/** The lines of the backgrounds that `names` names, as a line's text or a list, each with its own source. Throws where a name doesn't name one background. */
export function linesOfBackgrounds(names: unknown, backgrounds: TFeatures): TExpandedLine[] {
	const includes = backgroundNamesSchema.parse(names);
	const ret: TExpandedLine[] = [];
	for (const l of includes) {
		const [origin, ...others] = findFeatures(l, backgrounds);
		if (!origin || others.length > 0) {
			throw Error(singleFeatureRefusal(l, backgrounds));
		}
		for (const [i, bgLine] of featureSplit(origin.content).entries()) {
			const bddLineNumber = i + 1;
			// For kireji files, translate BDD line number to step index (+1 for 1-indexed lines)
			// This gives an approximate TypeScript line number
			let lineNumber = bddLineNumber;
			if (origin.kirejiLineMap) {
				const stepIndex = origin.kirejiLineMap.get(bddLineNumber);
				if (stepIndex !== undefined) {
					// Use step index + offset as approximate line (kireji steps often start around line 5-10)
					lineNumber = stepIndex + 5; // Approximate offset for imports/exports in .feature.ts
				}
			}
			ret.push({ line: bgLine, lineNumber, feature: origin });
		}
	}
	return ret;
}

/** The features or backgrounds of `backgrounds` named `name`, in a .feature or a .feature.ts file. */
export function findFeatures(name: string, backgrounds: TFeatures): TFeatures {
	return backgrounds.filter((f) => f.path.endsWith(`/${name}${PROSE_FEATURE_EXTENSION}`) || f.path.endsWith(`/${name}${KIREJI_FEATURE_EXTENSION}`));
}

export const featureSplit = (content: string) => content.split("\n").map((a) => a.trim());

export function withName(base: string, path: string, content: string, kirejiLineMap?: Map<number, number>, featureName?: string) {
	const s = path.split(".");
	const name = featureName ?? itemAt(s, 0);
	return { path, base, name, content, kirejiLineMap };
}
