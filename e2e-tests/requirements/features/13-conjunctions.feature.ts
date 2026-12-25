import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	Conjunctions: [
		feature({ feature: "Conjunctions" }),
		"A conjunction is stated in plain lines: a waypoint whose wayfare ensures each of its parts in order. A rule of the reasoner is N3, which a waypoint library states.",

		scenario({ scenario: "A conjunction is a waypoint whose wayfare ensures each part" }),
		"A waypoint's proof is one statement, and its wayfare ensures the waypoints it depends on in order.",
		wayfareHeading("Cook dinner"),
		'given cooked as "yes"',
		'waypoint Dinner is cooked with variable cooked is "yes"',
		wayfareHeading("Plate dinner"),
		'given plated as "yes"',
		'waypoint Dinner is plated with variable plated is "yes"',
		wayfareHeading("Make dinner ready"),
		"ensure Dinner is cooked",
		"ensure Dinner is plated",
		'given ready as "yes"',
		'waypoint Dinner is ready with variable ready is "yes"',
		"ensure Dinner is ready",
		'variable plated is "yes"',
	],
};
