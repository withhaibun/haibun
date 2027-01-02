import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { DOMAIN_PAGE_LOCATOR, TARGET_ORDINAL } from "@haibun/web-playwright/domains.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { SHU_CONCERNS, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { CLIENT_CACHE_SECTION } from "@haibun/shu/domains/elements.js";
import { cacheSectionOpen, readTerm } from "@haibun/shu/test/step-ui.js";
import { concernLocator } from "@haibun/shu/test/step-ui.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { click, gotoPage } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { given } = withAction(new VariablesStepper());
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
const OLDEST_DELETE = "oldest-actuality-delete";

export const features: TKirejiExport = {
	"Deleting an actuality this device holds": [
		feature({ feature: "Deleting an actuality this device holds" }),
		given({
			what: OLDEST_DELETE,
			value: `${DOMAIN_PAGE_LOCATOR}:${JSON.stringify(`${TARGET_ORDINAL.last}${concernLocator(SHU_CONCERNS["client-cache-actuality"], { text: "-delete", op: "$=" })}`)}`,
		}),

		scenario({ scenario: "A reader deletes the oldest actuality this device holds" }),

		"A device holds every actuality a reader has read at this address, and a reader removes one of them by deleting it. The list carries a delete control on every actuality but the one being read, so a reader never deletes what a view is drawing. The oldest actuality this device holds is the group's first, and it is listed with the one being read.",
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "deleting an actuality this device holds"',
		gotoPage({ name: `"${host}/spa"` }),
		'show view "Client cache"',
		`wait for ${T["client-cache-view"]}`,
		...cacheSectionOpen(CLIENT_CACHE_SECTION.held),
		"The device is read after the view opens, so the list is waited for by the control that exists only once an earlier actuality is held.",
		`wait for ${T["client-cache-read-earlier"]}`,
		`given heldBefore as ${readTerm(T["client-cache-held"])}.text`,
		'matches heldBefore with "*An actuality to come back to*"',

		"A deletion removes data this device holds and isn't undone, so a press of delete shows a confirmation before it deletes. Keeping the actuality leaves it listed with its delete control.",
		click({ target: OLDEST_DELETE }),
		click({ target: T["client-cache-delete-cancel"] }),
		`given heldKept as ${readTerm(T["client-cache-held"])}.text`,
		'matches heldKept with "*An actuality to come back to*"',

		"Deleting an actuality removes its records from this device: its own record and the records of every feature, scenario and step it ran. The view reports what went once it has read the actualities again, so what a reader sees after the deletion is what the device holds. The deleted actuality is no longer listed, and the actuality read after it is still there.",
		click({ target: OLDEST_DELETE }),
		click({ target: T["client-cache-delete-confirm"] }),
		`wait for ${T["client-cache-deleted"]}`,
		`given heldAfter as ${readTerm(T["client-cache-held"])}.text`,
		'not that matches heldAfter with "*An actuality to come back to*"',
		'matches heldAfter with "*Reading an actuality this device holds*"',
	],
};
