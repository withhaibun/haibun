import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { templateOf } from "@haibun/core/lib/steps/domains/names.js";
import { quotedTerm } from "@haibun/core/lib/steps/domains/quoted-term.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";
import { withAction, type TKirejiExport } from "@haibun/core/kireji/derivations/withAction.js";
import WebPlaywright from "@haibun/web-playwright";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ShuStepper from "@haibun/shu/shu-stepper.js";
import { CALL_OUTCOME, CLIENT_CACHE_SECTION, SHU_ATTR, SHU_TAG, SHU_VIEW_INSPECTS, STEP_DOMAINS_SAID, DECLARATION_SAID } from "@haibun/shu/domains/elements.js";
import {
	cacheSectionOpen,
	carries,
	configuredServiceHost,
	createStepUI,
	holdsText,
	lacksText,
	namedTarget,
	openCacheSection,
	readTerm,
	stateIs,
	stepCall,
	stepInput,
	stepRun,
	tapAction,
	tapPane,
} from "@haibun/shu/test/step-ui.js";
import { PANES, SHU_CONCERNS, SHU_TARGETS as T } from "@haibun/shu/domains/concern-targets.js";
import { EARL_OUTCOME, TEST_CASE_KIND, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { recordCriterionAddress } from "@haibun/core/lib/domains/goal-resolution.js";
import { NOTE_DOMAIN, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { DOMAIN_PAGE_CONCERN, DOMAIN_PAGE_LOCATOR } from "@haibun/web-playwright/domains.js";
import { domains } from "@haibun/shu/waypoints/backgrounds/domains.feature.ts";
import { captures } from "@haibun/shu/waypoints/backgrounds/capture.feature.ts";
import { headingAnchor } from "@haibun/core/lib/domains/markdown-parser.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { WAYFARE_STEPPER } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { page } from "@haibun/web-playwright/waypoints/backgrounds/page.feature.ts";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { CONCERN_ATTRIBUTE, attributeSelector, concernOfElement, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { views } from "@haibun/shu/waypoints/backgrounds/views.feature.ts";
import { FORM_CONTROLS, VIEW } from "@haibun/shu/page/graph/domains/views.js";
import { featureNodeId, waypointNodeId } from "@haibun/shu/page/derivations/project-domain-chain.js";
import { columnEntryOf } from "@haibun/shu/page/derivations/pane-kinds.js";
import { ENTRY_RELATION, GOALS } from "@haibun/shu/page/derivations/unification-entries.js";
import { waypointNodeKind } from "@haibun/shu/page/domains/graph.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { WAYPOINT_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { everyCallerMay } from "@haibun/web-server-hono/test/every-caller-stepper.js";

const wp = new WebPlaywright();
const { click, gotoPage, reloadPage, inElement, setValue, selectionOption } = withAction(wp);
const { serveShuApp } = withAction(new ShuStepper());
const { given, exists, givenProducts } = withAction(new VariablesStepper());
const { note } = withAction(new ResourcesStepper());
const { feature, scenario } = withAction(new Haibun());
const { enterStepMode, passesStepForm, failsStepForm, dismissStepCall, chooseGraphLabel, collapseActionsBar } = createStepUI(wp);

const host = configuredServiceHost();
/** The step that states an outcome of a test, which the store decides. */
const STATES_OUTCOME = stepMethodName("Haibun", "statesOutcome");
/** This feature's name, its node and the node of the waypoint that reads a node of a graph in the domain chain. */
const SELF_TEST = "Shu SPA Self-Test";
const SELF_TEST_NODE = featureNodeId("/features/shu-self-test.feature.ts", SELF_TEST);
const LISTS = views.graphListsNode("{view}", "{id}");
const LISTS_NODE = waypointNodeId(LISTS);
/** `text` as a line states it where it stands as written, the names in braces of an outcome among it. */
const literalText = (text: string): string => quotedTerm(templateOf(text));
/** The outcome of the waypoint this feature states, which the page ensures. */
const GREETED = "Greeted {who}";
/** The outcome of the waypoint this feature states and applies, whose proof reads, so its line registers it as a standing query. */
const NOTED = "The greeting is noted";
/** The addresses the Unification view names the greeting's waypoint and the one that reads a node of a graph by. */
const entryOf = (outcome: string): string => recordCriterionAddress(waypointTestCase(outcome));
const GREETED_ENTRY = entryOf(GREETED);
const LISTS_ENTRY = entryOf(LISTS);
/** The record view's concern, which a column that shows one record carries, the Unification view's concern, and the target of a
 *  type pane's step domains, which hold the domain chain. */
const ENTITY_CONCERN = concernOfElement(SHU_TAG.ENTITY_COLUMN);
const UNIFICATION_CONCERN = concernOfElement(SHU_TAG.UNIFICATION);
const CHAIN_CONCERN = T["class-browser-steps"];
/** A line that reads a plain page target's text and checks it against the text, at the page. */
const textIs = (target: string, text: string): string => `variable ${readTerm(target)}.text is "${text}"`;
/** A line that reads a plain page target's text and matches it against the glob, at the page. */
const textMatches = (target: string, glob: string): string => `matches ${readTerm(target)}.text with "${glob}"`;
/** The name of this feature's heading block in the document, which the document keys by the anchor headingAnchor builds from the feature name. */
const FEATURE_HEADING = "feature-heading";
/** The names of the client cache view's values of the log-level run source, and of its state once it has loaded and the stream is
 *  disconnected. A source in that state doesn't report itself loaded. */
const CACHE_LOG_CACHED = "cache-log-cached";
const CACHE_LOG_EVENTS = "cache-log-events";
const CACHE_LOG_LOADED = "cache-log-loaded";
const CACHE_LOG_DISCONNECTED = "cache-log-disconnected";
/** Globs that match every request this page sends to its server: each RPC call and the event stream. */
const RPC_GLOB = "**/rpc/**";
const STREAM_GLOB = "**/sse*";
/** The monitor's pane. Every open column has the same pane controls, so a click on a control is scoped to this pane. */
/** The canvas of the graph view the step domains mount for the domain chain. */
/** The step that ensures a waypoint, whose form the path to a waypoint opens. */
const ENSURE = stepMethodName(WAYFARE_STEPPER, "ensure");
/** The name of the graph view's layout group, whose head opens it. */
const LAYOUT_SETTINGS = "layout-settings";
const CHAIN_GRAPH_CANVAS = "chain-graph-canvas";
const CHAIN_GRAPH_CANVAS_SELECTOR = `${targetSelector(T["domain-chain-graph"])} ${targetSelector(T["polymorphic-a-scene"])} canvas`;
/** The views picker's list of declared views, and its row that opens the monitor column. */
const VIEWS_PICKER_MONITOR = "views-picker-monitor";

const FRAGMENT = "ISECRET";
export const SECRETS = { FRAGMENT, TEST_PASSWORD: `${FRAGMENT}_shu_test` };

export const features: TKirejiExport = {
	[SELF_TEST]: [
		feature({ feature: SELF_TEST }),

		"This feature drives the shu SPA in a browser through the steps a person takes. It opens the views, uses the Unification view, resolves goals, reloads the page and checks that the reload restores the views. Each scenario states the behaviour it checks. A reader can follow the system from the scenarios without reading the implementation.",
		"The document view renders actuality's events and embeds a step's screenshot in the step's row.",
		"This deployment doesn't register a delegation verifier. It allows every action without a delegation, so it allows each call the page sends. The page doesn't sign its calls.",
		namedTarget(LAYOUT_SETTINGS, T["polymorphic-settings"]("layout")),

		scenario({ scenario: "Start the server and write sample variables and notes" }),

		"A haibun server serves the SPA and exposes each stepper step as an RPC method. This scenario sets variables and writes notes for the later scenarios to read.",
		'saves shu to "capture/shu.html"',
		serveShuApp({ path: '"/haibun"' }),
		everyCallerMay(`${readAction(Access.confidential)},WayfareStepper:ensure,WayfareStepper:applyWaypoint,VariablesStepper:given`),
		`webserver is listening for "shu-self-test"`,
		"The set steps write variables. Each note step writes a Note record and asserts a fact of its products domain. The graph view and the column browser show the Note records. The Unification view shows a goal as satisfied where the store holds a fact of the goal's domain.",
		given({ what: "secret-password", value: `"${SECRETS.TEST_PASSWORD}"` }),
		given({ what: "test-subject-1", value: '"Haibun test subject"' }),
		given({ what: "test-subject-2", value: '"Second test subject"' }),
		note({ label: `"${NOTE_LABEL}"`, id: '"test-subject-1"', text: '"First note"' }),
		note({ label: `"${NOTE_LABEL}"`, id: '"test-subject-1"', text: '"Second note"' }),
		note({ label: `"${NOTE_LABEL}"`, id: '"test-subject-2"', text: '"Note on second subject"' }),
		note({ label: `"${NOTE_LABEL}"`, id: '"test-subject-2"', text: '"Final note"' }),

		scenario({ scenario: "Open the SPA in a browser and confirm it loads" }),

		"The server serves the SPA at /haibun. Loading that address starts the shu app shell. The shell connects to /sse for live events and to /rpc for step calls. A bundle that fails to register its web components makes the later waitFor steps time out. That timeout is how this feature reports the failure.",
		gotoPage({ name: `"${host}/haibun"` }),
		"take a screenshot",

		scenario({ scenario: "Open the monitor column" }),

		"The monitor column renders actuality's records as a log with one row for each step. It reads the records again after the event stream sends an event. The log's toolbar on the page shows that the column mounted.",
		'show view "Monitor"',
		page.waitFor(T["monitor-log-stream"]),

		"The monitor shows a step's screenshot on that step's row. The screenshot doesn't get a row of its own, so a step and its product are read together. The step after the page opened took one.",
		page.waitFor(T["monitor-produced"]),

		"Each column holds its own settings. The pane shows a column's settings when a person primes the settings tap action and taps the pane. The monitor's settings hold the log's level and whether the log shows substeps. A substep is a step that actuality runs to carry out another step. The log hides substeps by default, so a person reading what the feature did sees the feature's own steps. Showing substeps lists them. Each substep's row links to the step it carries out. The screenshot that actuality takes after each browser step is a substep, so showing substeps shows it.",
		...tapPane(T["tap-action-settings"], PANES.MONITOR),
		inElement({ container: PANES.MONITOR, what: `click ${T["monitor-substeps"]}` }),
		page.waitFor(T["monitor-established-by"]),

		"Turning substeps off shows the feature's own steps again. Each step's products stay on its row.",
		inElement({ container: PANES.MONITOR, what: `click ${T["monitor-substeps"]}` }),
		page.waitFor(T["monitor-produced"]),
		...tapPane(T["tap-action-settings"], PANES.MONITOR),

		"The log's scroll rail shows the shared cursor. A person moves the cursor on the rail. The page doesn't have a separate range control. The cursor always marks a moment of actuality, so the rail shows its mark from the start. The mark is at the live edge until a person moves the cursor.",
		page.waitFor(T["scrollbar-rail"]),
		page.waitFor(T["scrollbar-cursor"]),

		scenario({ scenario: "The log narrows to its rail, and the playback controls move the cursor" }),

		"A minimized monitor shows a narrow form of itself. It hides its rows and keeps its rail. The rail keeps the cursor's mark. The column's strip is the rail, so a click on the strip acts on the rail and doesn't restore the rows. Priming minimize and tapping the pane minimizes it.",
		...tapPane(T["tap-action-minimize"], PANES.MONITOR),
		page.waitFor(T["scrollbar-rail"]),
		page.waitFor(T["scrollbar-cursor"]),

		"The rail doesn't advance the cursor over time. The playback controls move it over time: back to the start, play, back to now and the playback speed. The current-time control on the page strip opens them in a popover outside every pane. The current-time control also opens the log minimized when the log isn't open. The log is already open here, so the control leaves it minimized. The feature presses back to the start, play twice and back to now. These presses check the browser path. The server serves the controls. Each control accepts a press. The page keeps its log throughout. The playback component's unit tests check where the cursor is after each press. Those tests drive the component's frames and don't wait for them.",
		click({ target: T["time-offset"] }),
		page.waitFor(T["playback-restart"]),
		page.waitFor(T["playback-speed"]),
		click({ target: T["playback-restart"] }),
		click({ target: T["playback-play"] }),
		click({ target: T["playback-play"] }),
		"The back-to-now control returns the cursor to the live edge. The later scenarios then read a page that shows all of actuality, not a moment part-way through it.",
		click({ target: T["playback-live"] }),
		"A second press on the current-time control closes the popover, so the popover doesn't cover the controls that later scenarios click.",
		click({ target: T["time-offset"] }),

		"Tapping minimize again restores the column. The rows return. The rail is the same element and still shows the cursor's mark.",
		...tapPane(T["tap-action-minimize"], PANES.MONITOR),
		page.waitFor(T["monitor-log-stream"]),
		page.waitFor(T["scrollbar-cursor"]),

		scenario({ scenario: "Open the graph view and confirm the notes render" }),

		"The graph view draws each individual of a shown type as a node in a scene that a person can rotate. It hides instrumentation types and schema types by default. The notes written above give the view records to draw. The scene on the page shows that the view requested the store's records from the server, read the response and drew the records. The graph view is a separate bundle. The page fetches that bundle from the server, so the scene on the page also shows that the server serves it.",
		'show view "Graph view"',
		page.waitFor(T["polymorphic-graph-view-root"]),
		page.waitFor(T["polymorphic-a-scene"]),

		scenario({ scenario: "Browse the notes in the column browser" }),

		"The column browser lists the stored records of a chosen type. Choosing the Note type queries the store. The browser shows the notes written earlier in a table with one row for each note. Every store returns this query's result in one shape, so the browser doesn't hold code for a particular type.",
		...chooseGraphLabel(NOTE_LABEL),
		page.waitFor(T["query-table"]),
		page.waitFor(T["query-row-first"]),

		"The browser's query states that each row is read with its held correction, and the store returns each row with one or with none. A note that nobody corrected reads without a correction, so its row doesn't show the refuted badge.",
		given({ what: "correction-badge", value: typedTerm(DOMAIN_PAGE_LOCATOR, attributeSelector(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["record-correction"])) }),
		`not that variable correction-badge.count is more than "0"`,

		scenario({ scenario: "Invoke `show unification` from Step mode and inspect the goals section" }),

		"The Unification view renders the logic engine's verdict for each goal: proved, unknown or refuted. The panel doesn't list forward-reachable steps. The actions bar's step picker lists them. The section of goals mounts in the panel, closed until a reader opens it.",
		...enterStepMode,
		...passesStepForm("LogicStepper-showUnification"),
		page.waitFor(UNIFICATION_CONCERN),
		page.waitFor(T["unification-section"](GOALS)),

		scenario({ scenario: "A step whose statement the records don't determine is refused as unknown, and not as refuted" }),
		"No record states an outcome of the oven's test, so the site returns the step's verdict, unknown, with its refusal. The refusal states the verdict by its mark and its word before the cause. A refusal that judged no statement has a mark of its own and states no verdict.",
		...failsStepForm(
			STATES_OUTCOME,
			`${SYMBOLS.unknown.glyph} ${VERDICT.unknown}: `,
			{ subject: '"the oven"', test: '"the oven is hot"' },
			{ chosen: { outcome: EARL_OUTCOME.passed } },
		),
		"take a screenshot",
		...dismissStepCall(STATES_OUTCOME),

		scenario({ scenario: "Ensure on a waypoint whose outcome holds a placeholder takes the placeholder's value" }),
		"A waypoint's outcome can hold a placeholder, which makes the waypoint a rule. The rule is reached as each other entry is: its name opens its column, whose path starts the ensure step in the actions bar, with the outcome as a sentence and an input for the placeholder. The form calls ensure with the outcome and the value entered, and the waypoint's wayfare runs for that value.",
		wayfareHeading("Greet someone"),
		"given greeted as {who}",
		`waypoint ${GREETED} with variable greeted is {who}`,
		"The reader puts the actions bar away, so the waypoints it would cover stand clear, and opens the panel's section of waypoints.",
		...collapseActionsBar,
		views.openUnificationSection(quotedTerm(TEST_CASE_KIND.waypoint)),
		click({ target: T["unification-entry-link"](GREETED_ENTRY) }),
		click({ target: T["start-path"](`${GREETED_ENTRY}-0`) }),
		setValue({ what: '"Ada"', field: stepInput(ENSURE, 0, "outcome-who") }),
		click({ target: stepRun(ENSURE, 0) }),
		stateIs(stepCall(ENSURE, 0), SHU_ATTR.CALL_OUTCOME, CALL_OUTCOME.result),
		'variable greeted is "Ada"',
		captures.inEachTheme(),
		views.closeColumn(quotedTerm(columnEntryOf({ paneType: "path", plan: GREETED_ENTRY }))),
		"The reader opens the actions bar's step input again.",
		...enterStepMode,

		scenario({ scenario: "A type's pane draws the domain chain, the domains steps take and return, as a graph" }),

		"`show unification` returns the steps on offer, each goal's verdict and the step graph's lint findings: unsupplied steps, unreachable domains and unproduced domains. The domain chain stands with the types: a type's pane offers it as its step domains view, where the graph view draws it from the forward edges and the goal verdicts. The reader addresses the page, in the same document, at the panes it shows and a type's pane after them, so the actions bar keeps its history. The type's pane opens on the type's declaration, and the reader chooses its step domains view, so the feature waits for the step domains, the chain's graph and the canvas in it.",
		...passesStepForm("LogicStepper-showUnification"),
		page.waitFor(UNIFICATION_CONCERN),
		gotoPage({
			name: `"${host}/haibun#?label=${NOTE_LABEL}&col=${SHU_TAG.MONITOR_COLUMN}&col=${SHU_TAG.POLYMORPHIC_GRAPH_VIEW}&col=${SHU_TAG.UNIFICATION}&col=type:${NOTE_LABEL}"`,
		}),
		page.waitFor(UNIFICATION_CONCERN),
		page.waitFor(T["class-browser-declaration"]),
		selectionOption({ option: quotedTerm(STEP_DOMAINS_SAID), field: T["class-browser-mode"] }),
		page.waitFor(CHAIN_CONCERN),
		page.waitFor(T["domain-chain-graph"]),
		given({ what: CHAIN_GRAPH_CANVAS, value: typedTerm(DOMAIN_PAGE_LOCATOR, CHAIN_GRAPH_CANVAS_SELECTOR) }),
		`wait for ${CHAIN_GRAPH_CANVAS}`,
		"The graph view draws the domain chain, so the chain holds the graph view's controls. The layout group opens in the chain as it does on the main graph. It offers each view type, including the layered top-down and left-right views.",
		inElement({ container: CHAIN_CONCERN, what: `click ${LAYOUT_SETTINGS}` }),
		inElement({ container: CHAIN_CONCERN, what: page.waitFor(T["polymorphic-view-type"]) }),

		scenario({ scenario: "The domain chain draws the features of this actuality and the waypoints they use" }),

		"The chain draws each feature of this actuality as a node whose type is its status, with a prov:used edge to each waypoint the feature uses. This feature reads the chain through shu's view waypoints, so its node has an edge to the waypoint that reads a node of a graph. That waypoint takes arguments, so its proof leaves it unknown until a line binds them, and its node's type states the verdict. Each node opens what it stands for: a feature's node its declaration, and a waypoint's node the waypoint's column, which states its proof and the features that use it.",
		views.graphListsNode(CHAIN_CONCERN, quotedTerm(SELF_TEST_NODE)),
		views.graphNodeReads(CHAIN_CONCERN, quotedTerm(SELF_TEST_NODE), quotedTerm(`feature: ${SELF_TEST}`)),
		views.graphListsNode(CHAIN_CONCERN, literalText(LISTS_NODE)),
		views.graphNodeCarries(CHAIN_CONCERN, literalText(LISTS_NODE), quotedTerm(waypointNodeKind(VERDICT.unknown))),
		views.graphReadsEdge(CHAIN_CONCERN, quotedTerm(WAYPOINT_TERMS.uses)),
		views.openGraphNode(CHAIN_CONCERN, literalText(LISTS_NODE)),
		views.columnIsActive(quotedTerm(columnEntryOf({ paneType: "path", plan: LISTS_ENTRY }))),
		"The chain lists its lint's findings above its graph, open at first, each with a link to the declaration it names. The scenario above that ensures a greeting states its waypoint, and no line of a feature uses it, since the page ensures it, so the chain lint finds the waypoint unused.",
		views.showsRowContaining(CHAIN_CONCERN, literalText(`no feature uses ${GREETED}`)),

		scenario({ scenario: "A selected waypoint lights the features that use it, and a waypoint whose proof reads is watched as a standing query" }),

		"Opening the waypoint's node opened the waypoint's column, so the chain marks the waypoint as its active node and lights the features that establish it and the features that use it. This feature uses it, so this feature's node stays lit, and the greeting's waypoint, which no feature uses, is dimmed.",
		views.graphNodeIsActive(CHAIN_CONCERN, literalText(LISTS_NODE)),
		`not that ${views.graphNodeIsDimmed(CHAIN_CONCERN, quotedTerm(SELF_TEST_NODE))}`,
		views.graphNodeIsDimmed(CHAIN_CONCERN, literalText(waypointNodeId(GREETED))),
		"A line that applies a waypoint whose proof reads registers the proof as the waypoint's standing query within the line's own call. The Unification view reads the unification again after the line's step ends, and the waypoint's column links the standing query's record.",
		wayfareHeading("Note the greeting"),
		'given greeting as "hello"',
		`waypoint ${NOTED} with variable greeting is "hello"`,
		NOTED,
		views.openGraphNode(CHAIN_CONCERN, quotedTerm(waypointNodeId(NOTED))),
		page.waitFor(T["path-relation"](ENTRY_RELATION.watchedAs)),
		views.closeColumn(quotedTerm(columnEntryOf({ paneType: "path", plan: entryOf(NOTED) }))),

		scenario({ scenario: "Goal resolution: `resolve` leaves a registered domain that a step doesn't return unknown" }),

		"The reasoner proves a goal over any registered domain key. The registry holds every locator domain, including page-alt-text. A step doesn't return page-alt-text, so the reasoner lacks both a fact and a plan for it, and the goal is unknown: a fact the records don't hold may hold elsewhere.",
		'unknown whether resolve "page-alt-text"',

		scenario({ scenario: "Repeated `show unification` invocations must not duplicate the pane" }),

		"A view-open product is a request to mount a pane. Running the same show step twice reuses the open pane, and the type's pane that holds the chain stays open beside it. Each refresh of the unification stream would add another pane without that reuse. This scenario invokes the step a second time, waits for the step domains and the chain's graph, and counts the Unification panes. A wait reads the first match alone, so the count is what shows that the step didn't add a second pane (workaround W2-11).",
		...enterStepMode,
		...passesStepForm("LogicStepper-showUnification"),
		page.waitFor(CHAIN_CONCERN),
		page.waitFor(T["domain-chain-graph"]),
		given({ what: "unification-panes", value: typedTerm(DOMAIN_PAGE_LOCATOR, attributeSelector(CONCERN_ATTRIBUTE.concern, UNIFICATION_CONCERN)) }),
		`variable unification-panes.count is "1"`,

		scenario({ scenario: "Reload while the Unification view is open: it must restore, with its domain chain" }),

		"Reloading the page restores the Unification view from the URL hash. The panel reads the unification when it mounts without a product. The type's pane restores from the hash too, on the step domains it showed, and the chain's graph mounts without another press.",
		reloadPage({}),
		"The app restores the panes from the URL hash. The reloaded URL still holds the Unification view in its hash.",
		'matches BrowserPage:0.uri with "*shu-unification*"',
		page.waitFor(UNIFICATION_CONCERN),
		page.waitFor(CHAIN_CONCERN),
		"The hash restore also restores the monitor and the graph view. The monitor shows its rail with the cursor's mark.",
		page.waitFor(T["monitor-log-stream"]),
		page.waitFor(T["scrollbar-cursor"]),
		page.waitFor(T["polymorphic-graph-view-root"]),
		"A type's pane keeps the view a reader chose. The reader puts it back on the type's declaration.",
		selectionOption({ option: quotedTerm(DECLARATION_SAID), field: T["class-browser-mode"] }),
		page.waitFor(T["class-browser-declaration"]),

		"The show view step opens the document beside the monitor. Both views read actuality the same way. Each reads at the level it shows. Each view spans all of actuality by index and pages a region in as a person scrolls to it. The views don't request a region twice. The document opens at the live edge with its newest events. The top glyph of its rail represents actuality's first row. Pressing the top glyph loads that region. The feature's own heading then appears on the page.",
		'show view "Document"',
		page.waitFor(T["document-view"]),
		namedTarget(FEATURE_HEADING, T["doc-heading"](headingAnchor(SELF_TEST))),
		`in ${PANES.DOCUMENT}, click ${T["scrollbar-pos-top"]}`,
		page.waitFor(FEATURE_HEADING),

		"A feature reads every cache value from the client cache view. The view lists each run source read so far with its extent and its cached spans. It lists the live stream by level and what the device's store caches. Each value is a target of its own. The document reads actuality at log level, so the view lists the log-level run source. The press on the document's top glyph paged in the start of actuality, so that source's cached spans begin at row 0. Its extent counts the events so far.",
		'show view "Client cache"',
		page.waitFor(T["client-cache-view"]),
		"The cache view starts with a compact status line. The reader opens the server, registry and source sections for the diagnostics below.",
		...[CLIENT_CACHE_SECTION.server, CLIENT_CACHE_SECTION.registry, CLIENT_CACHE_SECTION.sources].flatMap(openCacheSection),
		namedTarget(CACHE_LOG_CACHED, T["client-cache-source"]("log-cached")),
		namedTarget(CACHE_LOG_EVENTS, T["client-cache-source"]("log-events")),
		page.waitFor(CACHE_LOG_CACHED),
		`matches ${CACHE_LOG_CACHED}.text with "0..*"`,
		`not that variable ${CACHE_LOG_EVENTS}.text is "0"`,

		"The monitor's rail also spans all of actuality by index, whatever the monitor caches. Its top glyph represents actuality's first row. Pressing the top glyph loads that region. The first row then appears on the page, although the log cached only its newest page before the press. The page strip's current-time control still opens the playback controls after the reload.",
		`in ${PANES.MONITOR}, click ${T["scrollbar-pos-top"]}`,
		page.waitFor(T["monitor-log-row-first"]),
		"The monitor, the document and the client cache are captured together in the light theme and the dark theme, each as a wide window, a narrow window and a phone show them, for the view audit's comparison with the design review.",
		captures.inEachTheme(),
		"The three views at the largest text size fit each window as well.",
		captures.atLargestText(),
		click({ target: T["time-offset"] }),
		page.waitFor(T["playback-play"]),
		"A second press closes the popover again.",
		click({ target: T["time-offset"] }),

		scenario({ scenario: "A closed Unification view stays closed through a later step and a reload" }),

		"A reader closes the Unification view. A later step runs, and the page reloads. Both leave the pane closed. The server replays its event history to every page that connects, and a view shown in that history must not reopen itself.",
		...tapPane(T["tap-action-close"], PANES.UNIFICATION),
		"page has settled",
		page.waitForGone(T["unification-section"](GOALS)),
		given({ what: "closed-pane-check", value: '"still closed"' }),
		"page has settled",
		page.waitForGone(T["unification-section"](GOALS)),
		reloadPage({}),
		"page has settled",
		page.waitForGone(T["unification-section"](GOALS)),

		scenario({ scenario: "Variable inspection: `show vars` should produce an entry per variable set above" }),

		"`show vars` returns the current variables with secret values obscured. The feature stores the step's product in a variable and checks that the variable exists. That check shows that the step returns a product that a variable can hold.",
		givenProducts({ what: "varsSnapshot", statement: "show vars" }),
		exists({ what: "varsSnapshot" }),

		scenario({ scenario: "Domain inspection: the Domain records hold every registered domain" }),

		"Each stepper can register domains at boot through its concerns, and the declarations derive a Domain record for each. The records hold the domains this feature depends on: Note, page-concern and the views.",
		domains.hold(quotedTerm(NOTE_DOMAIN)),
		domains.hold(quotedTerm(DOMAIN_PAGE_CONCERN)),
		domains.viewOf(quotedTerm(SHU_TAG.MONITOR_COLUMN), quotedTerm(SHU_TAG.MONITOR_COLUMN)),

		scenario({ scenario: "The graph view's layout settings open as one group" }),

		"The graph view holds its options in named groups. Each group opens from its own head icon. The layout group holds every control that determines how the graph is placed. Opening it shows the orientation, the view type, the grouping and the depth together. The page doesn't split them across separate toolbars.",
		inElement({ container: PANES.GRAPH, what: `click ${LAYOUT_SETTINGS}` }),
		inElement({ container: PANES.GRAPH, what: page.waitFor(T["polymorphic-view-type"]) }),

		scenario({ scenario: "The graph view draws its records as each lane layout" }),

		"The gantt places each task on a linear calendar, the calendar places each task on the day of its week, and the sequence places each record against the actor it names, all from one interval model of the records the view draws. The spine, a type of the force diagram, places the records along the order they were made. Each layout comes to rest, and a screenshot then captures it. The view returns to the free force layout the later scenarios read.",
		...(
			[
				[VIEW.gantt, FORM_CONTROLS.diagram],
				[VIEW.calendar, FORM_CONTROLS.diagram],
				[VIEW.sequence, FORM_CONTROLS.diagram],
				[VIEW.force, FORM_CONTROLS.diagram],
				[VIEW.spine, FORM_CONTROLS.type],
				["free", FORM_CONTROLS.type],
			] as const
		).flatMap(([choice, { target }]) => [
			inElement({ container: PANES.GRAPH, what: setValue({ what: quotedTerm(choice), field: T[target] }) }),
			views.graphIsAtRest(PANES.GRAPH),
			"take a screenshot",
		]),

		scenario({ scenario: "Write the standalone HTML report mid-feature" }),

		"`saves shu to` writes a self-contained HTML report. The report holds the SPA bundle and a snapshot of each RPC response and SSE event captured during actuality. Running the step part way through the feature checks that the writer doesn't depend on endFeature.",
		'saves shu to "capture/shu.html"',
		"The uncompressed copy holds the same content as plain text. A person can check this copy for secrets without unpacking it.",
		'saves shu uncompressed to "capture/shu-audit.html"',

		"The Unification view has been open since a step showed it. The panel reads `show unification` again after each step to stay current. A reader's call of it opens the view, and actuality records it. The panel's call requests a read, which actuality doesn't record. The report holds actuality's records, so it names the step once for each call that opened the view.",
		'variable FilePath:"capture/shu-audit.html".text contains "LogicStepper.showUnification"',

		"The report is checked here, where this feature writes it, and not by a later feature that relies on running after this one. The first check requires the obscured marker, which shows that the report holds an obscured secret; a check of the secret's absence alone would also pass on a report that held no secret. The second checks the full secret value, since the redaction pass replaces each occurrence of each secret value with the marker.",
		`variable FilePath:"capture/shu-audit.html".text contains "${OBSCURED_VALUE}"`,
		`not that variable FilePath:"capture/shu-audit.html".text contains "${SECRETS.TEST_PASSWORD}"`,

		scenario({ scenario: "A reload with the server unreachable reads actuality from the device" }),

		"A page whose calls all fail reports that the site has not responded to it. The page then reads actuality from what this device holds. The device holds every record of actuality that this page has read. It also holds the site's registry. Blocking every remote call and the event stream leaves the page with only the device. A page whose network drops is in the same state. The reload still shows actuality. The registry comes from the device. The log-level run source reads what the device holds and reports that it is disconnected. Its spans start at actuality's first row. The monitor renders rows.",
		`requests matching "${RPC_GLOB}" are "blocked"`,
		`requests matching "${STREAM_GLOB}" are "blocked"`,
		reloadPage({}),
		page.waitFor(T["client-cache-view"]),
		"The cache source section remains open after reloading.",
		...cacheSectionOpen(CLIENT_CACHE_SECTION.sources),
		namedTarget(CACHE_LOG_LOADED, T["client-cache-source"]("log-loaded")),
		textIs(T["client-cache-server"], "has not responded to this page"),
		textMatches(T["client-cache-registry"], "from the device*"),
		namedTarget(CACHE_LOG_DISCONNECTED, T["client-cache-source"]("log-disconnected")),
		page.waitFor(CACHE_LOG_DISCONNECTED),
		`matches ${CACHE_LOG_CACHED}.text with "0..*"`,
		page.waitFor(T["monitor-log-stream"]),

		scenario({ scenario: "The page reads from the server again when the server responds" }),

		"The page reads the same stores after the network returns. The server is available again. The registry comes from the server again. The log-level run source loads from the server and reports that it is loaded. Every view reads through the one cache, so the views don't change between the two states.",
		`requests matching "${RPC_GLOB}" are "allowed"`,
		`requests matching "${STREAM_GLOB}" are "allowed"`,
		reloadPage({}),
		page.waitFor(T["client-cache-view"]),
		textMatches(T["client-cache-server"], "last responded at *"),
		textMatches(T["client-cache-registry"], "from the server*"),
		page.waitFor(CACHE_LOG_LOADED),

		scenario({ scenario: "A server that accepts a request without responding is reported unreachable" }),

		"A refused request fails immediately. A read then falls back to the device store. A request that the server accepts without a response is harder to detect. That request doesn't fail, so a read that awaits it doesn't return a result or report an error. Every request the page awaits carries a timeout. A server that doesn't respond within the timeout is reported unreachable. The page then reads its declarations from the device store, as it does when the network drops. This deployment sets a short timeout. A short timeout suits a deployment whose storage responds quickly. The timeout is a deployment option and not a path for tests.",
		`requests matching "${RPC_GLOB}" are "unanswered"`,
		reloadPage({}),
		page.waitFor(T["client-cache-view"]),
		textIs(T["client-cache-server"], "has not responded to this page"),
		textMatches(T["client-cache-registry"], "from the device*"),

		"The page sends one request for each read. A page with several views open sends many requests at once. The page doesn't send a read within the retry interval of a timed-out read. That read fails at once and reports the server unreachable. The page then falls back without running each read to the timeout. An earlier scenario blocks the requests and checks what the page then reads of actuality.",
		page.waitFor(T["monitor-log-stream"]),

		"The server responds again, so the page queries it again.",
		`requests matching "${RPC_GLOB}" are "allowed"`,
		reloadPage({}),
		page.waitFor(CACHE_LOG_LOADED),

		scenario({ scenario: "A page without a stream reads actuality and doesn't receive events" }),

		"The stream sends events. The page reads actuality from records. A page that reloads with the stream blocked reads the actuality it holds. It doesn't receive an event after that. That state matches a dropped stream connection with the server still reachable. Every other call still works. This page was offline in the scenarios above and holds all of actuality on the device. The reading holds what it read during the reload and doesn't read further. The reading reports this state. A source disconnected from the stream doesn't report itself loaded. The client cache shows it as disconnected.",
		`requests matching "${STREAM_GLOB}" are "blocked"`,
		reloadPage({}),
		page.waitFor(T["client-cache-view"]),
		page.waitFor(CACHE_LOG_DISCONNECTED),
		"A press on the monitor rail's bottom glyph moves the monitor to actuality's newest row, so the monitor follows the newest rows.",
		`in ${PANES.MONITOR}, click ${T["scrollbar-pos-bottom"]}`,

		"Actuality keeps recording while the page doesn't receive its events. The steps below write the records that the reading reads after the stream returns. The feature doesn't check the values these steps set. It depends only on the record each step writes.",
		given({ what: "unheard-1", value: '"recorded while the page was not listening"' }),
		given({ what: "unheard-2", value: '"recorded while the page was not listening"' }),
		given({ what: "unheard-3", value: '"recorded while the page was not listening"' }),
		given({ what: "unheard-4", value: '"recorded while the page was not listening"' }),
		"The monitor doesn't show the rows of these steps while the page doesn't receive events.",
		given({ what: "firstUnheard", value: `page-locator:"${SHU_TAG.MONITOR_COLUMN} .log-row:has-text('given unheard-1 ')"` }),
		given({ what: "lastUnheard", value: `page-locator:"${SHU_TAG.MONITOR_COLUMN} .log-row:has-text('given unheard-4 ')"` }),
		`wait until firstUnheard is gone`,
		`wait until lastUnheard is gone`,

		scenario({ scenario: "A view catches up when the stream returns" }),

		"The feature allows the stream. It doesn't reload the page or click it. The page reads again when the stream reconnects. The reading's state is behind from that moment until a read that began after it finishes. Its state is loaded after that read. The page uses one path to follow the stream and to catch up. The feature waits for the loaded state. It doesn't wait for a length of time, because the page reconnects and reads on its own schedule. The reading then holds what actuality recorded while the page didn't read the stream.",
		`requests matching "${STREAM_GLOB}" are "allowed"`,
		page.waitFor(CACHE_LOG_LOADED),
		"The monitor then shows the row of the first and of the last step that ran while the page didn't receive events, each by its step's text.",
		`wait for firstUnheard`,
		`wait for lastUnheard`,

		scenario({ scenario: "A page without a layout of its own starts on the views actuality showed" }),

		"An address that names views holds a person's own arrangement. Two addresses can therefore show different views of one actuality. An address that doesn't name a view doesn't hold an arrangement. The page then reads actuality's records and shows the views that actuality's steps showed. Actuality doesn't replay events to the page. The page reads actuality's records as it reads everything else. The page's address then names every view that a step of actuality showed, in the order the site declares them. Those views include the monitor, the graph, the document, the client cache and the Unification view. Only the records state which views those are. An address that names them was built from the records.",
		gotoPage({ name: `"${host}/haibun"` }),
		page.waitFor(T["monitor-log-stream"]),
		page.waitFor(T["document-view"]),
		page.waitFor(T["client-cache-view"]),
		page.waitFor(CACHE_LOG_CACHED),
		`matches BrowserPage:0.uri with "*col=${SHU_TAG.MONITOR_COLUMN}*"`,
		`matches BrowserPage:0.uri with "*col=${SHU_TAG.POLYMORPHIC_GRAPH_VIEW}*"`,
		`matches BrowserPage:0.uri with "*col=${SHU_TAG.DOCUMENT_COLUMN}*"`,
		`matches BrowserPage:0.uri with "*col=${SHU_TAG.CLIENT_CACHE_COLUMN}*"`,
		`matches BrowserPage:0.uri with "*col=${SHU_TAG.UNIFICATION}*"`,

		"The address doesn't name a view that actuality's steps didn't show. This deployment declares the thread column. Actuality's steps didn't open it. An address that named the thread column wouldn't match the records.",
		`not that matches BrowserPage:0.uri with "*${SHU_TAG.THREAD_COLUMN}*"`,

		"The index is a narrow strip beside the views, and a press opens it. The address names no type, so the index lists the types that hold records. A type that records actuality itself, such as the sequence paths of its steps, is hidden until a reader shows it.",
		inElement({ container: PANES.QUERY, what: `click ${T["pane-label"]}` }),
		page.waitFor(T["index-types"]),
		lacksText(T["index-types"], SEQ_PATH_LABEL, PANES.QUERY),

		scenario({ scenario: "The views on offer are read from what the deployment declares" }),

		"A domain that declares a UI component is a view. The views picker lists the views a person can open from the declarations the page holds, not from a separate list, and shows one row for each view, described by its domain. Each row is keyed by the view that the row opens. The page loads its address afresh, which names the picker as its column. This scenario doesn't press a row.",
		gotoPage({ name: `"${host}/haibun?#?col=${SHU_TAG.VIEWS_PICKER}"` }),
		namedTarget(VIEWS_PICKER_MONITOR, T["views-picker-row"](SHU_TAG.MONITOR_COLUMN)),
		page.waitFor(T["views-picker"]),
		page.waitFor(VIEWS_PICKER_MONITOR),
		"Each row states what its view inspects, in the line the view's declaration holds.",
		holdsText(T["views-picker-row"](SHU_TAG.MONITOR_COLUMN), SHU_VIEW_INSPECTS.monitor),
		holdsText(T["views-picker-row"](SHU_TAG.CLIENT_CACHE_COLUMN), SHU_VIEW_INSPECTS.clientCache),
		holdsText(T["views-picker-row"](SHU_TAG.DOCUMENT_COLUMN), SHU_VIEW_INSPECTS.document),

		"Each row's key matches one element of this page. The document records what a step showed and doesn't mount the view. The document therefore doesn't hold a second copy of a row. The views picker's unit tests state what pressing a row does.",

		scenario({ scenario: "A type pane opens on the type's declaration, beside an index collapsed to its spine" }),

		"An address that names only a type pane holds no query for the index to list, so the index collapses to its spine without a refusal. The type pane opens on what the type declares, and its other views are choices beside the declaration. A press on the spine opens the index, which lists the types to open, with the types that record actuality behind one chip.",
		gotoPage({ name: `"${host}/haibun?#?col=type:${NOTE_LABEL}"` }),
		page.waitFor(T["class-browser-declaration"]),
		carries(PANES.QUERY, SHU_ATTR.DATA_MINIMIZED),
		`in ${PANES.QUERY}, click ${T["pane-spine"]}`,
		`in ${PANES.QUERY}, wait for ${T["index-types"]}`,
		`in ${PANES.QUERY}, wait for ${T["index-type-group"]("instrumentation")}`,
		`in ${PANES.QUERY}, wait for ${T["address-type"](NOTE_LABEL)}`,

		scenario({ scenario: "The keyboard moves within a column, opens a record, and closes the newest column" }),

		"A column's title is its keyboard stop. Down from the title moves to the column's first record, and Enter opens that record in a column of its own, whose title takes the focus. Escape closes the newest column, and the column that opened it takes the focus again (review A3). Opening a record from the index closes the columns after it, as a press on its row does, so this scenario comes last and loads the page afresh.",
		gotoPage({ name: `"${host}/haibun"` }),
		...chooseGraphLabel(NOTE_LABEL),
		page.waitFor(T["query-row-first"]),
		inElement({ container: PANES.QUERY, what: `click ${T["pane-label"]}` }),
		`press ${quotedTerm("ArrowDown")}`,
		`press ${quotedTerm("Enter")}`,
		page.waitFor(quotedTerm(ENTITY_CONCERN)),
		`press ${quotedTerm("Escape")}`,
		page.waitForGone(quotedTerm(ENTITY_CONCERN)),
		inElement({ container: PANES.QUERY, what: `variable ${readTerm(T["pane-label"])}.focused is "true"` }),

		scenario({ scenario: "A primed tap action is announced and is dropped from the keyboard" }),
		"A tap action waits for its target once primed. The strip's notice states the primed action and how to choose its target from the keyboard, and the page announces the same text through its polite live region. The control that drops the primed action shows while it waits, and Escape drops it with the same effect as that control (review A4, A5).",
		gotoPage({ name: `"${host}/haibun"` }),
		...tapAction(T["tap-action-minimize"]),
		page.waitFor(T["tap-action-cancel"]),
		textMatches(T["tap-action-notice"], "*press a target or focus it and press Enter*"),
		`press ${quotedTerm("Escape")}`,
		page.waitForGone(T["tap-action-cancel"]),
	],
};
