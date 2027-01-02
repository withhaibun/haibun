import { withAction } from "@haibun/core/kireji/derivations/withAction.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { SITE_NAME } from "@haibun/core/lib/domains/resources.js";

import { haibunUrl, knowsTheSitePages, PAGES_DIRECTORY, PAGES_ROUTE, pagesVisited } from "../backgrounds/page-visits-bg.feature.ts";
import { VISITORS_READ, visitorsCanRead } from "@haibun/web-server-hono/domains/web-server.js";

const { ensure } = withAction(new WayfareStepper());
const { is } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

export const features: TKirejiExport = {
	"Visit pages": [
		feature({ feature: "Visit pages" }),
		`This feature navigates the pages its own web server serves, with Wayfares and Waypoints.
		The feature uses waypoint statements with interpolated parameters.
		The pattern 'Navigate to {page}' is defined once in the background.
		Each ensure call checks the browser's current URI against its page value first. The calls pass mainUrl and haibunUrl as page values.`,

		"after every WayfareStepper, show unification",

		scenario({ scenario: "Visit pages with parameterized waypoints" }),
		visitorsCanRead(VISITORS_READ.unrestricted),
		`serve files at "${PAGES_ROUTE}" from "${PAGES_DIRECTORY}"`,
		`webserver is listening for "page visits"`,
		ensure({ outcome: knowsTheSitePages }),
		`↑ Sets the page addresses. Each call below passes one of them as its argument.`,

		ensure({ outcome: "Navigate to mainUrl" }),

		ensure({ outcome: "Navigate to haibunUrl" }),

		ensure({ outcome: "Navigate to haibunUrl" }),
		`↑ Re-ensures haibunUrl. The browser already shows that page, so the proof passes without navigation.`,

		is({ what: pagesVisited, value: "2" }),
		`↑ Verifies two page visits. The second ensure of haibunUrl passes its proof without a visit.`,

		`The next steps verify that every HTTP request reached the feature's web server.`,
		`every host in http-trace hosts is matches host.name with "${SITE_NAME}"`,
		`↑ The trace names the web server's own site by its name, whatever its address is, and another host by its host name, whatever path the request states.`,

		`every request in http-trace is variable request.status is less than 400`,
		`every request in http-trace is variable request.durationMs is less than 5000`,
		`some request in http-trace is matches request.url with "{${haibunUrl}}"`,
	],
};
