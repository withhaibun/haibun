/**
 * Where actuality's captures are: the instance's artifact directory, a feature's directory in it, and the path that names an artifact's file
 * in it, which the artifact's record states and its address holds.
 */
import { join, relative, resolve, sep } from "path";
import type { TBaseOptions } from "../actuality/domains/world.js";
import { isBelow } from "./confine-path.js";
import { CAPTURE } from "./protocol.js";
import { TTag } from "./ttag.js";
import { slugify } from "./util.js";
import { pathSegment, segmentText } from "./web-address.js";

/** The directory that holds what actuality captures, under the working directory. */
export const CAPTURE_ROOT = `./${CAPTURE}`;

type TDestination = Pick<TBaseOptions, "DEST">;

/** Returns the instance's artifact directory, which holds the directory of each actuality's artifacts. */
export const artifactRootOf = ({ DEST }: TDestination): string => `${CAPTURE_ROOT}/${DEST}`;

/** The directory of the narration that speech rendered, from which a later narration of the same words is read. */
export const SAID_DIR = `${CAPTURE_ROOT}/.said`;

/** The directories the instance itself writes below its captures. What they hold is read by an address, at its record's level. */
export const ownCaptures = (options: TDestination): readonly string[] => [artifactRootOf(options), SAID_DIR];

export const captureLocator = (options: TBaseOptions, tag: TTag, ...where: (string | undefined)[]) => {
	const featn = `featn-${tag.featureNum}${tag.featureName ? `-${slugify(tag.featureName)}` : ""}`;
	return [artifactRootOf(options), join(...[tag.key, featn].concat(where.filter((w) => w !== undefined)))].join("/");
};

/** The refusal of a file that isn't in the instance's artifact directory `root`, so no artifact path names it. */
export const notAnArtifactFileRefusal = (file: string, root: string): string =>
	`${file} isn't in the instance's artifact directory ${root}. Save an artifact below that directory.`;

/** Returns the artifact path of a file: its path below the instance's artifact directory, each segment percent-encoded, so the path is part of
 *  the file's address as it is. Throws for a file outside that directory. */
// C-DECISION: the path starts with the directory of the artifact's actuality, so it names one file of the instance. A path below an actuality's
// directory repeats in each actuality, since each numbers its features and steps from the same start.
export function artifactPathOf(options: TDestination, file: string): string {
	const root = resolve(artifactRootOf(options));
	const at = resolve(file);
	if (!isBelow(root, at)) throw new Error(notAnArtifactFileRefusal(at, root));
	return relative(root, at).split(sep).map(pathSegment).join("/");
}

/** Returns the file an artifact path names, or undefined for a text that isn't the artifact path of a file, such as one that leads out of the
 *  instance's artifact directory. */
export function artifactFileOf(options: TDestination, path: string): string | undefined {
	const root = resolve(artifactRootOf(options));
	const file = resolve(root, ...path.split("/").map((segment) => segmentText(segment) ?? ""));
	return isBelow(root, file) && artifactPathOf(options, file) === path ? file : undefined;
}

/** Returns whether `path` is the artifact path of a file in the directory of the actuality whose key is `key`. It reads the text alone, which is
 *  the same below every instance's artifact directory. */
export const isArtifactPathOf = (key: string, path: string): boolean => path.startsWith(`${pathSegment(key)}/`) && artifactFileOf({ DEST: "" }, path) !== undefined;
