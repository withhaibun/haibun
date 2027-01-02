import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import type { TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import { CALL_OUTCOME, SETTINGS_GROUP, SHU_ATTR, SHU_TAG, SHU_VIEW_TITLE, TIME_SYNC_CLASS, screenshotLabel } from "@haibun/shu/domains/elements.js";
import { SHU_SYMBOLS } from "@haibun/shu/domains/symbols.js";
import { PANES, SHU_CONCERNS, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { writtenTargetOf } from "@haibun/core/lib/domains/domain-definition.js";
import {
	attributeMatches,
	carries,
	concernLocator,
	countsAtLeast,
	exceeds,
	holdsText,
	holdsTextOf,
	inState,
	lacks,
	pageFollowsActuality,
	readAtOnce,
	readsTextOf,
	shown,
	stateIs,
	tapAction,
	valueIs,
} from "@haibun/shu/test/step-ui.js";
import { CLICK_MODE, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_ROLE, roleTarget, TARGET_ORDINAL, type TElementState } from "@haibun/web-playwright/domains.js";
import { RAIL_POSITION_MAX } from "@haibun/shu/page/derivations/rail.js";
import { DRAWN_IN_MONOCHROME, READ_STATE, VIEW as LAYOUT } from "@haibun/shu/page/graph/domains/views.js";
import { GRAPH_FOLLOW, GRAPH_PARAM } from "@haibun/shu/page/domains/route.js";
import { FRAME_KIND } from "@haibun/core/lib/records/domains/axioms.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";

/** The locator of the page target `target`, such as one of `PANES`. A text that names no page target, such as a placeholder, has none. */
const targetLocator = (target: string): string | undefined => {
	const written = writtenTargetOf(target);
	return written === undefined ? undefined : concernLocator(written.concern, written.key === undefined ? undefined : { text: written.key, op: "=" });
};
/** The term a waypoint's outcome passes for the page target `target`: its locator, quoted. A placeholder or a quoted text passes as it is. */
const targetTerm = (target: string): string => {
	const locator = targetLocator(target);
	return locator === undefined ? target : `"${locator}"`;
};
/** A waypoint's placeholder for the view it reads in, which a feature names by its page target, such as one of `PANES`. */
const VIEW = "{view}";
/** The variable that holds the view a wayfare reads in, as a locator. */
const SHU_VIEW = "shu view";
/** The steps that run `steps` in `view`: a page target, or a placeholder, whose argument passes the view's locator as its value. */
const inView = (view: string, ...steps: string[]): string[] => [
	`given ${SHU_VIEW} as ${typedTerm(DOMAIN_PAGE_LOCATOR, targetLocator(view) ?? view)}`,
	...steps.map((step) => `in ${SHU_VIEW}, ${step}`),
];
/** The variable that holds the locator each wayfare composes, which it then waits for or presses. */
const TARGET = "shu view target";
/** The control that asks why, and the figure of a legend, each of which a wayfare presses before it waits for its target. */
const WHY = "shu view why";
const FIGURE = "shu view figure";
/** A wayfare that reads the whole page rather than one view. */
const PAGE = "the page";
const DOCUMENT = PANES.DOCUMENT;
/** The roles the library finds elements by, with the name each states. */
const ROLE = { button: "button", checkbox: "checkbox", option: "option", img: "img", dialog: "dialog", link: "link" } as const;
/** The state of a chip's box that a reader ticks. */
const CHECKED: TElementState = "checked";
/** The entry of a graph's reading that states it is the active node, which a role target doesn't filter by its state. */
const ACTIVE_ENTRY = `${concernLocator(T["polymorphic-a11y"])} ol > li > [aria-current='true']`;
/** The steps that name the keyed page target `target` by the variable `what`, which a wayfare's statements then name. */
const named = (what: string, target: string): string => `given ${what} as ${target}`;
/** The variable that holds the toggle a wayfare presses. */
const TOGGLE = "shu view toggle";
const toggled = (wayfare: string, target: string, attribute: typeof SHU_ATTR.ARIA_PRESSED | typeof SHU_ATTR.ARIA_EXPANDED, from: boolean, outcome: string): string[] =>
	proved(wayfare, [named(TOGGLE, target), ...inView(VIEW, stateIs(TOGGLE, attribute, String(from)), `click ${TOGGLE}`, stateIs(TOGGLE, attribute, String(!from)))], outcome);
/** Waits until the toggle `target` states `pressed` as `aria-pressed`. */
const pressedIs = (target: string, pressed: boolean): string => stateIs(target, SHU_ATTR.ARIA_PRESSED, String(pressed));
/** The waypoints of a settings group, opened and closed by its icon on the graph's head. */
const settingsGroup = (group: (typeof SETTINGS_GROUP)[keyof typeof SETTINGS_GROUP]): string[] => [
	...toggled(`Open the graph's ${group} settings`, T["polymorphic-settings"](group), SHU_ATTR.ARIA_EXPANDED, false, views.openGraphSettings(VIEW, group)),
	...toggled(`Close the graph's ${group} settings`, T["polymorphic-settings"](group), SHU_ATTR.ARIA_EXPANDED, true, views.closeGraphSettings(VIEW, group)),
];

/** The outcomes of shu's view waypoints, which a feature states and each waypoint below declares. A feature states that an outcome
 *  doesn't hold as `untilNotThat(<outcome>)`, which reads the waypoint's proof. */
export const views = {
	pageFollowsActuality,
	focusWithTab: (view: string) => `element ${targetTerm(view)} holds keyboard focus`,
	showsRowFirst: (view: string, row: string) => `view ${targetTerm(view)} shows row ${row} first`,
	showsRowContaining: (view: string, text: string) => `view ${targetTerm(view)} shows a row containing ${text}`,
	isAtItsEnd: (view: string) => `view ${targetTerm(view)} is scrolled to its end`,
	scrollToStart: (view: string) => `scroll view ${targetTerm(view)} to its start`,
	scrollToEnd: (view: string) => `scroll view ${targetTerm(view)} to its end`,
	railThumbTakesAPress: (view: string) => `rail thumb of view ${targetTerm(view)} takes a press`,
	dimsRowsPastCursor: (view: string) => `view ${targetTerm(view)} dims the rows past the time cursor`,
	moveCursorToFirstMoment: (view: string) => `move time cursor to the first moment of view ${targetTerm(view)}`,
	documentShowsScreenshot: (ordinal: string) => `document shows screenshot ${ordinal}`,
	expandFirstScreenshot: () => "expand the first screenshot of the document",
	expandedScreenshotShowsItsStep: () => "expanded screenshot shows the step that took it",
	arrowKeyMovesExpandedScreenshot: () => "arrow key moves the expanded screenshot to the next",
	expandedScreenshotTakesAPress: () => "expanded screenshot takes a press, which closes it",
	controlShows: (view: string, control: string, value: string) => `control ${targetTerm(control)} of view ${targetTerm(view)} shows ${value}`,
	controlIsTicked: (view: string, control: string) => `control ${targetTerm(control)} of view ${targetTerm(view)} is ticked`,
	columnIsActive: (match: string) => `column ${match} is active`,
	linkOpensColumn: (text: string, match: string, target: string) => `link ${text} in column ${match} opens column ${target}`,
	activateColumn: (match: string) => `activate column ${match}`,
	closeColumn: (match: string) => `close column ${match}`,
	drawColumnAsGraph: (match: string) => `draw the records of column ${match} as a graph`,
	showColumnDetails: (match: string) => `show the details of column ${match}`,
	queryLists: (type: string, id: string) => `query lists the ${type} individual ${id}`,
	readAnEarlierTurn: () => "read an earlier turn in the chat",
	chatShowsItsNewestTurn: () => "chat shows its newest turn",
	graphListsNode: (view: string, id: string) => `graph ${targetTerm(view)} lists node ${id}`,
	graphListsNodes: (view: string, count: string) => `graph ${targetTerm(view)} lists ${count} or more nodes`,
	showGraphReading: (view: string) => `show the reading of graph ${targetTerm(view)}`,
	putAwayGraphReading: (view: string) => `put away the reading of graph ${targetTerm(view)}`,
	openGraphNode: (view: string, id: string) => `open node ${id} in graph ${targetTerm(view)}`,
	openGraphEdge: (view: string, source: string, predicate: string, target: string) => `open edge ${predicate} from ${source} to ${target} in graph ${targetTerm(view)}`,
	openGraphNodeNamed: (view: string, name: string) => `open the node named ${name} in graph ${targetTerm(view)}`,
	hoverGraphNode: (view: string, id: string) => `point at node ${id} in graph ${targetTerm(view)}`,
	hoverGraphNodeNamed: (view: string, name: string) => `point at the node named ${name} in graph ${targetTerm(view)}`,
	openActiveGraphNode: (view: string) => `open the active node in graph ${targetTerm(view)}`,
	graphNodeIsActive: (view: string, id: string) => `node ${id} of graph ${targetTerm(view)} is active`,
	graphShowsActiveNode: (view: string) => `graph ${targetTerm(view)} shows an active node`,
	graphNodeHoldsState: (view: string, id: string, state: string) => `node ${id} of graph ${targetTerm(view)} holds state ${state}`,
	graphNodeIsDimmed: (view: string, id: string) => `node ${id} of graph ${targetTerm(view)} is dimmed`,
	graphNodeIsOutsideViewport: (view: string, id: string) => `node ${id} of graph ${targetTerm(view)} is outside the viewport`,
	graphNodeIsDrawnTallerThan: (view: string, id: string, px: string) => `node ${id} of graph ${targetTerm(view)} is drawn taller than ${px} px`,
	turnWheelOverGraph: (view: string, deltaY: string, across: string, down: string) => `turn the wheel ${deltaY} over graph ${targetTerm(view)} at ${across},${down}`,
	dragGraph: (view: string, across: string, down: string, dx: string, dy: string) => `pan graph ${targetTerm(view)} from ${across},${down} by ${dx},${dy}`,
	graphDimsNodes: (view: string) => `graph ${targetTerm(view)} dims the nodes outside its focus`,
	graphNodeReads: (view: string, id: string, label: string) => `node ${id} of graph ${targetTerm(view)} reads ${label}`,
	graphNodeIsLabelled: (view: string, id: string, label: string) => `node ${id} of graph ${targetTerm(view)} is labelled ${label}`,
	graphShowsGroup: (view: string, title: string) => `graph ${targetTerm(view)} shows group ${title}`,
	/** A graph's reading lists groups. The reading's list of groups is one on the page, so the outcome doesn't name a view. */
	graphGroupsNodes: "the graph's reading groups its nodes",
	groupGraphBy: (view: string, axis: string) => `group graph ${targetTerm(view)} by ${axis}`,
	graphReadsActor: (view: string, name: string) => `graph ${targetTerm(view)} reads actor ${name}`,
	graphReadsEdge: (view: string, predicate: string) => `graph ${targetTerm(view)} reads an edge ${predicate}`,
	graphFilterReads: (view: string, type: string, text: string) => `the filter of graph ${targetTerm(view)} reads ${type} as ${text}`,
	graphIsAtRest: (view: string) => `graph ${targetTerm(view)} is at rest`,
	graphIsMonochrome: (view: string) => `graph ${targetTerm(view)} is drawn in monochrome`,
	graphPlacesRecords: (view: string, count: string) => `graph ${targetTerm(view)} places ${count} records on its calendar`,
	graphTotalsEffort: (view: string, effort: string) => `graph ${targetTerm(view)} totals ${effort} of effort`,
	graphForecastsFinish: (view: string, day: string, figures: string) => `graph ${targetTerm(view)} forecasts its finish ${day} from ${figures}`,
	graphFigureLists: (view: string, figure: string, total: string) => `figure ${figure} of graph ${targetTerm(view)} lists ${total}`,
	graphFollows: (view: string) => `graph ${targetTerm(view)} follows its active node`,
	setGraphFollows: (state: string) => `turn the graph's follow control ${state}`,
	showRecordOnGlobe: (label: string, id: string) => `show ${label} ${id} on the globe`,
	openGraphSettings: (view: string, group: string) => `open the ${group} settings of graph ${targetTerm(view)}`,
	closeGraphSettings: (view: string, group: string) => `close the ${group} settings of graph ${targetTerm(view)}`,
	saveGraphScene: (view: string, name: string) => `save the scene of graph ${targetTerm(view)} as ${name}`,
	graphOffersScene: (view: string, name: string) => `graph ${targetTerm(view)} offers scene ${name}`,
	returnGraphToScene: (view: string, name: string) => `return graph ${targetTerm(view)} to scene ${name}`,
	graphShowsScene: (view: string, name: string) => `graph ${targetTerm(view)} shows scene ${name}`,
	openGraphFilterRow: (view: string, name: string) => `open the ${name} row of the filter of graph ${targetTerm(view)}`,
	toggleGraphChip: (view: string, name: string) => `toggle chip ${name} of graph ${targetTerm(view)}`,
	openGraphChip: (view: string, name: string) => `open the panel of chip ${name} of graph ${targetTerm(view)}`,
	closeGraphChip: (view: string, name: string) => `close the panel of chip ${name} of graph ${targetTerm(view)}`,
	chooseValue: (option: string, field: string) => `choose the value at ${targetTerm(option)} of the field at ${targetTerm(field)}`,
	graphChipIsTicked: (view: string, name: string) => `chip ${name} of graph ${targetTerm(view)} is ticked`,
	pointAtGraphChip: (view: string, name: string) => `point at chip ${name} of graph ${targetTerm(view)}`,
	pointAtGraphHead: (view: string) => `point at the head of graph ${targetTerm(view)}`,
	openGraphAxioms: (view: string) => `open the axioms of graph ${targetTerm(view)} in a pane of their own`,
	axiomsPaneIsOn: (line: string) => `the axioms pane is on line ${line}`,
	showGraphDL: (view: string) => `show the DL view of graph ${targetTerm(view)}`,
	putAwayGraphDL: (view: string) => `put away the DL view of graph ${targetTerm(view)}`,
	graphNodeCarries: (view: string, id: string, axiom: string) => `node ${id} of graph ${targetTerm(view)} carries ${axiom}`,
	openStepInput: () => "open the actions bar's step input",
	enterInStepInput: (statement: string) => `enter ${statement} in the actions bar's step input`,
	runLastStepForm: () => "run the last step form in the actions bar",
	lastStepFormRefuses: (cause: string) => `run the last step form in the actions bar, which refuses it as ${cause}`,
	openUnificationSection: (section: string) => `open the ${section} section of the unification`,
	askWhy: (view: string) => `ask why in ${targetTerm(view)}, which opens the frames of its proof`,
};

/** The steps a wayfare runs on the locator it composes, each written before the locator but the scroll and the wait until gone. */
type TOnTarget = "wait for" | typeof CLICK_MODE.accessibility | "scroll up a screen" | "wait until gone";
const activate = (target: string): string => `click ${target} using ${CLICK_MODE.accessibility}`;
const onTarget = (step: TOnTarget): string => {
	if (step === "scroll up a screen") return `scroll ${TARGET} up a screen`;
	if (step === "wait until gone") return `wait until ${TARGET} is gone`;
	if (step === CLICK_MODE.accessibility) return activate(TARGET);
	return `${step} ${TARGET}`;
};

/** A wayfare `wayfare` that proves `statements` and states the waypoint whose outcome is `outcome`, with `proof` where one is stated:
 *  a statement that reads the outcome's state at once, which a negation of the waypoint reads in place of running the wayfare. */
const proved = (wayfare: string, statements: readonly string[], outcome: string, proof?: string): string[] => [
	wayfareHeading(wayfare),
	...statements,
	proof === undefined ? `waypoint ${outcome}` : `waypoint ${outcome} with ${proof}`,
];
/** A proof that reads `statement` within the view `{view}`. */
const inViewAtOnce = (statement: string): string => `in ${typedTerm(DOMAIN_PAGE_LOCATOR, VIEW)}, ${statement}`;
/** The locator of the entry of the node `{id}` in a graph's reading. */
const NODE_LOCATOR = concernLocator(SHU_CONCERNS["graph-node"], { text: "{id}", op: "=" });
/** The label of the chip of the node `{id}`, which the node's entry in a graph's reading holds beside its type and its states. */
const LABEL_LOCATOR = `${NODE_LOCATOR} ${concernLocator(SHU_CONCERNS["graph-node-label"])}`;
/** The entry of the node `{id}` in a graph's reading, named in place. */
const NODE_IN_PLACE = typedTerm(DOMAIN_PAGE_LOCATOR, NODE_LOCATOR);
/** The element whose locator is `locator` and whose text holds `text`, named in place, where `text` holds a placeholder among other
 *  words, which a quoted text doesn't fill. */
const holdingInPlace = (locator: string, text: string): string => typedTerm(DOMAIN_PAGE_LOCATOR, `${locator}:has-text('${text}')`);
/** The first entry of a graph's reading whose name holds `{name}`, in the variable `TARGET`. */
const NODE_BY_NAME = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_ROLE, roleTarget(ROLE.button, "{name}", { position: TARGET_ORDINAL.first }))}`;
/** The chip of a graph's filter whose box is named `{name}`, the name of what it shows, whatever its count, in the variable
 *  `TARGET`. The name is whole, since one type's name can hold another's. */
const CHIP = roleTarget(ROLE.checkbox, "{name}", { exactly: true });
/** The body of a chip of a graph's filter, which opens the chip's panel, by the name of what the chip shows, in the variable `TARGET`. The
 *  body's own accessible name holds its count and its states' words, which change, so the body isn't located by that name. */
const CHIP_BODY_NAMED = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, concernLocator(SHU_CONCERNS["chip-group-body"], { text: "{name}", op: "=" }))}`;
const CHIP_NAMED = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_ROLE, CHIP)}`;
/** The variable that holds the entry of the node `{id}` in a graph's reading, set by `NODE_NAMED`. */
const NODE = "shu graph node";
/** The variable that holds the count of the chip `{type}` of a graph's filter, set by `COUNT_NAMED`. */
const COUNT = "shu graph chip count";
/** A figure of a calendar's legend, by its name, and the total a column states of the records it lists. */
const FIGURE_LOCATOR = concernLocator(SHU_CONCERNS["polymorphic-axis-figure"], { text: "{figure}", op: "=" });
const TOTAL_LOCATOR = `${concernLocator(SHU_CONCERNS["query-total"])}:text-is('{total}')`;
const COUNT_LOCATOR = concernLocator(SHU_CONCERNS["chip-group-count"], { text: "{type}", op: "=" });
const COUNT_NAMED = `given ${COUNT} as ${typedTerm(DOMAIN_PAGE_LOCATOR, COUNT_LOCATOR)}`;
/** The variables that hold the controls a filter column and a graph's filter press, to draw a column's records and to draw every record. */
const DRAW = "shu graph draw control";
const NODE_NAMED = `given ${NODE} as ${typedTerm(DOMAIN_PAGE_LOCATOR, NODE_LOCATOR)}`;
const EDGE_NAMED = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_ROLE, roleTarget(ROLE.button, "read edge {predicate} from {source} to {target}", { exactly: true }))}`;
/** The attribute a graph's reading carries while it is shown. */
const READING_SHOWN = "data-shown";
/** The reading of a graph where it shows beside the picture. */
const READING_IN_PLACE = readAtOnce.present(typedTerm(DOMAIN_PAGE_LOCATOR, `${concernLocator(SHU_CONCERNS["polymorphic-a11y"])}[${READING_SHOWN}]`));
/** The steps that press a graph's reading control, once the graph has it, where `condition` holds. */
const pressesReading = (condition: string): string[] => inView(VIEW, `wait for ${T["polymorphic-read"]}`, `if ${condition} then click ${T["polymorphic-read"]}`);
/** The text a wayfare expects, composed where it holds a placeholder among other words, which a quoted text doesn't fill. */
const EXPECTED = "shu expected text";
const expecting = (template: string): string => `given ${EXPECTED} as "${template}"`;
/** The label of a node's entry in a graph's reading, which reads its chip's label. */
const NODE_LABEL = "{label}";
/** The start of an edge's line in a graph's reading, which reads its predicate before its target. */
const EDGE_LABEL = "{predicate} → ";
/** A node's entry of the reading states each state as a chip after its chip's text, as "a@test.com dimmed". */
const DIMMED_STATE = READ_STATE.dimmed;
/** The state a node's entry of the reading states while the picture doesn't show the node. */
const OUTSIDE_VIEWPORT = READ_STATE.outsideViewport;
/** The canvas a graph draws its picture on, in the variable `TARGET`, which a wheel and a drag reach as a reader's pointer does. */
const GRAPH_CANVAS = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${SHU_TAG.GRAPH_SCENE} canvas`)}`;
/** The chip of the state `{state}` in the entry of the node `{id}` of a graph's reading. */
const STATE_LOCATOR = `${NODE_LOCATOR} [data-state='{state}']`;
/** Proves `statements` about the reading of the graph in `{view}`, stated as the waypoint whose outcome is `outcome`, with `proof`
 *  where one is stated. Its entries' page targets are unique on the page, so the statements read them directly. */
const inReading = (wayfare: string, statements: readonly string[], outcome: string, proof?: string): string[] => proved(wayfare, statements, outcome, proof);
/** A wayfare that composes a locator from `selector` and runs `step` on it within `view`, or within the page, stated as the
 *  waypoint whose outcome is `outcome`, with `proof` where one is stated. */
const within = (wayfare: string, view: string, selector: string, step: TOnTarget, outcome: string, proof?: string): string[] =>
	proved(wayfare, [`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, selector)}`, ...(view === PAGE ? [onTarget(step)] : inView(view, onTarget(step)))], outcome, proof);

/** The column strip, which states its active pane's key, and the first pane whose key holds `{match}`, in `TARGET`, with the label
 *  in its head, which activates the pane where a reader presses it. */
const STRIP = T["column-strip"];
const PANE_CONCERN = SHU_CONCERNS.pane;
const PANE_LABEL = "shu pane label";
const paneMatching = [
	`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${TARGET_ORDINAL.first}${concernLocator(PANE_CONCERN, { text: "{match}", op: "*=" })}`)}`,
	`given ${PANE_LABEL} as ${TARGET_ORDINAL.first}${T["pane-label"]}`,
];
/** The link named `{text}` within a column, which a wayfare presses in the column `paneMatching` names. */
const LINK_NAMED = "shu link";
const linkNamed = `given ${LINK_NAMED} as ${typedTerm(DOMAIN_PAGE_ROLE, roleTarget(ROLE.link, "{text}", { position: TARGET_ORDINAL.first }))}`;
/** The option of the scene picker named `{name}`, a scene a graph offers, in the variable `TARGET`. An option of a closed select
 *  isn't shown, so a wayfare counts it in place of waiting for it to show. */
const SCENE_NAMED = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_ROLE, roleTarget(ROLE.option, "{name}", { exactly: true }))}`;
/** The steps that find the scene `{name}` among those the scene picker offers. */
const sceneOffered = [SCENE_NAMED, `in ${T["polymorphic-scene-picker"]}, ${countsAtLeast(TARGET, "1")}`];
/** The section `{section}` of the Unification view, whose summary a reader presses to open it. */
const SECTION_LOCATOR = concernLocator(SHU_CONCERNS["unification-section"], { text: "{section}", op: "=" });
const OPEN_SECTION = "shu open section";
/** The row `{name}` of a graph's filter, whose summary a reader presses to show its chips. */
const FILTER_ROW_LOCATOR = concernLocator(SHU_CONCERNS["graph-filter-row"], { text: "{name}", op: "=" });
/** The steps that open the disclosure at `locator` by a press on its summary where it is closed, each read as `within` places it. */
const opensDisclosure = (locator: string, within: (...steps: string[]) => string[] = (...steps) => steps): string[] => [
	`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${locator} > summary`)}`,
	`given ${OPEN_SECTION} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${locator}[open]`)}`,
	...within(`wait for ${TARGET}`, `if not that ${readAtOnce.present(OPEN_SECTION)} then click ${TARGET}`, `wait for ${OPEN_SECTION}`),
];
/** The rail's head, which states the first row on screen, and the rail, which states its position as a scrollbar. */
const FIRST_ROW = T["scrollbar-pos-top"];
const RAIL = T["scrollbar-rail"];
/** The control whose locator a waypoint passes as `{control}`, in the variable `TARGET`. */
const CONTROL_NAMED = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, "{control}")}`;
/** The document's screenshot at `position`, counted from 1, by the name its image takes, in the variable `TARGET`. */
const screenshotNamed = (position: string): string => `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_ROLE, roleTarget(ROLE.img, screenshotLabel(position), { exactly: true }))}`;
/** The screenshot a reader expanded, a dialog over the document. Its image is slotted into the dialog, outside the dialog's own
 *  tree, so a step presses the dialog, which its image fills, in place of the image within it. */
const EXPANDED = "shu expanded screenshot";
/** The expanded screenshot, the one named `name` where one is stated. */
const expandedNamed = (name?: string): string =>
	`given ${EXPANDED} as ${typedTerm(DOMAIN_PAGE_ROLE, name === undefined ? ROLE.dialog : roleTarget(ROLE.dialog, name, { exactly: true }))}`;
/** The actions bar's last step form, the newest a reader entered, and the control that runs it, which a wayfare names in it. */
const LAST_FORM = "shu last step form";
const RUN_CONTROL = "shu step form's run";
const lastStepForm = [
	`given ${LAST_FORM} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${TARGET_ORDINAL.last}${SHU_TAG.STEP_CALLER}`)}`,
	`given ${RUN_CONTROL} as ${typedTerm(DOMAIN_PAGE_LOCATOR, concernLocator(SHU_CONCERNS["step-run"]))}`,
];
/** The step that runs the last step form. */
const runsLastStepForm = `in ${PANES.ACTIONS}, in ${LAST_FORM}, click ${RUN_CONTROL}`;

export const backgrounds: TKirejiExport = {
	"Shu views": [
		"A page that a site serves follows actuality once its stream of actuality's events opens: its main area is busy until then, or until the page states the site's refusal of its stream and why. A view a step shows reaches only a page that follows, since the stream sends the events after the page connects.",
		...proved("Read that the page follows actuality", [stateIs(T.main, SHU_ATTR.ARIA_BUSY, "false"), `wait until ${T["stream-refused"]} is gone`], views.pageFollowsActuality()),
		wayfareHeading("Move keyboard focus with Tab"),
		'press "Tab"',
		`waypoint ${views.focusWithTab(VIEW)} with variable ${typedTerm(DOMAIN_PAGE_LOCATOR, VIEW)}.focused is "true"`,
		"The actions bar opens from its strip by a press on its title, and its Step mode shows the step input, which lists the steps the page's key may call. The strip's header has no box of its own, so a press on it is taken by its first control, which is the title only where the bar doesn't show its column's actions.",
		...proved(
			"Open the step input",
			[
				`in ${PANES.ACTIONS}, wait for ${T["browser-column"]}`,
				`in ${PANES.ACTIONS}, click ${T["pane-label"]}`,
				`wait for ${T["mode-select"]}`,
				`select "Step" for ${T["mode-select"]}`,
				`wait for ${T["step-select"]}`,
			],
			views.openStepInput(),
		),
		"The actions bar's step input takes a whole statement, such as `given greeting as \"hello\"`. It opens the form of the step the statement names, with the statement's values in its inputs, and the form runs that step.",
		...proved(
			"Enter a statement in the step input",
			[`enter {statement} into ${T["step-select"]}`, 'press "Enter"', ...lastStepForm, `in ${PANES.ACTIONS}, in ${LAST_FORM}, wait for ${RUN_CONTROL}`],
			views.enterInStepInput("{statement}"),
		),
		...proved(
			"Run the last step form",
			[...lastStepForm, runsLastStepForm, stateIs(LAST_FORM, SHU_ATTR.CALL_OUTCOME, CALL_OUTCOME.result, PANES.ACTIONS)],
			views.runLastStepForm(),
		),
		"A refused call states its cause in the form, which a feature reads by the refusal's cause.",
		...proved(
			"Run the last step form to its refusal",
			[...lastStepForm, runsLastStepForm, holdsTextOf(T["refusal-cause"], "{cause}", `${PANES.ACTIONS}, in ${LAST_FORM}`)],
			views.lastStepFormRefuses("{cause}"),
		),
		"A refused step, a step's result and a step's record offer why, which opens the proof actuality recorded for the step as frames in the axioms pane: each record of the proof with its line, its verdict and the actions that allowed it.",
		...proved(
			"Ask why",
			[
				`given ${WHY} as ${TARGET_ORDINAL.last}${T.why}`,
				...inView(VIEW, `click ${WHY}`),
				`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${TARGET_ORDINAL.first}${concernLocator(SHU_CONCERNS["graph-source-line"], { text: `${FRAME_KIND.individual} `, op: "*=" })}`)}`,
				`wait for ${TARGET}`,
			],
			views.askWhy(VIEW),
		),

		"A view's rail states the first row on screen at its head, which a reader reads as where the view is in the column.",
		...proved(
			"Read the first row on screen",
			inView(VIEW, readsTextOf(FIRST_ROW, '"{row}"')),
			views.showsRowFirst(VIEW, "{row}"),
			inViewAtOnce(readAtOnce.readsText(FIRST_ROW, '"{row}"')),
		),

		"A row a view shows holds text a reader reads.",
		...within("Read a row's text", "{view}", `:text("{text}")`, "wait for", views.showsRowContaining(VIEW, "{text}")),

		"A rail states its position as a scrollbar does to assistive technology, and states its maximum only where the view shows its last row.",
		...proved("Read the rail's position", [...inView(VIEW, stateIs(RAIL, SHU_ATTR.ARIA_VALUE_NOW, String(RAIL_POSITION_MAX)))], views.isAtItsEnd(VIEW)),

		"A reader presses the rail's position glyphs to reach the column's first or last row.",
		...proved("Press the rail's start", inView(VIEW, `click "${SHU_SYMBOLS.toStart.title}" by title`), views.scrollToStart(VIEW)),
		...proved("Press the rail's end", inView(VIEW, `click "${SHU_SYMBOLS.toEnd.title}" by title`), views.scrollToEnd(VIEW)),

		"A reader grabs the rail's thumb to drag it, so a press at its middle reaches the thumb and not a mark drawn over it.",
		...proved("Press the rail's thumb", inView(VIEW, `click ${T["scrollbar-thumb"]}`), views.railThumbTakesAPress(VIEW)),

		"A view that follows the time cursor dims each row recorded after the cursor's moment, and a row's moment moves the cursor.",
		...within("Read the dimmed rows", "{view}", `.${TIME_SYNC_CLASS.FUTURE}`, "wait for", views.dimsRowsPastCursor(VIEW)),
		...proved("Press a row's moment", [`given ${TARGET} as ${TARGET_ORDINAL.first}${T.moment}`, ...inView(VIEW, `click ${TARGET}`)], views.moveCursorToFirstMoment(VIEW)),

		"The document shows actuality's screenshots as tiles, each once the page has read its artifact. A reader expands one over the column, where it is captioned with the step that took it and the arrow keys move through actuality's screenshots.",
		...proved("Read a screenshot", [screenshotNamed("{ordinal}"), ...inView(DOCUMENT, carries(TARGET, "src"))], views.documentShowsScreenshot("{ordinal}")),
		...proved("Expand a screenshot", [screenshotNamed("1"), ...inView(DOCUMENT, `click ${TARGET}`)], views.expandFirstScreenshot()),
		...proved("Read the expanded caption", inView(DOCUMENT, shown(T["doc-step-caption"])), views.expandedScreenshotShowsItsStep()),
		...proved(
			"Move to the next screenshot",
			['press "ArrowRight"', expandedNamed(screenshotLabel(2)), ...inView(DOCUMENT, `wait for ${EXPANDED}`)],
			views.arrowKeyMovesExpandedScreenshot(),
		),
		...proved("Press the expanded screenshot", [expandedNamed(), ...inView(DOCUMENT, `click ${EXPANDED}`)], views.expandedScreenshotTakesAPress()),

		"A view's controls show what a reader chose: the option a select holds, and whether a box is ticked.",
		...proved("Read a control's option", [CONTROL_NAMED, ...inView(VIEW, valueIs(TARGET, '"{value}"'))], views.controlShows(VIEW, "{control}", "{value}")),
		...proved("Read a ticked control", [CONTROL_NAMED, ...inView(VIEW, inState(TARGET, CHECKED, true))], views.controlIsTicked(VIEW, "{control}")),

		"Every view shows in a column of the strip, which its address segment names. A press on a column's label makes it the active column, its close control removes it from the strip, and its inspect tap action shows its details, its schema and its summary, and what it states beyond its reading.",
		...proved("Read the active column", [attributeMatches(STRIP, SHU_ATTR.ACTIVE_PANE, "*{match}*")], views.columnIsActive("{match}")),
		...proved("Press a column's label", [...paneMatching, `in ${TARGET}, click ${PANE_LABEL}`], views.activateColumn("{match}")),
		"A link in a column's text opens what it names as a column of the strip, which becomes the active column, so the page the reader reads stays.",
		...proved(
			"Follow a link in a column",
			[...paneMatching, linkNamed, `in ${TARGET}, click ${LINK_NAMED}`, attributeMatches(STRIP, SHU_ATTR.ACTIVE_PANE, "*{target}*")],
			views.linkOpensColumn("{text}", "{match}", "{target}"),
		),
		"A filter column offers its records as a graph: the control draws the graph's sample of the column's type narrowed to the records its field value selects.",
		...proved(
			"Draw a column's records as a graph",
			[...paneMatching, `given ${DRAW} as ${T["filter-draw-graph"]}`, `in ${TARGET}, click ${DRAW}`],
			views.drawColumnAsGraph("{match}"),
		),
		...proved(
			"Close a column",
			[...paneMatching, ...tapAction(T["tap-action-close"]), `in ${TARGET}, click ${PANE_LABEL}`, `wait until ${TARGET} is gone`],
			views.closeColumn("{match}"),
		),
		...proved(
			"Inspect a column",
			[...paneMatching, ...tapAction(T["tap-action-inspect"]), `in ${TARGET}, click ${PANE_LABEL}`, `in ${TARGET}, wait for ${T["pane-declaration"]}`],
			views.showColumnDetails("{match}"),
		),

		"The Unification view lists its entries in sections. A section of many entries shows its summary alone until a reader presses it, so a feature opens a section before it names an entry of it, and a section that is open stays open.",
		...proved("Open a section of the unification", opensDisclosure(SECTION_LOCATOR), views.openUnificationSection("{section}")),

		"The query lists each individual it matches as a row that carries the individual's type and id.",
		...within("Read a listed individual", PAGE, `[data-persisted-as="{type}"][data-individual-id="{id}"]`, "wait for", views.queryLists("{type}", "{id}")),

		"A graph view opens the axioms of what it shows in a pane of their own, in Manchester syntax with their DL notation, a frame for each class, property and record, through the step that describes the graph on the server. The graph view stays whole beside it.",
		...proved(
			"Open a graph's axioms in a pane",
			[
				...inView(VIEW, `click ${T["polymorphic-axioms"]}`),
				`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${TARGET_ORDINAL.first}${concernLocator(SHU_CONCERNS["graph-source-line"])}`)}`,
				`wait for ${TARGET}`,
				`in ${SHU_VIEW}, wait until ${T["graph-source-lines"]} is gone`,
			],
			views.openGraphAxioms(VIEW),
		),
		...proved(
			"Read the axioms pane's line",
			[
				`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, concernLocator(SHU_CONCERNS["graph-source-line"], { text: "{line}", op: "=" }))}`,
				stateIs(TARGET, SHU_ATTR.ARIA_CURRENT, "true"),
			],
			views.axiomsPaneIsOn("{line}"),
		),
		"A graph view's DL view draws the same nodes and edges with the axioms the ontology states of them: a class its superclasses, an edge its property's domain and range, and a record the type it asserts (∈) and the types the ontology entails (⊨ ∈). A node or an edge a reader chooses in it opens the frame that states it in the axioms pane.",
		...toggled("Show a graph's DL view", T["polymorphic-dl"], SHU_ATTR.ARIA_PRESSED, false, views.showGraphDL(VIEW)),
		...toggled("Put a graph's DL view away", T["polymorphic-dl"], SHU_ATTR.ARIA_PRESSED, true, views.putAwayGraphDL(VIEW)),
		...inReading(
			"Read a node's state",
			[`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, STATE_LOCATOR)}`, `wait for ${TARGET}`],
			views.graphNodeHoldsState(VIEW, "{id}", "{state}"),
			readAtOnce.present(typedTerm(DOMAIN_PAGE_LOCATOR, STATE_LOCATOR)),
		),
		...inReading("Read a node's axiom", [NODE_NAMED, holdsText(NODE, "{axiom}")], views.graphNodeCarries(VIEW, "{id}", "{axiom}")),

		"A graph view reads its graph as a document beside the picture: an entry for each node it draws, which names the node as its chip reads, opens it, and states the node active, dimmed or pinned as the picture shows it, the title of each box it draws around a group, and each lifeline a view built on actors draws. The document is busy while what the graph shows still changes.",
		...inReading("Read a node of a graph", [NODE_NAMED, `wait for ${NODE}`], views.graphListsNode(VIEW, "{id}"), readAtOnce.present(NODE_IN_PLACE)),
		...inReading("Read how many nodes a graph draws", [countsAtLeast(T["graph-node-line"], "{count}")], views.graphListsNodes(VIEW, "{count}")),
		...inReading("Show a graph's reading", [...pressesReading(`not that ${READING_IN_PLACE}`), carries(T["polymorphic-a11y"], READING_SHOWN)], views.showGraphReading(VIEW)),
		...inReading("Put a graph's reading away", [...pressesReading(READING_IN_PLACE), lacks(T["polymorphic-a11y"], READING_SHOWN)], views.putAwayGraphReading(VIEW)),
		...inReading("Open a node from a graph's reading", [NODE_NAMED, activate(NODE)], views.openGraphNode(VIEW, "{id}")),
		...inReading("Open an edge from a graph's reading", [EDGE_NAMED, activate(TARGET)], views.openGraphEdge(VIEW, "{source}", "{predicate}", "{target}")),
		...inReading("Point at a node from a graph's reading", [NODE_NAMED, `hover over ${NODE}`], views.hoverGraphNode(VIEW, "{id}")),
		...inReading("Open a node by its name", [NODE_BY_NAME, ...inView(VIEW, activate(TARGET))], views.openGraphNodeNamed(VIEW, "{name}")),
		...inReading("Point at a node by its name", [NODE_BY_NAME, ...inView(VIEW, `hover over ${TARGET}`)], views.hoverGraphNodeNamed(VIEW, "{name}")),
		...within("Open a graph's active node", "{view}", ACTIVE_ENTRY, CLICK_MODE.accessibility, views.openActiveGraphNode(VIEW)),
		...inReading("Read a graph's active node", [NODE_NAMED, carries(NODE, SHU_ATTR.ARIA_CURRENT)], views.graphNodeIsActive(VIEW, "{id}")),
		...within(
			"Read that a graph shows an active node",
			"{view}",
			ACTIVE_ENTRY,
			"wait for",
			views.graphShowsActiveNode(VIEW),
			inViewAtOnce(readAtOnce.shown(typedTerm(DOMAIN_PAGE_LOCATOR, ACTIVE_ENTRY), true)),
		),
		...inReading(
			"Read a dimmed node",
			[NODE_NAMED, holdsText(NODE, DIMMED_STATE)],
			views.graphNodeIsDimmed(VIEW, "{id}"),
			readAtOnce.holdsText(NODE_IN_PLACE, `"${DIMMED_STATE}"`),
		),
		"A reader moves the camera with the pointer: the wheel zooms toward the point under the pointer, and a drag pans, apart from a drag of the bar a view that reschedules has open, which moves the bar. The reading states each node the picture doesn't show once the camera rests.",
		...proved(
			"Turn the wheel over a graph",
			[GRAPH_CANVAS, ...inView(VIEW, `wheel {deltaY} over ${TARGET} at {across},{down}`)],
			views.turnWheelOverGraph(VIEW, "{deltaY}", "{across}", "{down}"),
		),
		...proved("Drag a graph", [GRAPH_CANVAS, ...inView(VIEW, `drag ${TARGET} at {across},{down} by {dx},{dy}`)], views.dragGraph(VIEW, "{across}", "{down}", "{dx}", "{dy}")),
		...inReading(
			"Read a node outside the viewport",
			[NODE_NAMED, holdsText(NODE, OUTSIDE_VIEWPORT)],
			views.graphNodeIsOutsideViewport(VIEW, "{id}"),
			readAtOnce.holdsText(NODE_IN_PLACE, `"${OUTSIDE_VIEWPORT}"`),
		),
		"The reading states on each node's entry the height in px the picture draws the node at once the camera rests, so a zoom is read as the change in height a person sees.",
		...inReading(
			"Read that a node is drawn taller than a height",
			[NODE_NAMED, exceeds(NODE, SHU_ATTR.DATA_DRAWN_HEIGHT, "{px}")],
			views.graphNodeIsDrawnTallerThan(VIEW, "{id}", "{px}"),
			readAtOnce.exceeds(NODE_IN_PLACE, SHU_ATTR.DATA_DRAWN_HEIGHT, "{px}"),
		),
		...inReading("Read that a graph dims what is outside its focus", [holdsText(T["polymorphic-a11y"], DIMMED_STATE)], views.graphDimsNodes(VIEW)),
		...inReading(
			"Read what a node's chip reads",
			[NODE_NAMED, expecting(NODE_LABEL), holdsTextOf(NODE, EXPECTED)],
			views.graphNodeReads(VIEW, "{id}", "{label}"),
			readAtOnce.present(holdingInPlace(NODE_LOCATOR, NODE_LABEL)),
		),
		"An entry holds the chip's label beside the node's type, group and states, so a text among its words can be part of a longer one, as 5 is of 2025. A chip's label is read whole from its own element.",
		...inReading(
			"Read the label of a node's chip",
			[`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, LABEL_LOCATOR)}`, readsTextOf(TARGET, '"{label}"')],
			views.graphNodeIsLabelled(VIEW, "{id}", "{label}"),
			readAtOnce.readsText(typedTerm(DOMAIN_PAGE_LOCATOR, LABEL_LOCATOR), '"{label}"'),
		),
		...inReading("Read a group's box", [holdsText(T["polymorphic-a11y-groups"], "{title}")], views.graphShowsGroup(VIEW, "{title}")),
		...inReading("Read that a graph groups its nodes", [shown(T["polymorphic-a11y-groups"])], views.graphGroupsNodes, readAtOnce.shown(T["polymorphic-a11y-groups"], true)),
		...inReading("Read a lifeline", [holdsText(T["polymorphic-a11y-lanes"], "{name}")], views.graphReadsActor(VIEW, "{name}")),
		...inReading(
			"Read an edge",
			[expecting(EDGE_LABEL), holdsTextOf(T["polymorphic-a11y"], EXPECTED)],
			views.graphReadsEdge(VIEW, "{predicate}"),
			readAtOnce.present(holdingInPlace(concernLocator(SHU_CONCERNS["polymorphic-a11y"]), EDGE_LABEL)),
		),
		...inReading("Read that a graph is at rest", [stateIs(T["polymorphic-a11y"], SHU_ATTR.ARIA_BUSY, "false")], views.graphIsAtRest(VIEW)),
		"A graph drawn in monochrome shows each mark in the theme's foreground on its background, so its reading states the mode, as each type is then distinguished by its badge and its group.",
		...inReading("Read that a graph is drawn in monochrome", [holdsText(T["polymorphic-a11y"], DRAWN_IN_MONOCHROME)], views.graphIsMonochrome(VIEW)),
		"A view that gives its axes a meaning names it: the gantt names the calendar span its tasks are placed on and how many it places.",
		...proved("Read the records a calendar places", [expecting("{count} records"), holdsTextOf(T["polymorphic-axis-legend"], EXPECTED)], views.graphPlacesRecords(VIEW, "{count}")),
		"A calendar of tasks whose records estimate their work states the total of those estimates, beside the tasks it places.",
		...proved("Read the effort a calendar totals", [expecting("{effort}"), holdsTextOf(T["polymorphic-axis-legend"], EXPECTED)], views.graphTotalsEffort(VIEW, "{effort}")),
		"A calendar whose records state the work they estimate and the time they took forecasts the day its rows' work runs out, naming the work that is left, the share its finished rows ran to what they estimated, and the workers that share the work, so a reader weighs the forecast against the rows it read.",
		...proved(
			"Read the finish a calendar forecasts",
			[expecting("forecast {finish}, from {figures}"), holdsTextOf(T["polymorphic-axis-legend"], EXPECTED)],
			views.graphForecastsFinish(VIEW, "{finish}", "{figures}"),
		),
		"Each figure of a calendar's legend is a link to the records it is read from, which opens a column that states the query selecting them and lists them, so a reader checks the figure.",
		...proved(
			"Read the records a figure is read from",
			[
				`given ${FIGURE} as ${typedTerm(DOMAIN_PAGE_LOCATOR, FIGURE_LOCATOR)}`,
				...inView(VIEW, `click ${FIGURE}`),
				`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, TOTAL_LOCATOR)}`,
				`wait for ${TARGET}`,
			],
			views.graphFigureLists(VIEW, "{figure}", "{total}"),
		),

		"A graph's filter states on each chip how many records of it the graph shows of how many it holds, as its row's name column names the count.",
		...proved(
			"Read what a chip's count states",
			[COUNT_NAMED, expecting("{text}"), holdsTextOf(COUNT, EXPECTED)],
			views.graphFilterReads(VIEW, "{type}", "{text}"),
			readAtOnce.present(holdingInPlace(COUNT_LOCATOR, "{text}")),
		),

		"A graph's head shows which of its toggles are on and which settings group is open, and a group's icon opens and closes its row of controls.",
		...proved(
			"Read that a graph follows",
			inView(VIEW, pressedIs(T["polymorphic-follow"], true)),
			views.graphFollows(VIEW),
			inViewAtOnce(readAtOnce.stateIs(T["polymorphic-follow"], SHU_ATTR.ARIA_PRESSED, String(true))),
		),
		...Object.values(SETTINGS_GROUP).flatMap(settingsGroup),

		"A person, a feature or a model asks for a record on the globe by one line. The line is composed of the step that shows a view at an address, so it returns the link a reply or a saved line states, and the page that follows the link reads the record as its own reader.",
		...proved(
			"Show a record, such as a place, at its location on the globe",
			[`show view "${SHU_VIEW_TITLE.graph}" at "${GRAPH_PARAM.LAYOUT}=${LAYOUT.globe}&${GRAPH_PARAM.FOCUS}={label}:{id}&${GRAPH_PARAM.FOLLOW}=${GRAPH_FOLLOW.on}"`],
			views.showRecordOnGlobe("{label}", "{id}"),
		),
		"The graph's follow control decides whether the graph moves to each record that becomes active. A person presses it, and a line or a model sets it by the same step.",
		...proved(
			"Turn the graph's follow control on or off, so the graph moves to each active record or stays",
			[`show view "${SHU_VIEW_TITLE.graph}" at "${GRAPH_PARAM.FOLLOW}={state}"`],
			views.setGraphFollows("{state}"),
		),

		"A graph's layout settings choose what groups its nodes, the type, the actor, or any edge a drawn record names another by, and each node's line in the reading states the group the picture draws it in.",
		...proved("Choose what groups a graph's nodes", inView(VIEW, `select "{axis}" for ${T["polymorphic-group-by"]}`), views.groupGraphBy(VIEW, "{axis}")),

		"A graph's scenes group saves the way the graph is set up under a name, offers each scene saved anywhere, and returns the graph to the one a reader picks. The graph states the scene it was returned to once the return lands.",
		...proved(
			"Save a graph's scene",
			[...inView(VIEW, `enter "{name}" into ${T["polymorphic-scene-name"]}`, `click ${T["polymorphic-scene-save"]}`), ...sceneOffered],
			views.saveGraphScene(VIEW, "{name}"),
		),
		...proved("Read a scene a graph offers", sceneOffered, views.graphOffersScene(VIEW, "{name}")),
		...proved(
			"Return a graph to a scene",
			[
				`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${SHU_TAG.POLYMORPHIC_GRAPH_VIEW}[${SHU_ATTR.SCENE}="{name}"]`)}`,
				...inView(VIEW, `enter "{name}" into ${T["polymorphic-scene-picker"]}`, `wait for ${TARGET}`),
			],
			views.returnGraphToScene(VIEW, "{name}"),
		),
		...proved(
			"Read the scene a graph shows",
			[`given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, `${SHU_TAG.POLYMORPHIC_GRAPH_VIEW}[${SHU_ATTR.SCENE}="{name}"]`)}`, ...inView(VIEW, `wait for ${TARGET}`)],
			views.graphShowsScene(VIEW, "{name}"),
		),

		"A graph's filter shows a chip for each type and predicate it draws: ticking its box shows or hides what it stands for, the pointer previews it, and pressing its body opens the chip's panel.",
		"The filter holds its chips in rows, the classes, the properties and one row for each group of types the graph hides until a reader shows them. A closed row shows its name alone, so a feature opens a row before it names a chip of it, and a row that is open stays open.",
		...proved(
			"Open a row of a graph's filter",
			opensDisclosure(FILTER_ROW_LOCATOR, (...steps) => inView(VIEW, ...steps)),
			views.openGraphFilterRow(VIEW, "{name}"),
		),
		...proved("Toggle a chip", [CHIP_NAMED, ...inView(VIEW, `click ${TARGET}`)], views.toggleGraphChip(VIEW, "{name}")),
		...proved(
			"Read a ticked chip",
			[CHIP_NAMED, ...inView(VIEW, inState(TARGET, CHECKED, true))],
			views.graphChipIsTicked(VIEW, "{name}"),
			inViewAtOnce(readAtOnce.inState(typedTerm(DOMAIN_PAGE_ROLE, CHIP), CHECKED, true)),
		),
		"A chip's body opens its panel in the one sub-row beneath its group's chips, one chip's at a time, and a second press closes it; its box is a control of its own, and only a chip whose panel holds controls shows a caret.",
		...[false, true].flatMap((open) =>
			proved(
				`${open ? "Close" : "Open"} a chip's panel`,
				[CHIP_BODY_NAMED, ...inView(VIEW, stateIs(TARGET, SHU_ATTR.ARIA_EXPANDED, String(open)), `click ${TARGET}`, stateIs(TARGET, SHU_ATTR.ARIA_EXPANDED, String(!open)))],
				open ? views.closeGraphChip(VIEW, "{name}") : views.openGraphChip(VIEW, "{name}"),
			),
		),
		"A field that takes several values is a button that states the chosen ones. A press opens its choices, a press on one checks or clears it, and a second press on the button closes them.",
		...proved("Choose a value of a field", ["click {field}", "click {option}", "click {field}"], views.chooseValue("{option}", "{field}")),
		...proved("Point at a chip", [CHIP_NAMED, ...inView(VIEW, `hover over ${TARGET}`)], views.pointAtGraphChip(VIEW, "{name}")),
		...proved("Point at the head", [...inView(VIEW, `hover over ${T["polymorphic-fit"]}`)], views.pointAtGraphHead(VIEW)),

		"A reader who scrolls back through the chat's history leaves its newest turn, and the control that states what arrived meanwhile returns them to it and hides once they are there.",
		...within("Scroll the history back", PAGE, SHU_TAG.ACTIVITY_HISTORY, "scroll up a screen", views.readAnEarlierTurn()),
		...proved("Read the newest turn", [`wait until ${T["chat-arrived"]} is gone`], views.chatShowsItsNewestTurn()),
	],
};
