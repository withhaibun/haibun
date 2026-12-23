/**
 * The links of the files a unification's criteria name, through the declared sources of actuality's runtime: the file a requirement's
 * target names, by its path from the working directory, and the file a record names as its source. A file no package holds, or a runtime
 * without declared sources, links none.
 */
import type { TWorld } from "../../actuality/domains/world.js";
import { declaredLineLink } from "../../actuality/pipelines/waypoint-cycles.js";
import { EARL_LABEL } from "../../domains/earl.js";
import type { TCriteriaLinks } from "../derivations/criteria.js";

/** Returns how the criteria of `world`'s unification link the files they name. */
export function criteriaLinks(world: TWorld): TCriteriaLinks {
	const line = declaredLineLink(world);
	return {
		target: ({ persistedAs, id }) => (persistedAs === EARL_LABEL.testCase ? undefined : line({ path: id, lineNumber: 1 })),
		source: (sourcePath) => world.runtime.declaredSources?.linkOf(sourcePath),
	};
}
