import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { HAIBUN_STATED } from "@haibun/core/lib/test/every-type-stated.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import EveryAddressStepper, { statedAsJson } from "@haibun/shu/test/every-address-stepper.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const { feature, scenario } = withAction(new Haibun());
const { serveShuApp } = withAction(new ShuStepper());
const { givenProducts } = withAction(new VariablesStepper());
const { writeEveryType, walkAddresses } = withAction(new EveryAddressStepper());

/** The most addresses the walk follows beside those of the types and of their records. */
const FOLLOWED = 2000;

export const features: TKirejiExport = {
	"Every address leads where it says": [
		feature({ feature: "Each type, each record and each link between them is served at its address" }),

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "every-address"',
		givenProducts({ what: "written", statement: writeEveryType({ stated: statedAsJson(HAIBUN_STATED) }) }),

		scenario({ scenario: "The addresses are read over HTTP" }),
		"Each type has an address for its class and one for its shape, and each record has one address, which every format of the record states. Each address of this instance that they link is served, or states that no such record is held, and each address outside it is well formed.",
		givenProducts({ what: "walked", statement: walkAddresses({ limit: FOLLOWED }) }),
		'variable walked.left is "0"',
	],
};
