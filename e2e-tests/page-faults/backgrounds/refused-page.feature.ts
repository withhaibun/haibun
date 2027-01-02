import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright/web-playwright-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import { configuredServiceHost, VISITORS_READ } from "@haibun/web-server-hono/domains/web-server.js";

const { gotoPage } = withAction(new WebPlaywright());
const { serveFilesAt, isListening, visitorsCanRead } = withAction(new WebServerStepper());

/** The cause files/refused/index.html states in shu's refusal-cause target. */
export const REFUSAL_CAUSE = "the record isn't held here";

export const backgrounds: TKirejiExport = {
	"Refused page": [
		visitorsCanRead({ reads: `"${VISITORS_READ.unrestricted}"` }),
		serveFilesAt({ where: '"/"', loc: '"files/refused"' }),
		isListening({ why: '"page-faults"' }),
		gotoPage({ name: `"${configuredServiceHost()}/"` }),
	],
};
