import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { steps } from "@haibun/logic/waypoints/backgrounds/steps.feature.ts";
import { RPC_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { DEFAULT_PORT } from "@haibun/web-server-hono/domains/web-server.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { movedPort } from "@haibun/core/lib/held-module-options.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

const { feature, scenario } = withAction(new Haibun());
const RPC = `${localOrigin(movedPort(DEFAULT_PORT))}${RPC_ROUTE}`;

export const features: TKirejiExport = {
	"Records, events and actualities": [
		feature({ feature: "Records, events and actualities" }),
		`Every call writes a SeqPath record at its start and end, each level writes a record, the lifecycle events move the actuality machine, and actualities.json holds each group's outcome against the state it read (step-dispatch.ts:287-296, lifecycle-events.ts, actualities.ts). Monitor-otel, JUnit, the monitor and the graph view read them. A comparison runs the same features before and after the engine and compares the records' called, stepText and actionStatus by path, the events' kinds and statuses, the JUnit test cases and the actualities entries without durations.
		Accidental, and replaced by the parent predicate of a record: the speculative mode, its negative path segments and the mode field (49 references in 18 files, seq-path.ts:27), and the OTel attribute haibun.speculative.failed (monitor-otel-stepper.ts:146). A scenario's record states the digest of its declared lines (actuality-end.ts).`,

		scenario({ scenario: "A call's record states what it called and how long it took" }),
		"Essential, for every view. A step's duration is a function of its record. Source: step-records.ts and logic-stepper.ts, the steps source.",
		"set recorded to 1",
		steps.called('"set recorded to 1"', '"VariablesStepper.set"'),
		steps.tookLessThan('"set recorded to 1"', "1000"),

		scenario({ scenario: "A read made from outside isn't recorded as actuality's step" }),
		`Essential, for observation from outside. A read a transport carries outside a step is the caller's, and a read a transport carries within a step, such as a model's tool call during a turn, is that step's act, which actuality records. Source: step-dispatch.ts, the recorded flag.`,
		'webserver is listening for "records"',
		`a read of "Haibun-validateStep" with {"text": "line x renders from its term as written"} over RPC at "${RPC}Haibun-validateStep" leaves no record`,

		scenario({ scenario: "A proof writes its nodes as records under the line that requested it" }),
		"Essential, for the monitor and graph view.",
		wayfareHeading("Count a visit"),
		'set visits to "1"',
		'waypoint Visits are counted with variable visits is "1"',
		'set nodes from show derivation of "ensure Visits are counted"',
		'variable nodes.frames.0.edges.0.label is "isPartOf"',
		"A derivation lists the records under the line first and the line's own record last, as a proof lists its conclusion. A step's derivation reads again from the records its proof wrote, without proving it again. Source: derivation.ts and registry-reads.ts, derivationOfRecord.",
		"set recorded from derivation of step nodes.frames.0.assertedBy",
		'variable recorded.verdict is "proved"',

		scenario({ scenario: "A class expression returns the records it entails, which a combinator counts" }),
		"Essential, for the open world. A record is a member of its type's class and of each class that subsumes it, so a class expression over the ontology returns the step records actuality wrote; another member may exist that the records don't entail. Source: members.ts and reason.ts.",
		'set entailed steps from counting individuals of "SeqPath"',
		'variable entailed steps.total is more than "1"',
	],
};
