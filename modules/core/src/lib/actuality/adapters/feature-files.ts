/**
 * The feature files of a set of bases: each base's `features` and `backgrounds` directories, read from a file system. A
 * kireji file is imported and converted, and each of its top-level keys is a feature of its own. A base that names a file
 * is one feature, whatever its extension, so a document whose lowercase lines are steps runs as written.
 */
import nodeFS from "fs";
import path from "path";
import { BACKGROUNDS_DIR, FEATURES_DIR, type TFeature, type TFeaturesBackgrounds } from "../domains/actuality.js";
import type { TBase } from "../domains/world.js";
import { BASE_WITHOUT_FEATURES, type TFeatureSource } from "../ports.js";
import { KIREJI_FEATURE_EXTENSION, withName } from "../../domains/features.js";
import { Refused } from "../../domains/util.js";
import type { TFileSystem } from "../../adapters/workspace-lib.js";
import type { TActionExecutor } from "../../../kireji/derivations/withAction.js";
import { type TRunPolicyConfig, type TDirFilter, featureMatchesFilter } from "../../../run-policy/domains/run-policy.js";

// A kireji feature: steps are either TActionExecutor functions or plain prose strings.
type TkirejiFeature = { [key: string]: (TActionExecutor<string> | string)[] };

type TBddWithLineMap = {
	content: string;
	lineMap: Map<number, number>; // bddLineNumber (1-indexed) -> stepIndex (0-indexed in source array)
};

/**
 * Convert a kireji feature object into a BDD-formatted string, executing functional steps to
 * obtain their GWTA and mapping each output line to its source step index.
 */
export const toBdd = (feature: TkirejiFeature): TBddWithLineMap => {
	let bddString = "";
	const lineMap = new Map<number, number>();
	let currentLine = 1; // 1-indexed line number in output

	for (const [featureName, steps] of Object.entries(feature)) {
		bddString += `Feature: ${featureName}\n`;
		currentLine++; // Feature line doesn't map to a step

		for (const [stepIdx, step] of steps.entries()) {
			// Handle both function executors and plain prose strings
			if (typeof step === "string") {
				bddString += `  ${step}\n`;
			} else {
				const { gwta } = step();
				bddString += `  ${gwta}\n`;
			}
			lineMap.set(currentLine, stepIdx);
			currentLine++;
		}
	}

	return { content: bddString, lineMap };
};

/** The kind of a background, and the directory of a base that holds them. */
const BACKGROUND_KIND = { kind: "background", plural: BACKGROUNDS_DIR } as const;

/** The feature source that reads a file system. */
export const featureFiles = (fs: TFileSystem): TFeatureSource => ({
	collect: (bases, featureFilter, policyConfig) => getFeaturesAndBackgrounds(bases, featureFilter, policyConfig, fs),
	backgrounds: async (bases, policyConfig) => {
		const { kind, plural } = BACKGROUND_KIND;
		const held = bases.map((base) => path.resolve(base)).filter((base) => fs.existsSync(`${base}/${plural}`));
		return (await Promise.all(held.map((base) => recurse(base, `/${plural}`, kind, [], policyConfig, fs)))).flat();
	},
});

/** The feature source that reads this process's file system. */
export const nodeFeatureFiles: TFeatureSource = featureFiles(nodeFS);

async function getFeaturesAndBackgrounds(
	bases: TBase,
	featureFilter: string[] | undefined,
	policyConfig: TRunPolicyConfig | undefined,
	fs: TFileSystem,
): Promise<TFeaturesBackgrounds> {
	const ret: TFeaturesBackgrounds = { features: [], backgrounds: [] };
	for (const abase of bases) {
		if (fs.existsSync(abase) && !fs.statSync(abase).isDirectory()) {
			if (shouldProcess(abase, undefined, featureFilter)) ret.features.push(withName(path.dirname(abase), `/${path.basename(abase)}`, String(fs.readFileSync(abase, "utf-8"))));
			continue;
		}
		// Only filter features, not backgrounds - backgrounds should always be loaded
		const ff: Record<string, string[] | undefined> = { feature: featureFilter, background: [] };

		const rawFeaturesAndBackgrounds: TFeaturesBackgrounds = { features: [], backgrounds: [] };
		const KIND_KEYS = [{ kind: "feature", plural: FEATURES_DIR }, BACKGROUND_KIND] as const;
		for (const { kind, plural } of KIND_KEYS) {
			const checkPath = `${abase}/${plural}`;
			if (fs.existsSync(checkPath)) {
				const more = await recurse(abase, `/${plural}`, kind, ff[kind], policyConfig, fs);
				rawFeaturesAndBackgrounds[plural] = rawFeaturesAndBackgrounds[plural].concat(more);
			}
		}
		if (rawFeaturesAndBackgrounds.features.length < 1 && rawFeaturesAndBackgrounds.backgrounds.length < 1) {
			throw new Refused(baseWithoutFeaturesRefusal(abase, featureFilter));
		}
		ret.features = ret.features.concat(rawFeaturesAndBackgrounds.features);
		ret.backgrounds = ret.backgrounds.concat(rawFeaturesAndBackgrounds.backgrounds);
	}
	if (ret.features.length < 1) {
		throw new Refused(noFeatureRefusal(bases, featureFilter));
	}
	return ret;
}

/** The filters of a run where they narrow its features, and empty where a run states only empty filters or states them as undefined, since an empty filter takes every feature. */
const activeFilters = (featureFilter: string[] | undefined): string[] => (featureFilter === undefined || featureFilter.every((f) => f === "") ? [] : featureFilter);

/** Where a filter narrows a run's features, the clause that names it, so a base whose features it doesn't match doesn't read as empty. */
const matching = (featureFilter: string[] | undefined): string => {
	const filters = activeFilters(featureFilter);
	return filters.length === 0 ? "" : ` that matches ${filters.map((f) => `"${f}"`).join(" or ")}`;
};

/** The refusal of bases that hold no feature a filter takes. */
export const noFeatureRefusal = (bases: TBase, featureFilter: string[] | undefined): string =>
	`"${bases.map((base) => path.resolve(base)).join(", ")}" doesn't hold a feature${matching(featureFilter)}`;

/** The refusal of a base that holds neither a feature nor a background a filter takes. */
export const baseWithoutFeaturesRefusal = (base: string, featureFilter: string[] | undefined): string =>
	`"${path.resolve(base)}" ${BASE_WITHOUT_FEATURES}${matching(featureFilter)}`;

/** The name a kireji module exports for the directory it is in. */
const KIREJI_EXPORT = { backgrounds: "backgrounds", features: "features" } as const;

/** The name a kireji module exports for the other directory, which a module in one directory must not export. */
const otherExport = (exportName: string): string => (exportName === KIREJI_EXPORT.backgrounds ? KIREJI_EXPORT.features : KIREJI_EXPORT.backgrounds);

/** The refusal of a kireji module in a directory that doesn't export that directory's name, saying whether it exports the other one. */
export const kirejiExportRefusal = (file: string, exportName: string, exportsOther: boolean): string => {
	const found = exportsOther ? `it exports '${otherExport(exportName)}', which names the other directory` : "it exports neither";
	return `.feature.ts file ${file} in a ${exportName} directory must export '${exportName}': ${found}`;
};

async function recurse(
	base: string,
	dir: string,
	type: string,
	featureFilter: string[] | undefined,
	policyConfig: TRunPolicyConfig | undefined,
	fs: TFileSystem,
): Promise<TFeature[]> {
	const files = fs.readdirSync(`${base}${dir}`);
	let all: TFeature[] = [];
	for (const file of files) {
		const at = `${dir}/${file}`;
		const here = `${base}${at}`;
		if (fs.statSync(here).isDirectory()) {
			all = all.concat(await recurse(base, at, type, featureFilter, policyConfig, fs));
		} else if (shouldProcess(here, type, featureFilter, policyConfig?.dirFilters ? { dir, dirFilters: policyConfig.dirFilters } : undefined)) {
			if (here.endsWith(KIREJI_FEATURE_EXTENSION)) {
				const module = await import(path.resolve(here));
				type TKirejiContent = Parameters<typeof toBdd>[0];
				const exportName = type === "background" ? KIREJI_EXPORT.backgrounds : KIREJI_EXPORT.features;
				const kirejiContent: TKirejiContent | undefined = module[exportName];
				if (!kirejiContent) {
					throw new Refused(kirejiExportRefusal(here, exportName, Boolean(module[otherExport(exportName)])));
				}

				// Each top-level key in a kireji export is a separate Feature with its own
				// lifecycle (startFeature/endFeature fire per key). Backgrounds stay merged
				// into one TFeature since they're meant to be inlined into other features.
				if (type === "background") {
					const bddResult = toBdd(kirejiContent);
					all.push(withName(base, at, bddResult.content, bddResult.lineMap));
				} else {
					for (const [featureName, steps] of Object.entries(kirejiContent)) {
						const single: TKirejiContent = { [featureName]: steps };
						const bddResult = toBdd(single);
						all.push(withName(base, at, bddResult.content, bddResult.lineMap, featureName));
					}
				}
			} else {
				const contents = fs.readFileSync(here, "utf-8");
				all.push(withName(base, at, contents));
			}
		}
	}
	return all;
}

export function shouldProcess(file: string, type: undefined | string, featureFilter: string[] | undefined, filtered?: { dir: string; dirFilters: TDirFilter[] }) {
	const iskireji = file.endsWith(KIREJI_FEATURE_EXTENSION);
	// For kireji files, always process regardless of type
	// For .feature files, check if type matches or is undefined
	// Note: both 'feature' and 'background' types use .feature extension
	const isType = iskireji || !type || file.endsWith(`.${type}`) || (type === "background" && file.endsWith(".feature"));
	const filters = activeFilters(featureFilter);
	const matchesFilter = filters.length === 0 || filters.some((f) => file.replace(/\/.*?\/([^.*?/])/, "$1").match(f));

	if (!isType || !matchesFilter) return false;

	// When --run-policy is active, apply prefix-based access filtering (features only, not backgrounds)
	if (filtered && type === "feature") {
		const { dir, dirFilters } = filtered;
		// Extract relative path from features root (e.g. "/features/smoke/r_health.feature" → "/smoke/r_health.feature")
		const featuresIdx = dir.indexOf("/features");
		const relativePath = featuresIdx >= 0 ? dir.substring(featuresIdx + "/features".length) : dir;
		const filename = file.split("/").pop() || file;
		const fullRelative = `${relativePath}/${filename}`;
		return featureMatchesFilter(fullRelative, dirFilters);
	}

	return true;
}
