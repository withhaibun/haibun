import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import { CLASS_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";

/** The outcomes of shu's waypoints over the ontology, which a feature states and each waypoint below declares. */
export const ontology = {
	of: (term: string) => `read the ontology's classes matching ${term}`,
};

export const backgrounds: TKirejiExport = {
	Ontology: [
		"The ontology the declarations state, as the class browser draws it: the Class records, narrowed to the classes that hold a text.",
		`${FEATURE_HEADING.wayfare}: Read the ontology's classes narrowed to a term`,
		`matching {term}, graph query ${JSON.stringify({ label: CLASS_LABEL, accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) })}`,
		`waypoint ${ontology.of("{term}")}`,
	],
};
