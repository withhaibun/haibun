/**
 * The links of the files a unification's criteria name, through the declared sources of actuality's runtime: the file a requirement's
 * target names, by its path from the working directory, and of a feature of a config's run, the feature's file and the config's file.
 * A file no package holds, or a runtime without declared sources, links none.
 */
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TWorld } from "../../actuality/domains/world.js";
import { declaredLineLink } from "../../actuality/pipelines/waypoint-cycles.js";
import { EARL_LABEL } from "../../domains/earl.js";
import type { TSourceLink } from "../../domains/source-link.js";
import { CONFIG_URL_SCHEME } from "../derivations/suite-runs.js";
import type { TCriteriaLinks } from "../derivations/criteria.js";

/** Returns how the criteria of `world`'s unification link the files they name. */
export function criteriaLinks(world: TWorld): TCriteriaLinks {
	const line = declaredLineLink(world);
	const fileLink = (file: string): TSourceLink | undefined => line({ path: file, lineNumber: 1 });
	const stated = (name: "source" | "subject", link: TSourceLink | undefined) => (link === undefined ? {} : { [name]: link });
	return {
		target: ({ persistedAs, id }) => (persistedAs === EARL_LABEL.testCase ? undefined : fileLink(id)),
		feature: (config, path) => {
			if (!config.startsWith(CONFIG_URL_SCHEME)) return {};
			const configFile = fileURLToPath(config);
			return { ...stated("source", fileLink(join(dirname(configFile), path))), ...stated("subject", fileLink(configFile)) };
		},
	};
}
