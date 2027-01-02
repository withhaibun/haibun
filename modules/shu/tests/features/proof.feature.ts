import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import WebPlaywright from "@haibun/web-playwright";
import { DOMAIN_PAGE_ROLE, roleTarget } from "@haibun/web-playwright/domains.js";
import { PHRASE } from "@haibun/shu/domains/guide.js";
import { page } from "@haibun/web-playwright/waypoints/backgrounds/page.feature.ts";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { activeColumnActions, holdsText, pageFollowsActuality } from "@haibun/shu/test/step-ui.js";
import { captures } from "@haibun/shu/waypoints/backgrounds/capture.feature.ts";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const { feature, scenario } = withAction(new Haibun());
const { serveShuApp } = withAction(new ShuStepper());
const { gotoPage, click } = withAction(new WebPlaywright());

/** Reads the address of a step's record, the value of `address`, in the format `accept` names. */
const read = (variable: string, address: string, accept: string): string => `given ${variable} as accept "${accept}" using HTTP GET to ${address}`;

export const features: TKirejiExport = {
	"A proof is read as N3": [
		feature({ feature: "Another party reads the proof of a line as N3 and checks it with a reasoner of their own" }),
		"A verdict is worth as much as what a reader can check of it. The record of a step holds its proof, so the proof has the address of the record, and a reader asks for N3 there as they ask for any record in another format. The proof states the outcome of each call as a fact and the outcome of the line as a rule, so a reasoner that has never read this instance's code derives the line's outcome from what the calls returned.",

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "proof-test"',

		scenario({ scenario: "EYE derives a line's outcome from the N3 served at its record's address" }),
		'given count as "2"',
		'given nodes as show derivation of not that variable count is "3"',
		"given conclusion as address of the proof of nodes.frames.1.assertedBy",
		read("proof", "conclusion.record", MEDIA_TYPE.n3),
		'variable proof.status is "200"',
		`variable proof.headers.content-type contains "${MEDIA_TYPE.n3}"`,
		"given reading as what EYE derives from proof.text",
		"variable reading.derived contains conclusion.result",
		"The proof doesn't state the line's outcome as a fact, so the reasoner derived it.",
		"not that variable reading.stated contains conclusion.result",

		scenario({ scenario: "The record names its proof as another format of itself" }),
		"A reader who has the record in one format finds the address of the others in its links, and a reader who asks for a format the record doesn't have is refused.",
		read("record", "conclusion.record", MEDIA_TYPE.jsonld),
		`variable record.headers.link contains "${MEDIA_TYPE.n3}"`,
		read("unserved", "conclusion.record", MEDIA_TYPE.turtle),
		'variable unserved.status is "406"',

		scenario({ scenario: "A copy of the step's pane holds the proof" }),
		"The record's address states the record as a plain page, which starts the app only in a browser that has opened it, and links the app. A person opens the app there and copies the step from its pane, and what they paste holds the record's fields and the proof as N3.",
		gotoPage({ name: "conclusion.record" }),
		click({ target: typedTerm(DOMAIN_PAGE_ROLE, roleTarget("link", PHRASE.openInApp.said, { exactly: true })) }),
		pageFollowsActuality(),
		page.waitFor(T["step-detail"]),
		...activeColumnActions(),
		click({ target: T["tap-action-copy"] }),
		holdsText(T["tap-action-notice"], "Copied"),
		captures.inEachTheme(),
	],
};
