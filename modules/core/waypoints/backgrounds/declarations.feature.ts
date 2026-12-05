import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { SHOW_STEPS_LINE } from "@haibun/core/lib/step-discovery.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

/** The outcomes of core's waypoints, which a feature states and each waypoint below declares. */
export const declarations = {
	shows: "show shows",
};

export const backgrounds: TKirejiExport = {
	"Actuality's declarations": [
		"What actuality declares, read through its steps' own reads and the list combinators.",
		wayfareHeading("List the steps that show something"),
		`ordered by "pattern", matching "show ", ${SHOW_STEPS_LINE}`,
		`waypoint ${declarations.shows}`,
	],
};
