import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import { page } from "@haibun/web-playwright/waypoints/backgrounds/page.feature.ts";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { CLASS_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { recordsAt } from "@haibun/core/lib/domains/resource-identity.js";
import { recordAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { PANES, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { SHU_ATTR, SHU_TAG } from "@haibun/shu/domains/elements.js";
import { hashWithColumns, routeHash } from "@haibun/shu/page/derivations/address.js";
import { graphRoute, type TGraphShown } from "@haibun/shu/page/derivations/graph-shown.js";
import { GRAPH_PARAM } from "@haibun/shu/page/domains/route.js";
import { VIEW } from "@haibun/shu/page/graph/domains/views.js";
import { columnEntryOf } from "@haibun/shu/page/derivations/pane-kinds.js";
import { malformedCause } from "@haibun/shu/page/derivations/address.js";
import { activeColumnActions, columnAction, createStepUI, holdsText, pageFollowsActuality, stateIs } from "@haibun/shu/test/step-ui.js";
import { captures } from "@haibun/shu/waypoints/backgrounds/capture.feature.ts";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { serveShuApp } = withAction(new ShuStepper());
const { gotoPage, click, goBack, goForward, reloadPage } = withAction(wp);
const { feature, scenario } = withAction(new Haibun());

const host = configuredServiceHost();
/** The application's address, whose path names no record. */
const APP = `${host}/spa`;
/** The address of the class of the step records, whose path names that record. */
const CLASS_ADDRESS = `${host}${recordAddress(recordsAt(""), CLASS_LABEL, SEQ_PATH_LABEL)}`;
/** Waits until the browser's address matches `glob`. */
const addressIs = (glob: string): string => page.waitForUri(quotedTerm(glob));
/** The index of the classes, and the view of each of two types. */
const CLASSES = { label: CLASS_LABEL };
const STEP_TYPE = columnEntryOf({ paneType: "type", persistedAs: SEQ_PATH_LABEL });
const CLASS_TYPE = columnEntryOf({ paneType: "type", persistedAs: CLASS_LABEL });
/** An address that states a search, an order, an access level, two columns and the first of them as the active one. */
const LINKED = `${APP}${routeHash({ ...CLASSES, sort: "generatedAtTime", order: "asc", access: Access.unrestricted, col: [STEP_TYPE, CLASS_TYPE], active: STEP_TYPE })}`;
/** What a page at `LINKED` shows. */
const showsLinked = () => [page.waitFor(T["query-row-first"]), views.columnIsActive(quotedTerm(STEP_TYPE)), holdsText(T["query-summary"], Access.unrestricted), addressIs(LINKED)];
/** Follows a link that states an access level that doesn't exist, whose refusal names the parameter, and opens the rest of the address from the refusal. */
const refusesAccess = () => [
	gotoPage({ name: `"${APP}${routeHash(CLASSES)}&access=Confidential"` }),
	holdsText(T["refusal-cause"], malformedCause(["access"])),
	click({ target: T["address-rest"] }),
	page.waitForGone(T["address-refused"]),
	page.waitFor(T["query-row-first"]),
	addressIs(`${APP}${routeHash(CLASSES)}`),
];
/** Waits until the graph shows `shown`, by the address that states it and by each of the `nodes` it lists, and reads the same after a reload. */
const showsGraphOf = (shown: TGraphShown, ...nodes: string[]) => {
	const shows = () => [
		addressIs(`*${routeHash(graphRoute(shown)).slice(HASH_LEAD)}*`),
		views.showGraphReading(PANES.GRAPH),
		...nodes.map((node) => views.graphListsNode(PANES.GRAPH, node)),
		views.putAwayGraphReading(PANES.GRAPH),
	];
	return [...shows(), reloadPage({}), pageFollowsActuality(), ...shows()];
};
/** The length of what starts a hash that states a route. */
const HASH_LEAD = routeHash({}).length;
/** Two waypoints the Unification view lists, neither of which takes an argument. */
const [FIRST, SECOND] = [pageFollowsActuality(), captures.inEachTheme()];
/** The address the Unification view names the waypoint `outcome` by. */
const entryOf = (outcome: string): string => recordCriterionAddress(waypointTestCase(outcome));
/** Waits until the Unification view marks the row of the waypoint `outcome` as the one whose column the page shows. */
const isCurrent = (outcome: string): string => stateIs(T["unification-entry-link"](entryOf(outcome)), SHU_ATTR.ARIA_CURRENT, "true");

export const features: TKirejiExport = {
	"The address holds what the page shows": [
		feature({ feature: "The address holds what the page shows" }),
		"The browser's address states what a page shows: the search, the access level, the panes and which pane is active. A reader can therefore send the address to another person, reload it, and go back and forward through what they opened.",

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "route-test"',

		scenario({ scenario: "Back closes the record a press opened, and Forward opens it again" }),
		"A press that opens a record adds one entry to the browser's history. Back returns to the entry before it, at the address the reader opened, where the index stands alone and is the active pane. Forward returns to the record.",
		gotoPage({ name: `"${APP}${routeHash(CLASSES)}"` }),
		pageFollowsActuality(),
		page.waitFor(T["query-row-first"]),
		click({ target: T["query-row-first"] }),
		page.waitFor(T["entity-details"]),
		addressIs(`${APP}${routeHash(CLASSES)}&col=*&active=*`),
		goBack({}),
		page.waitForGone(T["entity-details"]),
		views.columnIsActive('"query"'),
		addressIs(`${APP}${routeHash(CLASSES)}`),
		goForward({}),
		page.waitFor(T["entity-details"]),
		views.columnIsActive(`":${CLASS_LABEL}:"`),
		addressIs(`${APP}${routeHash(CLASSES)}&col=*&active=*`),

		scenario({ scenario: "Back returns to the type a reader listed before" }),
		"A choice of another type is a change of the search, which adds an entry too.",
		gotoPage({ name: `"${APP}${routeHash(CLASSES)}"` }),
		page.waitFor(T["query-row-first"]),
		...createStepUI(wp).selectGraphLabel(SEQ_PATH_LABEL),
		addressIs(`${APP}${routeHash({ label: SEQ_PATH_LABEL })}*`),
		goBack({}),
		addressIs(`${APP}${routeHash(CLASSES)}*`),
		holdsText(T["query-summary"], CLASS_LABEL),
		goForward({}),
		addressIs(`${APP}${routeHash({ label: SEQ_PATH_LABEL })}*`),
		holdsText(T["query-summary"], SEQ_PATH_LABEL),

		scenario({ scenario: "Back and a reload return the reader to where they had scrolled" }),
		"An address names what a page shows and not how far the reader had read in it. Each entry of the history keeps that beside its address, so Back shows the list from the row the reader left it at, once its records are read, and so does a reload.",
		gotoPage({ name: `"${APP}${routeHash(CLASSES)}"` }),
		page.waitFor(T["query-row-first"]),
		`wheel 5000 over ${T["query-table"]} at 0.5,0.5`,
		views.isAtItsEnd(PANES.QUERY),
		...createStepUI(wp).selectGraphLabel(SEQ_PATH_LABEL),
		holdsText(T["query-summary"], SEQ_PATH_LABEL),
		goBack({}),
		holdsText(T["query-summary"], CLASS_LABEL),
		views.isAtItsEnd(PANES.QUERY),
		reloadPage({}),
		pageFollowsActuality(),
		views.isAtItsEnd(PANES.QUERY),

		scenario({ scenario: "A link opens what its address states, and a reload shows the same" }),
		"The address a reader is given states a search, its order, the level its records are read at, and two views of types, of which the first is the active one. The page opens them and leaves the address as the reader was given it, and so does a reload.",
		gotoPage({ name: `"${LINKED}"` }),
		pageFollowsActuality(),
		...showsLinked(),
		reloadPage({}),
		pageFollowsActuality(),
		...showsLinked(),

		scenario({ scenario: "An address the page can't read is refused, whether a page stands or opens at it" }),
		"An address with a value its parameter doesn't take, such as an access level that doesn't exist, may be a link that lost a part of its text. The page doesn't guess what it meant, since showing the rest could show records of another level than the link was for. The refusal names the parameter and links the rest of the address.",
		...refusesAccess(),
		"A page that opens at the address, as a new tab opens a link, refuses it too, though it shows the panes an earlier visit left.",
		gotoPage({ name: `"${CLASS_ADDRESS}"` }),
		page.waitFor(T["entity-details"]),
		...refusesAccess(),

		scenario({ scenario: "A column copies what it lists, and opens a graph that its address holds" }),
		"Each column offers its actions from its title bar, and offers only those its view supports. Copy takes what the column lists as data. The graph opens on the types the column lists, without changing the choices the reader made for the graph before, and the address states what it opened on, so a person who is sent it sees the same graph.",
		gotoPage({ name: `"${APP}${routeHash(CLASSES)}"` }),
		page.waitFor(T["query-row-first"]),
		...columnAction(T["tap-action-copy"], PANES.QUERY),
		holdsText(T["tap-action-notice"], "Copied"),
		"Copy as JSON-LD takes the records it lists as one document, each term with the address of what it means, which another instance imports. The notice states how many records it holds.",
		...columnAction(T["tap-action-jsonld"], PANES.QUERY),
		holdsText(T["tap-action-notice"], " records"),
		...columnAction(T["tap-action-graph"], PANES.QUERY),
		...showsGraphOf({ types: [CLASS_LABEL] }, quotedTerm(SEQ_PATH_LABEL)),
		captures.inEachTheme(),

		scenario({ scenario: "The log opens a graph of its steps from left to right" }),
		"Steps follow one another, so the graph of the log reads as a path: left to right, and of the steps alone.",
		gotoPage({ name: `"${APP}${routeHash({ col: [SHU_TAG.MONITOR_COLUMN], active: SHU_TAG.MONITOR_COLUMN })}"` }),
		pageFollowsActuality(),
		...columnAction(T["tap-action-graph"], PANES.MONITOR),
		...showsGraphOf({ types: [SEQ_PATH_LABEL], layout: VIEW.lr }),
		captures.inEachTheme(),

		scenario({ scenario: "A record opens the graph on itself and what it links to" }),
		"The graph of a record marks the record and dims what it doesn't link to, and the address names the record, so a person who is sent the address starts from the same record.",
		gotoPage({ name: `"${CLASS_ADDRESS}"` }),
		page.waitFor(T["entity-details"]),
		...activeColumnActions(),
		click({ target: T["tap-action-graph"] }),
		...showsGraphOf({ focus: { label: CLASS_LABEL, id: SEQ_PATH_LABEL } }, quotedTerm(SEQ_PATH_LABEL)),
		captures.inEachTheme(),

		scenario({ scenario: "An address of a graph that names a type the site doesn't declare is refused" }),
		"The graph of an address with a mistyped type would show the records of the other types alone, which reads as if the site held nothing more. The page refuses the whole address instead, and names the parameter.",
		gotoPage({ name: `"${APP}${routeHash({ ...CLASSES, ...graphRoute({ types: [CLASS_LABEL, "Undeclared"] }) })}"` }),
		holdsText(T["refusal-cause"], malformedCause([GRAPH_PARAM.TYPES])),
		click({ target: T["address-rest"] }),
		page.waitForGone(T["address-refused"]),
		addressIs(`${APP}${routeHash(CLASSES)}`),

		scenario({ scenario: "The path of a record's address names the record while the page shows it" }),
		"A record has an address of its own, and the page opened there keeps that path as the reader opens more beside the record, so the address stays the record's. Once the reader closes the record, the path is the application's, since a path that named the record would open it again at a reload.",
		gotoPage({ name: `"${CLASS_ADDRESS}"` }),
		pageFollowsActuality(),
		page.waitFor(T["entity-details"]),
		addressIs(`${CLASS_ADDRESS}#*`),
		views.linkOpensColumn('"prov:Activity"', `":${SEQ_PATH_LABEL}"`, '":prov:Activity"'),
		addressIs(`${CLASS_ADDRESS}#*`),
		goBack({}),
		views.columnIsActive(`":${SEQ_PATH_LABEL}"`),
		addressIs(`${CLASS_ADDRESS}#*`),
		goForward({}),
		views.columnIsActive('":prov:Activity"'),
		views.closeColumn(`":${SEQ_PATH_LABEL}"`),
		addressIs(`${APP}#*`),

		scenario({ scenario: "A link to a waypoint opens its column and shows its row, and Back returns to the waypoint opened before" }),
		"The Unification view closes a section that lists many entries. A link to an entry's column opens the section that holds the entry and marks its row, so the reader sees where what they were sent stands. A press on another entry's name opens that entry's column in its place and adds an entry to the history, as opening a record does.",
		gotoPage({ name: quotedTerm(`${APP}${hashWithColumns([SHU_TAG.UNIFICATION, columnEntryOf({ paneType: "path", plan: entryOf(FIRST) })])}`) }),
		pageFollowsActuality(),
		isCurrent(FIRST),
		click({ target: T["unification-entry-link"](entryOf(SECOND)) }),
		isCurrent(SECOND),
		goBack({}),
		isCurrent(FIRST),
		goForward({}),
		isCurrent(SECOND),
		reloadPage({}),
		isCurrent(SECOND),
		captures.inEachTheme(),
	],
};
