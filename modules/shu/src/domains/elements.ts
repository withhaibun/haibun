/** Shared constants for custom events and data attributes across shu components. */
import * as z from "zod";
import { ChatStatusSchema } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { CRITERION_CLASS, type TCriterionFacet } from "@haibun/core/lib/domains/goal-resolution.js";
import type { HOLDINGS_IN_ORDER } from "@haibun/core/lib/domains/holding.js";
import { TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { INDEX_LAYOUT, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
import { PHRASE, type TPhraseKey } from "./guide.js";

/** The author of a chat message: the reader's question or the model's reply. */
export const ChatRoleSchema = z.enum(["user", "llm"]);
export type TChatRole = z.infer<typeof ChatRoleSchema>;

/** What the page's search is called when the reader hasn't selected a record or type. */
export const NOTHING_SELECTED_LABEL = "All";

export const PASSAGE_REVEAL = { block: "center", inline: "nearest", behavior: "smooth" } as const;

/** The label of a type pane's view of the domain chain, the domains steps take and return, among the pane's other views. */
export const STEP_DOMAINS_SAID = "step domains";
/** The label of a type pane's view of what the type declares, among the pane's other views. */
export const DECLARATION_SAID = "declaration";

/** The label of each section of the Unification view: the whole feature, then each facet of its criteria, then the goals of the logic program, then those of its forward direction. */
export const UNIFICATION_SECTION: Record<TCriterionFacet | "whole-feature" | "goal" | "ready" | "reachable" | "lacking", string> = {
	"whole-feature": "Features in review order",
	[CRITERION_CLASS.requirement]: PHRASE.requirement.said,
	[TEST_CASE_KIND.waypoint]: "Waypoints",
	[TEST_CASE_KIND.watchedStatement]: PHRASE.watchedStatement.said,
	[TEST_CASE_KIND.feature]: "Features",
	[TEST_CASE_KIND.claim]: PHRASE.claim.said,
	[TEST_CASE_KIND.quorum]: "Quorums",
	[TEST_CASE_KIND.check]: PHRASE.check.said,
	goal: PHRASE.goal.said,
	ready: PHRASE.ready.said,
	reachable: PHRASE.reachable.said,
	lacking: PHRASE.lacking.said,
};

/** The phrase that names each category of what a page holds, and what a count of it states, as in "3 credentials". */
export const HOLDING_SAID: Record<(typeof HOLDINGS_IN_ORDER)[number], { readonly phrase: TPhraseKey; readonly counted: string }> = {
	identity: { phrase: "identities", counted: "identities" },
	authority: { phrase: "permission", counted: "permissions" },
	credential: { phrase: "credentials", counted: "credentials" },
	fact: { phrase: "records", counted: "records" },
	workspace: { phrase: "openWork", counted: "open items" },
	unsettled: { phrase: "needsChecking", counted: "to check" },
};

export const CLIENT_CACHE_SECTION = {
	server: "server",
	registry: "registry",
	cursor: "cursor",
	live: "live",
	sources: "sources",
	held: "held",
	indexedDb: "indexedDb",
	graph: "graph",
} as const;
export type TClientCacheSection = (typeof CLIENT_CACHE_SECTION)[keyof typeof CLIENT_CACHE_SECTION];

/** How many occurrences the browser holds between batches, and so the most a batch of them holds. The size is fixed, so
 *  the buffer doesn't grow while a batch is in flight. */
export const CLIENT_RING = 240;

/**
 * The per-row property that the consumer's graph store sets to the stored vertex-label handle. `project()` converts it to
 * `@type`. The value is the store's literal label handle. It must not change, since existing rows are filtered by it.
 * The consumer and @haibun/shu both import it, so the name is spelled in one place.
 */
export const STORED_TYPE_PROP = "vertexLabel";

/** The key a related record carries the text of its Body under, which its card shows as its preview. */
export const CARRIED_TEXT = "body";

/** The custom property a docked pane sets on its positioning host to the height of its closed strip. The host reserves
 *  that height, so the closed pane doesn't cover content. */
export const DOCK_FOOTPRINT = "--shu-dock-h";

/** The custom property the page strip sets on its positioning host to its height. A docked pane is positioned above it. */
export const PAGE_STRIP_FOOTPRINT = "--shu-page-strip-h";

/** The hash param that addresses the conversation the ask pane shows, by its session's seqPath. */
export const CONVERSATION_PARAM = "ask";

/** The prefix of a deep link into the view state. The hash carries view state, so a static document can link to it and a
 *  page saved for offline reading keeps it. */
export const DEEP_LINK_PREFIX = "#?";

/** The actions offered by the lower-right toolbar of the page strip. `explain` opens the axioms of the records a view presents,
 *  and `details` shows what a pane holds beyond its reading: its declaration, and what its view states of its subject. */
export const SHU_TAP_ACTIONS = ["close", "minimize", "maximize", "settings", "pin", "position", "copy", "jsonld", "inspect", "graph"] as const;
export const TapActionSchema = z.enum(SHU_TAP_ACTIONS);
export type TTapAction = z.infer<typeof TapActionSchema>;

// U-DECISION (A9, L6): labels, titles and accessible names state "logic view", "explain" and "evaluate"; waypoint outcomes such as
// `show the DL view of graph` keep their names, since renaming them changes the features that state them.
/** The one name of the surface that states the axioms of what a view presents and the proof of a step (L6, A9), and the names of
 *  the two actions a reader takes on it. A label, a title and an accessible name state these words, and keep `frame` and `axiom`
 *  as the names of its parts. */
export const LOGIC_VIEW = { name: "logic view", explain: "explain", evaluate: "evaluate" } as const;
/** The title each of shu's views declares as its `ui.summary`, which titles its pane and its row in the views list. */
export const SHU_VIEW_TITLE = {
	graph: "Graph view",
	classBrowser: "Class browser",
	monitor: "Monitor",
	document: "Document",
	clientCache: "Client cache",
	permissions: PHRASE.permission.said,
	views: "Views",
	authoring: "Authoring",
} as const;

/** What each of shu's views inspects, in one line, which the views picker shows beside its title and the docs state. */
export const SHU_VIEW_INSPECTS = {
	graph: "The records actuality holds and their links, as a force cloud, a layered flow, a Gantt chart or a sequence",
	classBrowser: "The types and properties the declarations state, and their records over the live graph",
	monitor: "Actuality's steps and log messages as they happen",
	document: "The current actuality as a readable report of its prose, steps and artifacts",
	clientCache: "What this browser holds offline of each actuality",
	permissions: "The key this page signs as, the level it reads at and the actions it holds",
	views: "The views this instance declares, to open one",
	authoring: "Forms that declare a type, preview a class expression's members and save a waypoint's rule, and the declarations saved",
} as const satisfies Record<keyof typeof SHU_VIEW_TITLE, string>;

/** The label of a logic view's pane: the surface's name and what it explains. */
export const logicViewLabel = (subject: string): string => `${LOGIC_VIEW.name}: ${LOGIC_VIEW.explain} ${subject}`;

/** The accessible name of the control that runs a refused call of `step` with the page's key, which names the step, so a reader
 *  with several refused calls tells their controls apart. */
export const runRefusedLabel = (step: string): string => `Run ${step} once with this page's key`;
/** The name of the control that allows an agent the steps a turn needs, which also sends the question of an ended turn again, of the one that declines them, of the one that includes a step among several, and what precedes the choice
 *  of what the permission is for. */
export const allowLabel = (again: boolean): string => (again ? "Allow and ask again" : "Allow");
export const DENY_LABEL = "Don't allow";
export const includeStepLabel = (step: string): string => `Include ${step}`;
export const GRANT_SCOPE_LABEL = "Use it";
/** What the page states while its key signs a permission, and what the line of a step states once the reader declined it. */
export const SIGNING_SAID = "Signing the permission…";
export const deniedSaid = (step: string): string => `Declined: ${step}`;
/** What a turn's authority states first of a step that its reader hasn't decided. */
export const needsPermissionSaid = (step: string): string => `Needs permission for ${step}`;
/** What the link to the record of a grant reads as, where an agent's grants are listed. */
export const SEE_GRANT_SAID = "see or withdraw it";
/** The name of the control that keeps the text a person edits, by what a press does to its record: `Save` writes the text to the record, and `Fork` makes a new record of it where the
 *  record was sent. */
export const SAVE_LABEL = "Save";
export const FORK_LABEL = PHRASE.fork.said;
/** The name of the control that sends a question again, and what a press does. */
export const ASK_AGAIN_LABEL = "Ask again";
export const ASK_AGAIN_TITLE = "Send this question again, in a new turn that replies where the question did";
/** What precedes the key that can delegate an action which the page's key doesn't hold. */
export const REQUEST_FROM_SAID = "which can be requested";
/** What the change states of the requested actions that this page's key may not delegate. */
export const undelegableSaid = (actions: readonly string[]): string =>
	`This key can't delegate ${actions.join(", ")} until an authority delegates ${actions.length === 1 ? "it" : "them"} to this key.`;
/** What the link to the permission that allows a step reads as, which names the step, so the links of several steps read apart. */
export const allowedBySaid = (step: string): string => `Allowed by the permission for ${step}`;

/** The title and accessible name of the control that runs a step's form, and of the one that runs it again once it has run. */
export const RUN_LABEL = "Run";
export const RERUN_LABEL = "Re-run";
/** The outcome a step's form states once its call ends (`SHU_ATTR.CALL_OUTCOME`): what the step returned, or its refusal. */
export const CALL_OUTCOME = { result: "result", error: "error" } as const;

/** The accessible name of a screenshot a document shows, by its position among the page's screenshots, counted from 1, or by the
 *  placeholder a waypoint fills with it. */
export const screenshotLabel = (position: number | string): string => `Screenshot ${position}`;

/** The order the thread layout reads in (`THREAD_ORDER`), which its layout control states as its title, since the reader's sort
 *  doesn't apply to it. */
export const THREAD_ORDER_STATED = "Nested, latest first";

/** The display label of each index layout control. */
export const INDEX_LAYOUT_LABEL: Readonly<Record<TIndexLayout, string>> = { [INDEX_LAYOUT.table]: "Table", [INDEX_LAYOUT.cards]: "Cards", [INDEX_LAYOUT.thread]: "Threaded" };

/** The title of a thread pane for `subject`. */
export const threadPaneLabel = (subject: string): string => `Thread: ${subject}`;

/** The label of the link on a record that opens its thread pane. */
export const OPEN_THREAD_LABEL = "Open thread";

/** The label before the record a message or turn replies to (`as:inReplyTo`). */
export const IN_REPLY_TO_LABEL = "In reply to";

/** The title and accessible name of the frame that shows a record's body, which a reader's assistive technology states. */
export const BODY_FRAME_TITLE = "The record's body";

/** The title and accessible name of the controls that add a row to a form input that holds a list, and remove one. */
export const ADD_ROW_LABEL = "Add a row";
export const REMOVE_ROW_LABEL = "Remove this row";
/** The name of the choice that adds a relation to the record a form states, among the relations its type declares. */
export const ADD_RELATION_LABEL = "Add a relation";

/** The name of the control that deletes what it stands beside. */
export const DELETE_LABEL = "Delete";
/** The name of the control that closes a form or a draft and keeps nothing of it. */
export const CANCEL_LABEL = "Cancel";
/** The name of the control that removes an entry, such as one of the actions bar's history or a file of a question. */
export const DISMISS_LABEL = "Remove";

/** The placeholder of the actions bar's step input, which is its accessible name. */
export const STEP_INPUT_PLACEHOLDER = "type a step or a statement";
/** The accessible name and the title of the choice that limits the steps the input offers to a type, and the option that sets no limit. */
export const STEP_TYPE_LABEL = "Type of record";
export const STEP_TYPE_TITLE = "Offer the steps that take, return or change records of a type";
export const ANY_TYPE_LABEL = "any type";

/** The accessible name of the control that opens the page's authority panel, which shows the key a holder's delegation names. */
export const PAGE_KEY_CONTROL_LABEL = "Show this page's key";

/** The title and accessible name of the page strip's control that opens the page settings: the theme, the scale and the window size. */
export const PAGE_SETTINGS_TITLE = "Page settings";

/** The title and accessible name of the control that undoes a tap action a pane holds. */
export const tapUndoLabel = (action: TTapAction): string => `Undo ${action}`;

/** A press that moves less than this is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 5;

export const SHU_EVENT = {
	/** A view in the graph bundle opens a pane (a `TPaneOpen` detail): that bundle's panes aren't the page's. */
	PANE_OPEN: "pane-open",
	/** The axioms pane read a step's proof; its detail is the proof's frames, which a graph's DL view marks. */
	PROOF_READ: "proof-read",
	COLUMN_CLOSE: "column-close",
	PANE_DISMISS: "pane-dismiss",
	/** Escape in the column strip: closes the newest column, and the page focuses the column that opened it. */
	PANE_DISMISS_NEWEST: "pane-dismiss-newest",
	/** A view read what titles the pane it is in, such as a record's title (a `{ label }` detail). */
	PANE_RELABEL: "pane-relabel",
	/** A reader allows, denies or withdraws an action a turn may use (a `TPermissionChange` detail). */
	STEP_CHOOSE: "step-choose",
	/** A badge's Discuss control opens the ask about the badge's record, its derivation and the assertion its state rests on (a `TDiscussion` detail). */
	DISCUSS: "discuss",
	/** A stale question cell's control sends its question again to the model its turn named (a `TQuestionAgain` detail). */
	QUESTION_AGAIN: "question-again",
	/** A column's offers send a passage a reader selected in it to the ask pane, which quotes it in the draft (a `TPassageQuote` detail). */
	QUOTE_ASK: "quote-ask",
	COLUMN_ACTIVATE: "column-activate",
	COLUMN_EXPAND: "column-expand",
	COLUMN_MAXIMIZE: "column-maximize",
	COLUMN_RESIZE: "column-resize",
	COLUMN_MINIMIZE: "column-minimize",
	/** A pane docks along the bottom of the app, or returns to the strip. */
	COLUMN_DOCK: "column-dock",
	CONTEXT_CHANGE: "context-change",
	/** Returns a view to the live edge and resumes tailing. A view that tails listens for this event. It is the only way
	 *  to resume tailing after a reader presses a rail at a moment, since a press keeps its position. */
	GO_LIVE: "shu-go-live",
	// A reader clicked a recorded search summary, and the app restores its viewQuery snapshot (detail: { query: TViewQuery }).
	SEARCH_RESTORE: "search-restore",
	GRAPH_FILTER_CHANGE: "graph-filter-change",
	// Hovering a type in the filter previews it, and views dim every other type. A null type ends the preview.
	GRAPH_TYPE_PREVIEW: "graph-type-preview",
	GRAPH_SEARCH: "graph-search",
	GRAPH_SEARCH_RESULT: "graph-search-result",
	GRAPH_CLUSTER_EXPAND: "graph-cluster-expand",
	GRAPH_NODE_CLICK: "graph-node-click",
	ROW_CLICK: "row-click",
	// A thumbnail requests that its document column move the global time cursor to the thumbnail's step row. The column
	// holds the start-time → absolute-time mapping. The event is composed, so it crosses the column's shadow boundary from
	// the framed artifact.
	CURSOR_TO_ROW: "cursor-to-row",
	// ←/→ on an expanded thumbnail requests the previous or next thumbnail from its document column. The column selects
	// across every thumbnail of actuality, not only the rendered ones. The column handles navigation because virtualization
	// renders only the visible window's frames in the DOM, so a frame doesn't find its off-screen siblings.
	FRAME_NAV: "frame-nav",
	// A reader authored an annotation from a body view (select text → annotate). The host reloads, so the annotation renders at its anchor.
	ANNOTATION_CREATED: "annotation-created",
	SORT_CHANGE: "sort-change",
	/** A reader selects each record that the index lists. */
	SELECT_ALL: "select-all",
	STATE_CHANGE: "state-change",
	/** A view updates or closes its settings in the page's shared drawer. */
	VIEW_DRAWER: "view-drawer",
	/** A step caller ran its step, and the step succeeded or failed. Both events bubble out of the caller's view. The view expands in place. */
	STEP_SUCCESS: "step-success",
	STEP_ERROR: "step-error",
	/** A reader closed a step's form without calling it. */
	STEP_CANCEL: "step-cancel",
	/** A text the page announces to its live region. */
	ANNOUNCE: "announce",
} as const;

/** The actions bar's extension slot. A concern whose ui declares this slot with a js asset is mounted in the bar's input
 *  line in every mode. The slot holds controls a reader uses to enter text into that line, such as dictation, which
 *  serves a step and a question alike. The bar defines the slot, so its name is declared here and consumers import it. */
export const ACTION_BAR_CHAT_SLOT = "action-bar-chat";
/** The address key that holds the chat reader's place on actuality's timeline. The chat writes it beside the session. */
export const CHAT_VIEW_PARAM = "ask-at";

/** The `ask` mode's extension slot. It is mounted in the bar's input line in `ask` mode only. It holds controls for the
 *  question itself, such as what a question carries. Those controls don't concern a reader who searches or runs a step. */
export const ACTION_BAR_ASK_SLOT = "action-bar-ask";

/** The permissions area's extension slot. A concern whose ui declares this slot with a js asset is mounted inside the
 *  access popover, beside what this session may do. It holds controls for decisions a reader makes by authority and not
 *  by a question. Such a control is placed with the permissions that govern the decision, not beside the conversation. */
export const PERMISSIONS_SLOT = "permissions";

/** The element that holds a page's hydration: its settings, and the actuality a record of the page carries. */
export const HYDRATION_ID = "shu-hydration";

/** The served document's main element, which holds the page. */
export const MAIN_ID = "shu-main";
/** The element in which a page states that it opens, which its loader writes as it requests the page's code, and in which that code then states what the page reads. */
export const OPENING_ID = "shu-opening";
/** What a page states while it opens. */
export const OPENING_SAID = "Opening this page…";
/** What a page states whose code the browser couldn't load. */
export const CODE_UNLOADED_SAID = "This page's code didn't load, so the page can't open. Reload the page to request the code again.";

/** The database in which a browser keeps the page's key, which it makes as the app first opens there. */
export const PAGE_KEY_DB = "haibun-page-key";
/** The element that holds a record or a source as plain HTML in the page its address serves, until the page shows it itself. */
export const SERVED_RECORD_ID = "shu-served-record";

/** What follows the link to the page that pairs a browser's key, where a record wasn't read. */
export const PAIR_READS_SAID = "to read confidential records.";

/** The element a report holds each shared document in, keyed by its address, so a page opened from the file reads a term's
 *  vocabulary without a site to fetch it from. */
export const DOCUMENTS_ID = "shu-documents";

/** Every built-in shu element, by its tag: what the registry defines, a step opens (`contract.products`), a domain declares
 *  (`ui.component`), a component selects in its tree and a test selects on the page. Each tag is named once here, so a
 *  file doesn't spell a tag again. A component that is also a domain exposes its own tag as `static domainSelector`. */
export const SHU_TAG = {
	/** The page a reader opens: the strip of panes, the page strip and the query, or why the page didn't open. */
	PAGE: "shu-page",
	/** A refusal's cause and its remedy as a control. */
	REFUSAL: "shu-refusal",
	LIVE_REGION: "shu-live-region",
	PERMISSIONS: "shu-permissions",
	PAGE_KEY: "shu-page-key",
	GRAPH_QUERY: "shu-graph-query",
	RESULT_TABLE: "shu-result-table",
	RECORD_CARD: "shu-record-card",
	/** A record's markdown text, rendered inline from the mdld render tree: code spans, and each link as the page's link component. */
	MARKDOWN: "shu-markdown",
	/** The counts of the records that reach a record, which its card shows and a selected card offers as controls. */
	RECORD_COUNTS: "shu-record-counts",
	/** How widely a record is shared, as one mark wherever a record's level shows. */
	ACCESS_LEVEL: "shu-access-level",
	RECORD_STREAM: "shu-record-stream",
	/** The column container that holds every view. A view selects its hosting column by this tag. */
	COLUMN_PANE: "shu-column-pane",
	COLUMN_STRIP: "shu-column-strip",
	ENTITY_COLUMN: "shu-entity-column",
	FILTER_COLUMN: "shu-filter-column",
	ACTIONS_BAR: "shu-actions-bar",
	PAGE_STRIP: "shu-page-strip",
	ASK: "shu-ask",
	CHAT_MESSAGE: "shu-chat-message",
	BREADCRUMB: "shu-breadcrumb",
	COMBOBOX: "shu-combobox",
	/** A wait: what a view waits for, the loads it waits on, and for how long. */
	WAITING: "shu-waiting",
	STEP_CALLER: "shu-step-caller",
	/** The control of a stale cell of a thread that evaluates it again. */
	CELL_AGAIN: "shu-cell-again",
	MONITOR_COLUMN: "shu-monitor-column",
	POLYMORPHIC_GRAPH_VIEW: "shu-polymorphic-graph-view",
	THREAD_COLUMN: "shu-thread-column",
	STEP_DETAIL: "shu-step-detail",
	STEP_DEFINITION: "shu-step-definition",
	PATH_COLUMN: "shu-path-column",
	ACTION_COLUMN: "shu-action-column",
	PERMISSION: "shu-permission",
	PERMISSION_REQUEST: "shu-permission-request",
	SOURCE_COLUMN: "shu-source-column",
	INDEX_SUMMARY: "shu-index-summary",
	PLAYBACK: "shu-playback",
	/** The controls of the window of time the page's route states. */
	TIME_WINDOW: "shu-time-window",
	/** A notice that what is shown isn't of the time the page shows. */
	SCOPE_NOTICE: "shu-scope-notice",
	DOCUMENT_COLUMN: "shu-document-column",
	CLIENT_CACHE_COLUMN: "shu-client-cache-column",
	PRODUCT_VIEW: "shu-product-view",
	VIEWS_PICKER: "shu-views-picker",
	/** The forms of the steps that declare a type and a waypoint's rule, a class expression's preview, and the saved declarations. */
	AUTHORING: "shu-authoring",
	UNIFICATION: "shu-unification",
	REF: "shu-ref",
	TYPE_COLUMN: "shu-type-column",
	THEME_SWITCH: "shu-theme-switch",
	ACTIVITY_HISTORY: "shu-activity-history",
	WINDOW_SIZE: "shu-window-size",
	JSON_TREE: "shu-json-tree",
	SEARCH_SUMMARY: "shu-search-summary",
	GRAPH_FILTER: "shu-graph-filter",
	CHIP_GROUP: "shu-chip-group",
	CLASS_BROWSER: "shu-class-browser",
	GRAPH_SCENE: "shu-graph-scene",
	GRAPH_SOURCE: "shu-graph-source",
	SCROLLBAR: "shu-scrollbar",
	ARTIFACT_FRAME: "shu-artifact-frame",
	VIRTUAL_COLUMN: "shu-virtual-column",
	POLYMORPHIC_SETTINGS: "shu-polymorphic-settings",
	FIELD: "shu-field",
	CHOICES: "shu-choices",
	ANNOTATED_BODY: "shu-annotated-body",
	/** A text of a record that several people edit at the same time. */
	TEXT_EDITOR: "shu-text-editor",
	/** The offers a column shows at a passage a reader selects in it: the ask control, and a note on the record the passage is of. */
	SELECTION_OFFERS: "shu-selection-offers",
	RECORD_STEPS: "shu-record-steps",
	/** The calls that each of several selected records offers. */
	SELECTED_STEPS: "shu-selected-steps",
	ROW_DETAIL: "shu-row-detail",
} as const;

/** The index pane's key. Every other column is opened from the index pane, and the app builds only the index pane itself. */
export const INDEX_PANE_KEY = "query";
/** The label of the index pane, which its title shows open and collapsed. */
export const INDEX_LABEL = "Index";
/** The number the authoring view's forms carry among the callers of their steps, which their page targets state. */
export const AUTHORING_CALL = "authoring";

/** The slot that holds a column's spine view, which the column shows when it collapses to a narrow strip. A collapsed
 *  pane renders this slot and not the default one, so only one of the two views is rendered at a time. */
export const SPINE_SLOT = "spine";

export const SHU_ATTR = {
	/** The WAI-ARIA attribute that names a control. */
	ARIA_LABEL: "aria-label",
	/** The WAI-ARIA state that marks the current item of a set, such as the message or the node at which a reader is. */
	ARIA_CURRENT: "aria-current",
	/** The WAI-ARIA state of a toggle that is pressed, such as a count that states the reader's own reaction. */
	ARIA_PRESSED: "aria-pressed",
	ARIA_EXPANDED: "aria-expanded",
	ARIA_SORT: "aria-sort",
	TAB_INDEX: "tabindex",
	/** On a view's element while files are over it or it keeps them (`FileDropController`). */
	DROP: "data-drop",
	TAP_ACTION: "data-tap-action",
	TAP_TARGET: "data-tap-target",
	TAP_ACTIVE: "data-tap-active",
	TAP_UNDO: "data-tap-undo",
	/** On the tap actions' toolbar, whose presses prime an action rather than apply one. */
	TAP_TOOLBAR: "data-tap-toolbar",
	/** On an element that isn't a link and opens a pane on a press, such as a table's row or a card: the address of that pane, which the page reads as it reads a link's. */
	OPENS: "data-opens",
	DATA_COPY: "data-copy",
	DATA_MINIMIZED: "data-minimized",
	/** On a view opened at a moment of actuality's history: that moment, which the view shows (`TimelineViewController`). */
	SNAPSHOT_TIME: "data-snapshot-time",
	/** On an image or frame an artifact frame holds: the address of actuality's artifact it shows once the page has read it. */
	DATA_ARTIFACT: "data-artifact",
	/** Declared by an overlay while it covers the views beneath it. A framing positions its subject clear of every element
	 *  that carries this attribute, and repositions when one is added or removed, so a node isn't rendered under a panel. */
	DATA_COVERS_VIEWS: "data-covers-views",
	/** The height in px a graph's node is drawn at now, which its entry in the graph's reading states. */
	DATA_DRAWN_HEIGHT: "data-drawn-height",
	/** On the graph's audio control: the state of its playback, by the media event of HTML that began it. */
	PLAYBACK: "data-playback",
	DATA_MAXIMIZED: "data-maximized",
	/** A pane docked along the bottom of the app, where every other pane is a column in the strip. */
	DOCKED: "docked",
	/** Declared by an element whose controls open, close and pin the docked pane, so a click in it isn't a click
	 *  elsewhere that closes the pane. */
	DOCK_CONTROLS: "data-dock-controls",
	DATA_CONTROLS_ON: "data-controls-on",
	PINNED: "pinned",
	ACTIVE: "active",
	CLOSABLE: "closable",
	COLLAPSED: "collapsed",
	HAS_SPINE: "has-spine",
	SPINE: "spine",
	GROWS: "grows",
	IS_LAST: "is-last",
	SHOW_CONTROLS: "data-show-controls",
	/** Set by a pane on its view while the pane shows its details, so the view adds what it states of its subject. */
	SHOW_DETAILS: "data-show-details",
	COLUMN_TYPE: "column-type",
	/** Reflected by a chat message from the message it renders: its role, turn status, turn seqPath and recorded note. */
	DATA_ROLE: "data-role",
	DATA_STATUS: "data-status",
	DATA_RECORD: "data-record",
	/** On a graph view that shows a scene, chosen by its reader or declared by the index's type: the scene's name, from when the view shows it until
	 *  a reader changes an option the scene states. */
	SCENE: "data-scene",
	/** On a view that holds a control that keeps it with its reader's active record: whether the control is on. The page follows at once the address
	 *  a step of another caller returned for the view only where it is. */
	FOLLOWS: "data-follows",
	/** On a step's form once its call ends: one of `CALL_OUTCOME`. The form states `aria-busy` while the call runs. */
	CALL_OUTCOME: "data-outcome",
	/** On the column strip: the key of its active pane (`activePane`), the column in which a reader acts. */
	ACTIVE_PANE: "data-active-pane",
	/** The WAI-ARIA value of a range, such as the position a rail states as a scrollbar. */
	ARIA_VALUE_NOW: "aria-valuenow",
	/** The WAI-ARIA state of an element whose content is changing, such as a step's form while its call runs. */
	ARIA_BUSY: "aria-busy",
	/** On each component around a wait (`<shu-waiting>`), its view, its pane and the page among them, for as long as the wait stands: what it waits for. */
	LOADING: "data-loading",
} as const;

/** The state a view holds once a tap action applies to it, which the undo's tooltip and a pane's title state. */
export const TAP_ACTION_STATE: Readonly<Record<TTapAction, string>> = {
	close: "closed",
	minimize: "minimized",
	maximize: "maximized",
	settings: "showing its settings",
	pin: SHU_ATTR.PINNED,
	position: SHU_ATTR.DOCKED,
	copy: "copied",
	jsonld: "copied as JSON-LD",
	inspect: "inspected",
	graph: "shown in the graph",
};

/** The shares of the strip's width the active column takes, where each other column that shares the strip takes one, so the pane a
 *  reader reads has a reading width while five columns are open. */
export const ACTIVE_PANE_SHARES = 2;

/** The tap actions whose state a pane holds where it stands in the strip, which its title states. */
const { minimize, maximize, pin, position } = TapActionSchema.enum;
export const PANE_STATE_ACTIONS: readonly TTapAction[] = [minimize, maximize, pin, position];

/** The tooltip of the control that undoes `action`: the state the view holds, then the undo. */
export const tapUndoTitle = (action: TTapAction): string => `${TAP_ACTION_STATE[action]}; ${tapUndoLabel(action)}`;

/** The tooltip of a pane's title: its label, and each state of `held` the pane holds, as "Notes: minimized, pinned". */
export const paneStateTitle = (label: string, held: readonly TTapAction[]): string =>
	held.length === 0 ? label : `${label}: ${held.map((action) => TAP_ACTION_STATE[action]).join(", ")}`;

/** A response whose turn completed. */
const COMPLETED_REPLY = `[${SHU_ATTR.DATA_ROLE}='${ChatRoleSchema.enum.llm}'][${SHU_ATTR.DATA_STATUS}='${ChatStatusSchema.enum.completed}']`;
/** The selectors a transcript's chat message matches, by the attributes it reflects. A selector places one of them in
 *  the transcript (`:nth-child(n of match)`), since a message's tag doesn't distinguish a question from a response.
 *  A message the transcript hides is one of a branch the reader isn't on, or one that arrived after their place.
 *  Single quotes let a feature embed a selector in a quoted step argument. */
export const CHAT_MESSAGE_MATCH = {
	SHOWN_QUESTION: `[${SHU_ATTR.DATA_ROLE}='${ChatRoleSchema.enum.user}']:not([hidden])`,
	COMPLETED_REPLY,
	SHOWN_REPLY: `${COMPLETED_REPLY}:not([hidden])`,
} as const;

/** The methods a view names when it requests the service's whole graph grouped into clusters, or the unification on
 *  offer. They are named here with every other repeated literal, so a caller doesn't spell them. */
export const RPC_METHOD = {
	CLUSTERED_QUADS: "GraphSourceStepper-getClusteredQuads",
	/** The unification, as a read. The panel and the chain view request it to stay current. */
	AS_OF: "Haibun-asOf",
	/** The combinator that proves statements under the hypothesis an assertion set states, as a read. */
	ASSUMING: "Haibun-assuming",
	/** The understanding commands: what a thing is (its axioms), why it is so (its derivation), what can be done with it, and
	 *  where it fits (the graph view). */
	SHOW_AXIOMS: "GraphSourceStepper-showAxioms",
	SHOW_DERIVATION: "LogicStepper-showDerivation",
	/** The derivation actuality recorded for a step, as a read, which a step's why opens. */
	RECORDED_DERIVATION: "LogicStepper-recordedDerivation",
	/** The derivation of a test requirement's verdict, as a read, which a requirement's why opens. */
	REQUIREMENT_DERIVATION: "LogicStepper-requirementDerivation",
	SHOW_UNIFICATION: "LogicStepper-showUnification",
	/** What the caller holds, by category, and what steps reach from there. */
	SHOW_HOLDINGS: "LogicStepper-showHoldings",
	/** The readings an axiom line's evaluate proves the claim of its frame under where the claim doesn't hold: whether it is refuted,
	 *  and whether it is unknown. */
	NOT_THAT: "LogicStepper-notThat",
	UNKNOWN_WHETHER: "LogicStepper-unknownWhether",
	/** The members a class expression entails, which the authoring view previews. */
	INDIVIDUALS_OF: "LogicStepper-individualsOf",
	/** The claims an axiom line evaluates: an individual's membership, and a class's subsumption. */
	INDIVIDUAL_IS_A: "LogicStepper-individualIsA",
	EVERY_IS_A: "LogicStepper-everyIsA",
	SHOW_VIEW: "ShuStepper-showView",
} as const;

/** The parameters of the `assuming` combinator: the assertion set a call's reads compose, and the statements it proves under the set.
 *  Core's call context names them, in a module a page doesn't load. */
export const ASSUMING_PARAM = { set: "set", statements: "statements" } as const;

/** The classes a row takes against the time cursor: after it (dimmed), and the cursor's row. `SHU_BASE` styles both. */
export const TIME_SYNC_CLASS = { FUTURE: "future-event", CURRENT: "time-current" } as const;

/** The settings groups a host can offer, by name. */
export const SETTINGS_GROUP = { layout: "layout", filters: "filters", scenes: "scenes" } as const;
export type TSettingsGroup = (typeof SETTINGS_GROUP)[keyof typeof SETTINGS_GROUP];
