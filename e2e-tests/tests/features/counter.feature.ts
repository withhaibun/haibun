import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";

import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import { page } from "@haibun/web-playwright/waypoints/backgrounds/page.feature.ts";
import { VISITORS_READ, visitorsCanRead } from "@haibun/web-server-hono/domains/web-server.js";

const { scenario } = withAction(new Haibun());
const { given, is } = withAction(new VariablesStepper());
const { setValue, click } = withAction(new WebPlaywright());

export const features: TKirejiExport = {
	"A form and counter": [
		scenario({ scenario: "A form and counter" }),
		"Backgrounds: int/web-server, service/counter, int/counter",
		"This scenario is written twice, here and as counter.feature, so the two ways of writing a feature are shown to describe one run. The two copies aren't redundant: together they are the only proof that gherkin and kireji express the same thing.",
		"given username as 10 random characters",
		visitorsCanRead(VISITORS_READ.unrestricted),
		'serve files at "/static" from "files/counter"',
		'webserver is listening for "counter-ts"',
		'start the "tally" route at "/count"',
		"go to the counter webpage",
		setValue({ what: "username", field: "user name" }),
		click({ target: "Submit" }),
		given({ what: "username parameter", value: "BrowserPage:0.query.username" }),
		is({ what: '"username parameter"', value: "username" }),
		`matches BrowserPage:0.uri with "{counter URI}*"`,
		page.see("username"),
		`variable BrowserPage:0.cookie.userid is username`,
	],
};
