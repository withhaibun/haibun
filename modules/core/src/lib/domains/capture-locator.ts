import { join } from "path";
import type { TBaseOptions } from "../actuality/domains/world.js";
import { CAPTURE } from "./protocol.js";
import { TTag } from "./ttag.js";
import { slugify } from "./util.js";

/** Returns the directory that holds what actuality captures: `capture` under the host project's directory, or under the working
 *  directory where the options don't name one. */
export const captureRootOf = (options: Pick<TBaseOptions, "HOST_PROJECT_DIR">): string =>
	[options.HOST_PROJECT_DIR === undefined ? "." : options.HOST_PROJECT_DIR, CAPTURE].join("/");

export const captureLocator = (options: TBaseOptions, tag: TTag, ...where: (string | undefined)[]) => {
	const featn = `featn-${tag.featureNum}${tag.featureName ? `-${slugify(tag.featureName)}` : ""}`;
	return [captureRootOf(options), join(...[options.DEST, tag.key, featn].concat(where.filter((w) => w !== undefined)))].join("/");
};
