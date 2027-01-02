import { configuredServiceHost } from "@haibun/web-server-hono/domains/web-server.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import BlipsStepper from "@haibun/core/steps/blips-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { carries, createStepUI, hidden, holdsText, lacks, namedTarget, SETTLES_WITHIN, stateIs, stepCall, tapAction, tapPane, untilNotThat } from "@haibun/shu/test/step-ui.js";
import { PANES, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { PAGE_ROWS, pageBound } from "@haibun/core/lib/quad-types.js";
import { CLASS_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { SHU_ATTR, SHU_TAG, SHU_VIEW_TITLE } from "@haibun/shu/domains/elements.js";
import { AccessQuery, PRINCIPAL_LABEL, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import { ontology } from "@haibun/shu/waypoints/backgrounds/ontology.feature.ts";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { VIEW_BLIPS, VIEW_THUMB_BLIP } from "@haibun/shu/domains/blips.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";

const wp = new WebPlaywright();
const { serveShuApp } = withAction(new ShuStepper());
const { click, gotoPage, takeScreenshot } = withAction(wp);
const { given } = withAction(new VariablesStepper());
const { watchBlips } = withAction(new BlipsStepper());
const { feature, scenario } = withAction(new Haibun());
const { enterStepMode, passesStepForm, chooseGraphLabel } = createStepUI(wp);
const host = configuredServiceHost();
/** The monitor's and the document's panes by name, which statements read, and as page targets, which views' outcomes name. */
const MONITOR = "monitor pane";
const DOCUMENT = "document pane";
const panesNamed = [namedTarget(MONITOR, PANES.MONITOR), namedTarget(DOCUMENT, PANES.DOCUMENT)];
/** The instance check's step, and the line whose record its form picks by title. */
const INSTANCE_CHECK = stepMethodName(LogicStepper, "individualIsA");
const CLAIMED_LINE = "given claimed line as 5";

/** States that the toolbar's notice reads `text`. */
const notice = (text: string): string => holdsText(T["tap-action-notice"], text);
const keyboardTap = (action: string, pane: string): string[] =>
	[T["tap-actions-drawer"], action, pane].flatMap((target) => [`until ensure ${views.focusWithTab(target)} within ${SETTLES_WITHIN}`, 'press "Enter"']);
const undone = (attribute: string, action: string): string[] => [carries(MONITOR, attribute), ...tapPane(action, MONITOR), lacks(MONITOR, attribute)];
/** Event count larger than any viewport capacity to verify virtualized monitor window rendering. */
const BULK_EVENTS = 200;
const bulkEvents = Array.from({ length: BULK_EVENTS }, (_, i) => given({ what: `windowEvent${i}`, value: `"v${i}"` }));
/** Event burst count to reproduce continuous streaming and verify live-follow behavior across appends. */
const BURST_EVENTS = 30;
const burstEvents = Array.from({ length: BURST_EVENTS }, (_, i) => given({ what: `burstEvent${i}`, value: `"b${i}"` }));
const docStreamEvents = Array.from({ length: 12 }, (_, i) => given({ what: `docStream${i}`, value: `"ds${i}"` }));

export const features: TKirejiExport = {
	"Monitor view collects and displays actuality's events": [
		feature({ feature: "Monitor stepper with live log stream and run document" }),

		...panesNamed,

		scenario({ scenario: "Start shu with monitor stepper" }),
		"The monitor stepper buffers actuality's events and serves them via RPC.",
		"The show view step opens the monitor, a log stream column in the SPA.",
		serveShuApp({ path: '"/spa"' }),
		everyCallerMay(EVERY_ACTION),
		'webserver is listening for "monitor-test"',

		scenario({ scenario: "Buffer many events of actuality" }),
		"These buffered events fill the log so a small data window has something to truncate.",
		...bulkEvents,

		scenario({ scenario: "Open SPA and enter step mode" }),
		gotoPage({ name: `"${host}/spa"` }),
		...enterStepMode,

		scenario({ scenario: "A statement entered in the step input opens its step's form with its values" }),
		"A whole statement entered in the actions bar's step input opens the form of the set step, holding typed greeting and hello. Running the form sets the variable.",
		views.enterInStepInput('"given typed greeting as \\"hello\\""'),
		views.runLastStepForm(),
		'variable typed greeting is "hello"',

		scenario({ scenario: "The ontology is records a read returns" }),
		"The ontology is records like any other, the Class and Property records the declarations derive, which the class browser draws. A read narrows the classes to those that hold a text and keeps the first of them.",
		`given ontology as limited to 1, matching "${SEQ_PATH_LABEL}", graph query ${JSON.stringify({ label: CLASS_LABEL, accessLevel: AccessQuery.all, bound: pageBound(PAGE_ROWS) })}`,
		`variable ontology.vertices.0.name is "${SEQ_PATH_LABEL}"`,
		ontology.of(`"${SEQ_PATH_LABEL}"`),
		"A class expression returns the records it entails as its members, through the reasoner over the ontology and the records its names reach. Others may exist that the records don't entail.",
		`given entailed as individuals of "${SEQ_PATH_LABEL}"`,
		`variable entailed.members.0.persistedAs is "${SEQ_PATH_LABEL}"`,
		"A claim states what holds, which the reasoner proves: a membership, an existence, and a subsumption the ontology entails through a class's declared IRI.",
		`individual entailed.members.0 is a ${SEQ_PATH_LABEL}`,
		`some ${SEQ_PATH_LABEL}`,
		`every ${PRINCIPAL_LABEL} is a prov:Agent`,
		"A graph view's axioms state a frame in Manchester syntax for each type, link relation and record it shows.",
		`given axioms as show axioms of ${JSON.stringify({ perTypeLimit: 5, accessLevel: Access.confidential, overrides: { [SEQ_PATH_LABEL]: true }, hiddenPredicates: [], prune: false })}`,
		`variable axioms.frames.0.name is "Class ${SEQ_PATH_LABEL}"`,
		"A class's axioms state, in DL notation, the declared IRI and the superclasses that subsume it.",
		`matches axioms.frames.0.dl with "${SEQ_PATH_LABEL} ⊑ *"`,

		scenario({ scenario: "A claim's form offers the records of its address's type by their titles" }),
		"A claim's form offers the types the declarations state for the address it checks, and then the records of the chosen type by their titles. A step's record is titled by its line, so the form picks the record of the line below by that line, checks the record that id names, and states the verdict.",
		CLAIMED_LINE,
		...passesStepForm(INSTANCE_CHECK, { expression: `"${SEQ_PATH_LABEL}"` }, { chosen: { "address-persistedAs": SEQ_PATH_LABEL }, picked: { "address-id": CLAIMED_LINE } }),
		views.showsRowContaining(stepCall(INSTANCE_CHECK, 0), `"${VERDICT.proved}"`),

		scenario({ scenario: "Open monitor column via step" }),
		"The show view step triggers the SPA to open a monitor log stream column.",
		...passesStepForm("ShuStepper-showView", { view: '"Monitor"' }),
		`wait for ${T["monitor-log-stream"]}`,
		"The docked actions pane stands over the foot of the columns while it is open, so the reader closes it to reach the whole of the monitor's column.",
		click({ target: T["dock-toggle"] }),

		scenario({ scenario: "The monitor opens at the newest of a long run" }),
		"What a reader sees of a long run is a window of it, which the rail below moves; that is what keeps a run of any length readable.",
		"On load the monitor is placed at the live edge, not the top: it followed the newest buffered event, so the first visible row is not row one.",
		untilNotThat(views.showsRowFirst(PANES.MONITOR, "1")),

		scenario({ scenario: "A live event at the edge scrolls the monitor to the newest row" }),
		"With the reader at the live edge (still at the bottom from load, the time cursor null), a new event streaming in scrolls the monitor to it, so the newest row comes into view rather than being left out of view. The tail follows only while the reader is at the bottom and the cursor is at the live edge; scrolling up or scrubbing the cursor into the past pauses it.",
		given({ what: "liveTailEvent", value: '"live-tail-marker"' }),
		views.showsRowContaining(PANES.MONITOR, '"liveTailEvent"'),

		scenario({ scenario: "A running test streams a burst and the monitor stays at the live edge" }),
		"A real run streams events continuously, not one at a time. Thirty stream in with the cursor left at the live edge; the monitor caches pace across every append, so the last of the burst is on screen at the end rather than left out of view.",
		...burstEvents,
		views.showsRowContaining(PANES.MONITOR, '"burstEvent29"'),

		scenario({ scenario: "The custom scroll rail drives the virtualized viewport" }),
		"Ask to be informed what the views do, before touching the rail. A view records its own scroll geometry as it changes, at whatever rate it changes, and actuality doesn't cache it: asking is what makes it readable at all.",
		watchBlips({ names: `"${VIEW_BLIPS}"` }),

		"Seeking the rail moves the window. Press its end and the first visible row is no longer row one; press its start and it is row one again, so a seek reaches the virtualizer.",
		views.scrollToEnd(PANES.MONITOR),
		untilNotThat(views.showsRowFirst(PANES.MONITOR, "1")),
		views.scrollToStart(PANES.MONITOR),
		views.showsRowFirst(PANES.MONITOR, "1"),

		"The thumb is what a reader grabs to drag, so a press aimed at the middle of it has to reach it. Every event to mark is drawn on this rail, and a mark drawn over the thumb would take that press and jump to itself instead, leaving the thumb ungrabbable on exactly the runs that hold the most rows.",
		views.railThumbTakesAPress(PANES.MONITOR),

		scenario({ scenario: "A manual scroll up pauses the tail; returning to the bottom resumes it" }),
		"A reader scrolling back through the log must not be yanked to the newest row every time an event arrives. Scrolled to the top, a streamed event leaves the view where it is: the tail is paused because the reader is no longer at the bottom, not because any cursor was scrubbed. Scroll back to the bottom and the tail re-engages, so the next event is followed again.",
		views.scrollToStart(PANES.MONITOR),
		given({ what: "scrollPausedEvent", value: '"scroll-paused-marker"' }),
		views.showsRowFirst(PANES.MONITOR, "1"),
		views.scrollToEnd(PANES.MONITOR),
		given({ what: "scrollResumedEvent", value: '"scroll-resumed-marker"' }),
		views.showsRowContaining(PANES.MONITOR, '"scrollResumedEvent"'),

		"Everything the views did through all that scrolling reached actuality as fine-grained occurrences, recorded in the browser at the rate they happened and handed over in batches, since one request each would not be sustainable. Actuality doesn't cache them; the watch caches them in order, which is what reports whether a size changed while a reader was scrolling rather than only that it changed.",
		"A page sends its occurrences in a batch after a pause, so actuality holds the resize once the batch that carries it arrives:",
		`until some occurrence in watched blips is variable occurrence.name is "${VIEW_THUMB_BLIP}" within 5s`,

		scenario({ scenario: "The run document reads the same run as prose" }),
		"The document reads the same events as prose, showing what a reader can see of a long run rather than all of it, with every earlier event still reachable.",
		"The reader opens the docked actions pane again to run the document's step.",
		click({ target: T["dock-toggle"] }),
		...passesStepForm("ShuStepper-showView", { view: '"Document"' }),
		"The reader closes the docked actions pane again to read the whole of the document's column.",
		click({ target: T["dock-toggle"] }),

		scenario({ scenario: "The document panel follows the live edge, not just its rail" }),
		"Opened at the live edge, the document scrolls its panel as events stream. A burst streams in with the cursor at the live edge, and the rows the panel shows hold the newest of them, which its rail states as the end of its travel.",
		...docStreamEvents,
		takeScreenshot({}),
		takeScreenshot({}),
		takeScreenshot({}),
		views.isAtItsEnd(PANES.DOCUMENT),

		scenario({ scenario: "Actuality's screenshots render as tiles that flow in the column" }),
		"The screenshots this actuality just took stream in as artifact events and render as thumbnail tiles in the document, each showing its image once the page has read the artifact.",
		views.documentShowsScreenshot("3"),
		"The document column's own micro-movement reached actuality: every raw change of its thumb measurement, including the ones too small to redraw, recorded from the browser and cached in order. This is the record from which a smoothness problem is diagnosed.",
		`some occurrence in watched blips is variable occurrence.view is "${SHU_TAG.DOCUMENT_COLUMN}"`,

		scenario({ scenario: "A thumbnail expands with its step caption and arrows walk actuality's screenshots" }),
		"Clicking a thumbnail expands it over the column and captions it with the step that took it; the caption reads a stamp the document build put on the frame, since under virtualization the step's own row may not be in the reading window at all. The time cursor follows the expanded screenshot's step, dimming everything recorded after it. Arrow keys then move between actuality's screenshots through the document column, which reaches frames outside the rendered window. The expanded screenshot is drawn above every row, so a press on it reaches it and closes it.",
		views.expandFirstScreenshot(),
		views.expandedScreenshotShowsItsStep(),
		views.dimsRowsPastCursor(PANES.DOCUMENT),
		views.arrowKeyMovesExpandedScreenshot(),
		views.expandedScreenshotTakesAPress(),

		scenario({ scenario: "The document follows the global time cursor" }),
		"Scrubbing the time cursor to a row dims every event recorded after it. Click the first row and the later rows dim, proving the virtualized document tracks the shared cursor, not just its own initial paint.",
		views.moveCursorToFirstMoment(PANES.DOCUMENT),
		views.dimsRowsPastCursor(PANES.DOCUMENT),

		scenario({ scenario: "The monitor and document both follow an externally moved cursor" }),
		"Move the cursor from the monitor's own first row (the way the timeline or another view moves it): both the monitor AND the still-open document dim their later rows, proving each virtualized view re-renders on the shared cursor, not only when it set the cursor itself.",
		views.moveCursorToFirstMoment(PANES.MONITOR),
		views.dimsRowsPastCursor(PANES.MONITOR),
		views.dimsRowsPastCursor(PANES.DOCUMENT),

		scenario({ scenario: "The column names and current state follow their declared state" }),
		"Each column exposes its label as its accessible name. Selecting another column updates both current states.",
		...[MONITOR, DOCUMENT].map((pane) => `until variable ${pane}.attribute.${SHU_ATTR.ARIA_LABEL} is ${pane}.attribute.label within ${SETTLES_WITHIN}`),
		"Each column is titled by the title its view declares, rather than by the tag of the element that draws it.",
		stateIs(MONITOR, SHU_ATTR.ARIA_LABEL, SHU_VIEW_TITLE.monitor),
		stateIs(DOCUMENT, SHU_ATTR.ARIA_LABEL, SHU_VIEW_TITLE.document),
		views.activateColumn(`"${SHU_TAG.DOCUMENT_COLUMN}"`),
		stateIs(DOCUMENT, SHU_ATTR.ARIA_CURRENT, "true"),
		stateIs(MONITOR, SHU_ATTR.ARIA_CURRENT, "false"),
		views.activateColumn(`"${SHU_TAG.MONITOR_COLUMN}"`),
		stateIs(MONITOR, SHU_ATTR.ARIA_CURRENT, "true"),
		stateIs(DOCUMENT, SHU_ATTR.ARIA_CURRENT, "false"),
		`wait until ${T["index-settings"]} is gone`,

		scenario({ scenario: "Horizontal arrows move between focused columns" }),
		"Tab reaches a column without a primed tap action. Left and Right move focus and current state between the adjacent monitor and document columns.",
		`until ensure ${views.focusWithTab(PANES.DOCUMENT)} within ${SETTLES_WITHIN}`,
		'press "ArrowLeft"',
		`variable ${MONITOR}.focused is "true"`,
		stateIs(MONITOR, SHU_ATTR.ARIA_CURRENT, "true"),
		'press "ArrowRight"',
		`variable ${DOCUMENT}.focused is "true"`,
		stateIs(DOCUMENT, SHU_ATTR.ARIA_CURRENT, "true"),
		views.activateColumn(`"${SHU_TAG.MONITOR_COLUMN}"`),

		scenario({ scenario: "Page settings open directly from their corner and close with Escape" }),
		"The page settings control opens the shared drawer without selecting a tap action or a target.",
		`click ${T["page-settings"]}`,
		stateIs(T["page-settings"], SHU_ATTR.ARIA_EXPANDED, "true"),
		'press "Escape"',
		stateIs(T["page-settings"], SHU_ATTR.ARIA_EXPANDED, "false"),

		scenario({ scenario: "A tap action primed on the toolbar applies to the pane pressed next" }),
		"Each tap action is selected in the strip's drawer and applies to the pane pressed next. Settings opens the monitor's settings, and applying Settings again closes them.",
		...tapAction(T["tap-action-settings"]),
		notice("Settings"),
		`click ${MONITOR}`,
		...undone(SHU_ATTR.DATA_CONTROLS_ON, T["tap-action-settings"]),

		scenario({ scenario: "The active column's drawer applies and reverses an action without another target" }),
		"The active title bar's Column actions control opens the shared drawer. The lower-right drawer uses its controls glyph. Pin applies directly and closes the drawer, and the title bar's Undo Pin reverses it without selecting the pane again.",
		holdsText(T["tap-actions-drawer"], "🎛️"),
		`in ${MONITOR}, click ${T["pane-actions"]}`,
		`click ${T["tap-action-pin"]}`,
		carries(MONITOR, SHU_ATTR.PINNED),
		hidden(T["tap-action-pin"]),
		`in ${MONITOR}, click ${T["tap-undo"]("pin")}`,
		lacks(MONITOR, SHU_ATTR.PINNED),

		scenario({ scenario: "The keyboard selects a tap action and its target" }),
		"The index lists principals. This keeps the keyboard sequence separate from the event table's record links.",
		...chooseGraphLabel(PRINCIPAL_LABEL),
		"Tab reaches the drawer, its Settings action and the monitor pane, and Enter applies the action. The monitor's settings stay open while another column is active, until the action is applied again, since a person may read one column while they set another.",
		...keyboardTap(T["tap-action-settings"], PANES.MONITOR),
		carries(MONITOR, SHU_ATTR.DATA_CONTROLS_ON),
		`wait until ${T["tap-action-cancel"]} is gone`,
		`in ${DOCUMENT}, click ${T["pane-label"]}`,
		stateIs(DOCUMENT, SHU_ATTR.ARIA_CURRENT, "true"),
		carries(MONITOR, SHU_ATTR.DATA_CONTROLS_ON),
		...keyboardTap(T["tap-action-settings"], PANES.MONITOR),
		lacks(MONITOR, SHU_ATTR.DATA_CONTROLS_ON),
		"The same keyboard sequence applies Pin once and reverses it.",
		...keyboardTap(T["tap-action-pin"], PANES.MONITOR),
		carries(MONITOR, SHU_ATTR.PINNED),
		`wait until ${T["tap-action-cancel"]} is gone`,
		...keyboardTap(T["tap-action-pin"], PANES.MONITOR),
		lacks(MONITOR, SHU_ATTR.PINNED),

		scenario({ scenario: "Minimize, maximize, pin and position each apply and undo" }),
		"Minimize collapses the pane, maximize fills the strip with it, pin retains it through a prune, and position docks it along the bottom of the page. Applying each action again reverses it.",
		...tapPane(T["tap-action-minimize"], MONITOR),
		...undone(SHU_ATTR.COLLAPSED, T["tap-action-minimize"]),
		...tapPane(T["tap-action-maximize"], MONITOR),
		...undone(SHU_ATTR.DATA_MAXIMIZED, T["tap-action-maximize"]),
		...tapPane(T["tap-action-pin"], MONITOR),
		...undone(SHU_ATTR.PINNED, T["tap-action-pin"]),
		...tapPane(T["tap-action-position"], MONITOR),
		...undone(SHU_ATTR.DOCKED, T["tap-action-position"]),

		scenario({ scenario: "Copy takes the pressed view's text, and the notice states it" }),
		"Prime copy and press the monitor: the page's clipboard takes the monitor's text, and the toolbar's notice states the copy.",
		...tapPane(T["tap-action-copy"], MONITOR),
		notice("Copied"),

		scenario({ scenario: "Escape lets a primed action go" }),
		"Prime close and press Escape: the strip doesn't hold close primed any more, so its cancel is gone.",
		...tapAction(T["tap-action-close"]),
		notice("Close"),
		'press "Escape"',
		`wait until ${T["tap-action-cancel"]} is gone`,

		scenario({ scenario: "Cancel lets a primed action go" }),
		"Prime close and press the strip's cancel: the strip doesn't hold close primed any more.",
		...tapAction(T["tap-action-close"]),
		click({ target: T["tap-action-cancel"] }),
		`wait until ${T["tap-action-cancel"]} is gone`,

		scenario({ scenario: "Close removes the pressed pane" }),
		"Prime close and press the document: its pane leaves the strip.",
		...tapPane(T["tap-action-close"], DOCUMENT),
		`wait until ${DOCUMENT} is gone`,

		scenario({ scenario: "The framework's graph source opens the record selected in the index" }),
		"The index opens a step recorded by this actuality through the record read that this instance declares. The framework's read doesn't declare an access-level argument.",
		...chooseGraphLabel(SEQ_PATH_LABEL),
		views.activateColumn('"query"'),
		views.scrollToStart(T["query-table"]),
		`in ${T["query-table"]}, click ${T["query-row-first"]}`,
		`in ${T["step-detail"]}, wait for "Step:"`,
	],
};
