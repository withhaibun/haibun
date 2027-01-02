import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright/web-playwright-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import { configuredServiceHost, VISITORS_READ } from "@haibun/web-server-hono/domains/web-server.js";
import { OPEN_VIEW } from "../page/labels.ts";

const { gotoPage, waitFor } = withAction(new WebPlaywright());
const { serveFilesAt, isListening, visitorsCanRead } = withAction(new WebServerStepper());

export const backgrounds: TKirejiExport = {
	"Opened page": [
		visitorsCanRead({ reads: `"${VISITORS_READ.unrestricted}"` }),
		serveFilesAt({ where: '"/"', loc: '"files/site"' }),
		isListening({ why: '"once-pages"' }),
		gotoPage({ name: `"${configuredServiceHost()}/"` }),
		waitFor({ target: `"${OPEN_VIEW}"` }),
	],
};
