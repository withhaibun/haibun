import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport, type TKirejiStep } from "@haibun/core/kireji/derivations/withAction.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { TEST_CASE_KIND, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { VERDICT, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { CLASS_LABEL, NOTE_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { WAYPOINT_ENSURE_METHOD as ENSURE } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { CALL_OUTCOME, SETTINGS_GROUP, SHU_ATTR, SHU_TAG, STEP_DOMAINS_SAID } from "@haibun/shu/domains/elements.js";
import { GRAPH_EXPANSION_BLIP } from "@haibun/shu/domains/graph-blips.js";
import { FORM_CONTROLS, FORM_PARTS, VIEW_FORMS } from "@haibun/shu/page/graph/domains/views.js";
import { hashWithColumns } from "@haibun/shu/page/derivations/address.js";
import { columnEntryOf } from "@haibun/shu/page/derivations/pane-kinds.js";
import { criterionNodeId } from "@haibun/shu/page/derivations/project-criterion-path.js";
import { featureNodeId } from "@haibun/shu/page/derivations/project-domain-chain.js";
import { GOALS } from "@haibun/shu/page/derivations/unification-entries.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { callKey, createStepUI, holdsText, pageFollowsActuality, stateIs, stepCall, stepRun } from "@haibun/shu/test/step-ui.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import WebPlaywright from "@haibun/web-playwright";
import { page } from "@haibun/web-playwright/waypoints/backgrounds/page.feature.ts";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const { serveShuApp } = withAction(new ShuStepper());
const webPlaywright = new WebPlaywright();
const { gotoPage, click, press, selectionOption } = withAction(webPlaywright);
const { dismissStepCall, failsStepForm } = createStepUI(webPlaywright);
const { feature, scenario } = withAction(new Haibun());

const FEATURE = "Every row and every node opens what it stands for";
/** The step that compares a variable with a value. */
const IS = stepMethodName("VariablesStepper", "is");
const APP = `${configuredServiceHost()}/spa`;
/** The outcome of a waypoint whose wayfare doesn't reach it: the wayfare sets another value than the proof reads. */
const OUTCOME = "The shutter is open";
const entryOf = (outcome: string): string => recordCriterionAddress(waypointTestCase(outcome));
/** The goal whose row the feature opens: the domain of the image that a screenshot returns. */
const GOAL = "image-reference";
/** The domain of what `watch blips` returns, which a line of the feature produces. */
const PROVED_GOAL = "blip-watch";
const pathColumn = (plan: string): string => columnEntryOf({ paneType: "path", plan });
const typeColumn = (persistedAs: string): string => columnEntryOf({ paneType: "type", persistedAs });
const CHAIN = T["class-browser-steps"];
/** The page posts the blips it records in batches, so they arrive after the press that caused them. */
const BLIPS_ARRIVE = '"15s"';

/** Opens the column of the row `plan` from its name, whose graph runs from left to right. */
const opensRow = (plan: string): TKirejiStep[] => [
	click({ target: T["unification-entry-link"](plan) }),
	views.columnIsActive(quotedTerm(pathColumn(plan))),
	views.openGraphSettings(T.pane(pathColumn(plan)), SETTINGS_GROUP.layout),
	...FORM_PARTS.map((part) => views.controlShows(T.pane(pathColumn(plan)), T[FORM_CONTROLS[part].target], quotedTerm(String(VIEW_FORMS.lr[part])))),
	views.closeGraphSettings(T.pane(pathColumn(plan)), SETTINGS_GROUP.layout),
];
/** Fills the pane `plan` with its graph and returns the graph to its part, and states that each node stayed at its pixel both ways. */
const expandsInPlace = (plan: string): TKirejiStep[] => [
	views.graphIsAtRest(T.pane(pathColumn(plan))),
	`watch blips "${GRAPH_EXPANSION_BLIP}"`,
	`in ${T.pane(pathColumn(plan))}, click ${T["polymorphic-expand"]}`,
	`until some occurrence in watched blips is variable occurrence.expanded is "true" within ${BLIPS_ARRIVE}`,
	"page has settled",
	press({ key: '"Escape"' }),
	`until some occurrence in watched blips is variable occurrence.expanded is "false" within ${BLIPS_ARRIVE}`,
	'every occurrence in watched blips is variable occurrence.value is less than "0.01"',
];
/** Opens the node `id` of the domain chain from its reading, and closes the column `entry` that it opens. */
const opensNode = (id: string, entry: string): TKirejiStep[] => [
	views.openGraphNode(CHAIN, quotedTerm(id)),
	views.columnIsActive(quotedTerm(entry)),
	views.closeColumn(quotedTerm(entry)),
];
/** What a refusal's cause starts with where the call of `method` from its form was refused at `verdict`. */
const refusedAt = (verdict: TVerdict, method: string): string => `${verdict}: a call of ${method} from its form`;

export const features: TKirejiExport = {
	[FEATURE]: [
		feature({ feature: FEATURE }),
		"The Unification view lists what can be reached, and a graph draws how. A reader follows either to the thing itself: a row opens a column of its own, and a press on a node opens a live view or a form, whatever the node stands for.",

		scenario({ scenario: "Setup" }),
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "nodes-test"',
		wayfareHeading("Open the shutter"),
		'given shutter as "closed"',
		`waypoint ${OUTCOME} with variable shutter is "open"`,
		gotoPage({ name: quotedTerm(`${APP}${hashWithColumns([SHU_TAG.UNIFICATION])}`) }),
		pageFollowsActuality(),
		"take a screenshot",

		scenario({ scenario: "Rows of different types open the same column, whose graph runs from left to right" }),
		"A goal is a domain that a step returns, and a waypoint is a test case that a feature states. The name of each opens its column beside the view, and the graph in it runs from what is held, at the left, to what the row names.",
		views.openUnificationSection(quotedTerm(GOALS)),
		...opensRow(GOAL),
		"The graph takes a part of its column. Its corner control gives it the whole column, and Escape returns it. The camera draws the rest of the same picture around the part, so no node moves by a hundredth of a pixel.",
		...expandsInPlace(GOAL),
		views.openUnificationSection(quotedTerm(TEST_CASE_KIND.waypoint)),
		...opensRow(entryOf(OUTCOME)),
		...expandsInPlace(entryOf(OUTCOME)),
		views.showGraphReading(T.pane(pathColumn(entryOf(OUTCOME)))),
		views.graphListsNode(T.pane(pathColumn(entryOf(OUTCOME))), quotedTerm(criterionNodeId(entryOf(OUTCOME)))),
		views.putAwayGraphReading(T.pane(pathColumn(entryOf(OUTCOME)))),

		scenario({ scenario: "A refused ensure shows the verdict its proof gave" }),
		"A waypoint whose proof doesn't hold after its wayfare ran is refused. Another wayfare may still reach it, so its verdict is unknown, although the proof's own statement is refuted. The refusal states that verdict first. A statement that read another value is refuted, and its refusal says that.",
		click({ target: T["start-path"](`${entryOf(OUTCOME)}-0`) }),
		click({ target: stepRun(ENSURE, 0) }),
		stateIs(stepCall(ENSURE, 0), SHU_ATTR.CALL_OUTCOME, CALL_OUTCOME.error),
		holdsText(T["refusal-cause"], refusedAt(VERDICT.unknown, ENSURE), stepCall(ENSURE, 0)),
		"take a screenshot",
		click({ target: T["step-dismiss"](callKey(ENSURE, 0)) }),
		...failsStepForm(IS, refusedAt(VERDICT.refuted, IS), { what: quotedTerm("shutter"), value: quotedTerm(quotedTerm("open")) }),
		...dismissStepCall(IS),

		scenario({ scenario: "A proved goal draws the fact that proves it, which opens the step that produced it" }),
		"The feature watched the page's blips above, and that step returned a watch, so the watch's domain is a goal already proved. Its graph draws the fact, named by its step, and a press on it opens the step's record.",
		...opensRow(PROVED_GOAL),
		views.showGraphReading(T.pane(pathColumn(PROVED_GOAL))),
		views.openGraphNodeNamed(T.pane(pathColumn(PROVED_GOAL)), quotedTerm("step 0.")),
		views.columnIsActive(quotedTerm(`:${SEQ_PATH_LABEL}:`)),
		page.waitFor(T["step-detail"]),

		scenario({ scenario: "Each kind of node of the domain chain opens what it stands for" }),
		"The step domains of a type draw the domains that steps take and return, their fields and the features. A domain that is a goal opens its column, and any other opens its type. A composite is a domain, and its field opens the domain that it accepts. A feature opens the source of its file.",
		gotoPage({ name: quotedTerm(`${APP}${hashWithColumns([typeColumn(NOTE_LABEL)])}`) }),
		selectionOption({ option: quotedTerm(STEP_DOMAINS_SAID), field: T["class-browser-mode"] }),
		views.showGraphReading(CHAIN),
		...opensNode(GOAL, pathColumn(GOAL)),
		...opensNode("ontology-class", typeColumn(CLASS_LABEL)),
		...opensNode("ontology-class#name", typeColumn("persisted-type")),
		views.openGraphNode(CHAIN, quotedTerm(featureNodeId("/features/nodes.feature.ts", FEATURE))),
		views.columnIsActive(quotedTerm("modules/shu/tests/features/nodes.feature.ts")),
		"take a screenshot",
	],
};
