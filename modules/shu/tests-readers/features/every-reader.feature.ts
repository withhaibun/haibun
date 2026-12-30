import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { HAIBUN_STATED } from "@haibun/core/lib/test/every-type-stated.js";
import { levelMark, SECRET_MARK } from "@haibun/core/lib/test/level-marks.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import EveryAddressStepper, { statedAsJson } from "@haibun/shu/test/every-address-stepper.js";
import McpStepper from "@haibun/web-server-hono/mcp-stepper.js";

const { feature, scenario } = withAction(new Haibun());
const { serveShuApp } = withAction(new ShuStepper());
const { serveMcpTools } = withAction(new McpStepper());
const { givenProducts } = withAction(new VariablesStepper());
const { writeEveryType, walkAddresses, callEveryStep, followEvents } = withAction(new EveryAddressStepper());

/** The most addresses the walk follows beside those of the types and of their records. */
const FOLLOWED = 2000;
const MCP = "/mcp";
/** The line that holds a text with the mark of `level` in a variable at that level. */
const heldAt = (level: (typeof Access)[keyof typeof Access], name: string): string => `at access "${level}", given ${name} as "a text ${levelMark(level)}"`;

export const features: TKirejiExport = {
	"No reader is returned a text above the level it reads": [
		feature({
			feature: "A caller that proves no key reads every address, calls every step and follows the events, and is returned nothing above the level the instance allows it",
		}),
		"An instance allows every caller the actions its `ALLOW_WITHOUT_DELEGATION` names. This group's config names the read of public records, so a caller that proves no key is a reader at public.",
		"Each value the instance holds states the mark of its level, a text that nothing else states. A response that states the mark of a level above the reader's shows that value to the reader, and fails the feature with the request that returned it. One decision, `isReturned`, says which marks a reader isn't returned, as it says what a call returns to its caller.",
		"The reader holds no action beside its read. [The tests of dispatch](../../../web-server-hono/src/pipelines/dispatch-call.test.ts) call a step as a caller that holds the step's action and may not read the level of its value, since a call of every step that acts would change the instance this group reads.",

		scenario({ scenario: "The instance holds a marked value at each level" }),
		serveShuApp({ path: '"/spa"' }),
		'webserver is listening for "every-reader"',
		serveMcpTools({ path: `"${MCP}"` }),
		"A record of every type is written at the narrowest level its type allows, and each of its texts that doesn't name it states that level's mark.",
		givenProducts({ what: "written", statement: writeEveryType({ stated: statedAsJson(HAIBUN_STATED) }) }),
		"A variable holds a marked text at each level, and one named as a password holds the mark of a secret, which no reader is returned. Each line states its mark as an argument, so the record of its step holds the mark too.",
		heldAt(Access.private, "privateText"),
		heldAt(Access.opened, "openedText"),
		heldAt(Access.public, "publicText"),
		`given keptPassword as "${SECRET_MARK}"`,

		scenario({ scenario: "Each address is read in each format" }),
		"The reader opens each type's class and shape, a record of each type that it reads in every format the record names, and each address those link. It requests a record that it doesn't read in each format, and the instance responds as it does for a record it doesn't hold, so the response doesn't state that the record exists.",
		givenProducts({ what: "walked", statement: walkAddresses({ limit: FOLLOWED }) }),
		'variable walked.left is "0"',

		scenario({ scenario: "Each step is called over RPC and over MCP" }),
		"The reader calls every step the instance registers, and names a record it doesn't read by the record's address, its id and its type. A step whose action the reader lacks is refused, and a read it may call returns what the reader reads. Neither states a mark above the reader's level.",
		givenProducts({ what: "called", statement: callEveryStep({ mcp: `"${MCP}"` }) }),

		scenario({ scenario: "The events are followed" }),
		"The reader follows the instance's events while a line holds a marked text at each level. The instance sends a follower the events at the levels it reads, so the reader is sent no event that states a mark above its level.",
		followEvents({ what: heldAt(Access.private, "followedPrivate") }),
		followEvents({ what: heldAt(Access.opened, "followedOpened") }),
		followEvents({ what: `given followedPassword as "${SECRET_MARK}"` }),
	],
};
