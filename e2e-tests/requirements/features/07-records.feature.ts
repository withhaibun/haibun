import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { steps } from "@haibun/logic/waypoints/backgrounds/steps.feature.ts";
import { RPC_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { DEFAULT_PORT, VISITORS_READ, visitorsCanRead } from "@haibun/web-server-hono/domains/web-server.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { movedPort } from "@haibun/core/lib/held-module-options.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());
const RPC = `${localOrigin(movedPort(DEFAULT_PORT))}${RPC_ROUTE}`;

export const features: TKirejiExport = {
	"Records, events and actualities": [
		feature({ feature: "Records, events and actualities" }),
		`Records state provenance as the [W3C PROV Primer](https://www.w3.org/TR/prov-primer/) reads it: an activity, the agent it is attributed to, and the entities it uses and generates. Every call writes a SeqPath record at its start and end, each level writes a record, the lifecycle events move the actuality machine, and actualities.json holds each group's outcome against the state it read. Monitor-otel, JUnit, the monitor and the graph view read them. A scenario's record states the digest of its declared lines.`,

		scenario({ scenario: "A call's record states what it called and how long it took" }),
		"A step's duration is a function of its record.",
		"given recorded as 1",
		steps.called('"given recorded as 1"', '"VariablesStepper.given"'),
		steps.tookLessThan('"given recorded as 1"', "1000"),

		scenario({ scenario: "A read made from outside isn't recorded as actuality's step" }),
		`A read a transport carries outside a step is the caller's, and a read a transport carries within a step, such as a model's tool call during a turn, is that step's act, which actuality records.`,
		visitorsCanRead(VISITORS_READ.unrestricted),
		'webserver is listening for "records"',
		`no record of "Haibun-validateStep" is left by rpc call "Haibun-validateStep" to "${RPC}" with {"text": "line x renders from its term as written"}`,

		scenario({ scenario: "A proof writes its nodes as records under the line that requested it" }),
		wayfareHeading("Count a visit"),
		'given visits as "1"',
		'waypoint Visits are counted with variable visits is "1"',
		"given nodes as show derivation of ensure Visits are counted",
		'variable nodes.frames.0.edges.0.label is "isPartOf"',
		"A derivation lists the records under the line first and the line's own record last, as a proof lists its conclusion. A step's derivation reads again from the records its proof wrote, without proving it again.",
		"given recorded as derivation of step nodes.frames.0.assertedBy",
		'variable recorded.verdict is "proved"',

		scenario({ scenario: "A class expression returns the records it entails, which a combinator counts" }),
		"A record is a member of its type's class and of each class that subsumes it, so a class expression over the ontology returns the step records actuality wrote; another member may exist that the records don't entail.",
		'given entailed steps as counting individuals of "SeqPath"',
		'variable entailed steps.total is more than "1"',
	],
};
