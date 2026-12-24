import { join } from "path";
import type { TBaseOptions } from "../actuality/domains/world.js";
import { CAPTURE } from "./protocol.js";
import { TTag } from "./ttag.js";
import { slugify } from "./util.js";

/** The directory that holds what actuality captures, under the working directory. */
export const CAPTURE_ROOT = `./${CAPTURE}`;

/** Returns the instance's artifact directory, which holds the directory of each actuality's artifacts. */
export const artifactRootOf = ({ DEST }: Pick<TBaseOptions, "DEST">): string => `${CAPTURE_ROOT}/${DEST}`;

export const captureLocator = (options: TBaseOptions, tag: TTag, ...where: (string | undefined)[]) => {
	const featn = `featn-${tag.featureNum}${tag.featureName ? `-${slugify(tag.featureName)}` : ""}`;
	return [artifactRootOf(options), join(...[tag.key, featn].concat(where.filter((w) => w !== undefined)))].join("/");
};
