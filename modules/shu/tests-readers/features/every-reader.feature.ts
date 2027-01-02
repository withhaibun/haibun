import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { ACCESS_BROADEST_FIRST, VISIBILITIES, type Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { HAIBUN_STATED } from "@haibun/core/lib/test/every-type-stated.js";
import { levelMark, markedText, SECRET_MARK } from "@haibun/core/lib/test/level-marks.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import EveryAddressStepper, { lineHolding, readerAt, statedAsJson } from "@haibun/shu/test/every-address-stepper.js";
import McpStepper from "@haibun/web-server-hono/mcp-stepper.js";
import { VISITORS_READ, visitorsCanRead } from "@haibun/web-server-hono/domains/web-server.js";

const { feature, scenario } = withAction(new Haibun());
const { serveShuApp } = withAction(new ShuStepper());
const { serveMcpTools } = withAction(new McpStepper());
const { givenProducts } = withAction(new VariablesStepper());
const { writeEveryType, walkAddresses, callEveryStep, followEvents, readSavedFile } = withAction(new EveryAddressStepper());

/** The most addresses the walk follows beside those of the types and of their records. */
const FOLLOWED = 2000;
const MCP = "/mcp";
/** The line that saves the report of a reader at `level`, and reads the file. */
const reportAt = (level: Visibility) => readSavedFile({ level: `"${level}"`, saved: `reading at "${level}", saves shu uncompressed to "capture/every-reader-${level}.html"` });

export const features: TKirejiExport = {
	"No reader is returned a text above the level it reads": [
		feature({ feature: "Each caller that reads less than all of an instance is returned nothing above what it reads" }),
		"The instance holds texts that nothing else states. Each one names the value it stands in, such as a type and its field, and ends with a mark of its level, so a response that states one shows that value. Where a caller doesn't read that level, the feature fails and names the request, the caller and the text. One decision, `isReturned`, says which levels a caller doesn't read, as it says what a call returns to its caller.",
		"A caller that proves no key is a visitor. The line that states what visitors can read lets this one read unrestricted records, and it reads a disclosed record as it reads an unrestricted one.",
		"The surfaces are read from what the instance declares: its types, its addresses with their formats, and its steps. A type, an address or a step added later is asked without a change to this feature.",
		"A response without a confidential text shows something only where the same request returns one to a caller that reads at confidential. So that caller makes each request too, and a surface that returns it none is stated in the log as not asked, with the reason, and is listed in the result as `notAsked`.",
		"The callers hold no action beside a read, since a call of every step that acts would change the instance this feature reads. [The tests of dispatch](../../../web-server-hono/src/pipelines/dispatch-call.test.ts) call a step as a caller that holds the step's action and may not read the level of its value.",

		scenario({ scenario: "Two texts are confidential before they are made unrestricted" }),
		"A record is stored at disclosed only where it was confidential and was made unrestricted, so the texts that later scenarios state at disclosed are held at confidential first.",
		...[`${Access.disclosed}Text`, `${Access.disclosed}Followed`].map((name) => lineHolding(Access.disclosed, name, Access.confidential)),

		scenario({ scenario: "The instance holds a text at each level and a secret" }),
		"A stand-in authority accepts each caller's name for the read of its level. What a proof verifies as is the subject of other tests.",
		...VISIBILITIES.map((level) => `accept authority from "${readerAt(level)}" for "${readAction(level)}"`),
		serveShuApp({ path: '"/spa"' }),
		visitorsCanRead(VISITORS_READ.unrestricted),
		'webserver is listening for "every-reader"',
		serveMcpTools({ path: `"${MCP}"` }),
		"A record of each type is written at the level of its type that the most callers read, and another at confidential where the type has that level too. A type whose records are named by what the feature states has one record.",
		givenProducts({ what: "written", statement: writeEveryType({ level: `"${Access.confidential}"`, stated: statedAsJson(HAIBUN_STATED) }) }),
		"A variable holds a text at each level, and one named as a password holds a secret, which no caller is returned. Each line states its text as an argument, so the record of its step holds the text too.",
		...ACCESS_BROADEST_FIRST.map((level) => lineHolding(level, `${level}Text`)),
		`given keptPassword as "${markedText("keptPassword", SECRET_MARK)}"`,
		"A note holds what it says in a record of the text, a `Body`, so a confidential note puts a confidential text there too.",
		`at access "${Access.confidential}", note on "Concept" "Concept-private-id" with "${markedText("noteText", levelMark(Access.confidential))}"`,

		scenario({ scenario: "Each address is read in each format" }),
		"A caller opens each type's class and shape, a record of each type that it reads in every format the record names, and each address those link. It requests a record of each type that it doesn't read, in the formats between them, and the instance responds as it does for a record it doesn't hold, so the response doesn't state that the record exists. An address serves a caller without a permission the unrestricted records, so that caller and one that reads at unrestricted are served alike and one of them walks. A caller that reads more is then asked for the records that the first one wasn't served.",
		givenProducts({ what: "walked", statement: walkAddresses({ limit: FOLLOWED }) }),
		'variable walked.left is "0"',

		scenario({ scenario: "Each step is called over RPC and over MCP" }),
		"Each call names a confidential record that states a text, by the domains of the step's parameters, and the steps name a record of every type between them. A step that holds a statement is given a read that returned a confidential text. A step whose action the callers lack is refused before its input is read, so one call of it is made.",
		givenProducts({ what: "called", statement: callEveryStep({ mcp: `"${MCP}"`, variable: `"${Access.confidential}Text"` }) }),

		scenario({ scenario: "The events are followed" }),
		"Each caller follows the instance's events while a line holds a text. The instance sends a follower the events at the levels it reads. A caller without a permission may not follow them, and its refusal states nothing of them.",
		...ACCESS_BROADEST_FIRST.map((level) => followEvents({ what: lineHolding(level, `${level}Followed`) })),
		followEvents({ what: `given followedPassword as "${markedText("followedPassword", SECRET_MARK)}"` }),

		scenario({ scenario: "A report is saved for a reader at each level" }),
		"A report is a file that carries the records its writer reads, so a person may give it to a reader of that level. It carries the newest records of each type, so a line before it holds a text of its level. It holds no text above the level, and it holds one of the level, which shows that the file was read. The report for a reader at confidential shows that a report carries no secret.",
		...VISIBILITIES.flatMap((level) => [lineHolding(level, `${level}Reported`), reportAt(level)]),
	],
};
