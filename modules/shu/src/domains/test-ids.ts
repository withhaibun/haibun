import { SHU_TAG, type TClientCacheSection, type TTapAction } from "./elements.js";
/**
 * Test IDs for Playwright targeting of components defined in @haibun/shu.
 * The components that declare external-component test ids (domains via getConcerns()) hold
 * them; shu must not name them here.
 */
export const SHU_TEST_IDS = {
	ASK: { SETTINGS: "question-settings" },
	TAP_ACTIONS: {
		CLOSE: "tap-action-close",
		MINIMIZE: "tap-action-minimize",
		MAXIMIZE: "tap-action-maximize",
		SETTINGS: "tap-action-settings",
		PIN: "tap-action-pin",
		POSITION: "tap-action-position",
		COPY: "tap-action-copy",
		INSPECT: "tap-action-inspect",
		/** The strip's control that opens the drawer holding the tap actions. */
		DRAWER: "tap-actions-drawer",
		/** The strip's control that lets a primed action go, shown while one waits for its target. */
		CANCEL: "tap-action-cancel",
		/** The strip's notice of the primed action and of what the last copy did. */
		NOTICE: "tap-action-notice",
		/** Prefixes the action of a button that reverses an applied action. */
		UNDO: "tap-undo-",
	},
	APP: {
		ROOT: "shu-app",
		HEADER: "shu-header",
		MAIN: "shu-main",
		/** On the page strip: opens and closes the pane docked along the bottom of the page. */
		DOCK_TOGGLE: "app-dock-toggle",
		PAGE_SETTINGS: "app-page-settings",
		CHAT_INPUT: "app-chat-input",
		CHAT_SUBMIT: "app-chat-submit",
		/** The control that adds a file to the question being written. */
		ASK_FILE: "app-ask-file",
		/** A file the question being written carries. */
		ASK_FILE_SHOWN: "app-ask-file-shown",
		CHAT_OUTPUT: "app-chat-output",
		CHAT_TEXT: "app-chat-text",
		CHAT_CONTEXT: "app-chat-context",
		CHAT_CALLS: "app-chat-calls",
		/** In a turn's calls: marks a call the reader ran, under the page's key, rather than the turn's model. */
		CHAT_CALL_BY_READER: "app-chat-call-by-reader",
		/** A message's link to the Note actuality recorded for it. */
		CHAT_RECORD: "app-chat-record",
		/** On a view whose reader scrolled away from the end: the control that states what arrived and returns them to it. */
		CHAT_ARRIVED: "app-chat-arrived",
		/** On a reply where another branch of the conversation leaves the one shown: follows that branch. */
		CHAT_OTHER_BRANCH: "app-chat-other-branch",
		/** On a question in the history: fork the conversation, sending the question again as it was. */
		CHAT_FORK: "app-chat-fork",
		/** On a question in the history: fork the conversation after putting the question in the input to edit. */
		CHAT_EDIT: "app-chat-edit",
		/** On a question: the records its bundle names, each a link. */
		CHAT_CARRIES: "app-chat-carries",
		/** Beside a refused call the reader ran: the record of the step it ran, which the next question carries. */
		TURN_RAN: "app-turn-ran",
		/** Beside a refused call: allows the call's action for the page's later turns. */
		TURN_ALLOW: "app-turn-allow",
		SESSION_SELECT: "app-session-select",
		QUESTION_SETTINGS: "app-question-settings",
		STEP_SELECT: "app-step-select",
		MODE_SELECT: "app-mode-select",
		MODEL_SELECT: "app-model-select",
		TYPE_SELECT: "app-type-select",
		/** A sub-search of the index's type, by its field after it: `app-select-{field}`, and each value as `app-select-{field}-option-{value}`. */
		SUB_SEARCH: "app-select",
		TEXT_SEARCH: "app-text-search",
		/** The class expression a search runs, which a reader writes. */
		EXPRESSION: "app-expression",
		TIME_OFFSET: "app-time-offset",
		PLAYBACK_POPOVER: "app-playback-popover",
		/** The access indicator, which opens the permissions area. */
		ACCESS_INDICATOR: "app-access-indicator",

		/** The permissions panel, inside the access popover. */
		PERMISSIONS: "app-permissions",
		PERMISSIONS_ACTIONS: "permissions-actions",
		PERMISSIONS_PRINCIPALS: "permissions-principals",
		/** The row stating how many await a decision. A reference, so pressing it opens its subject. */
		AWAITING: "permissions-awaiting",
		/** An action this reader caches. A reference, so pressing it opens the record of what granted it. */
		HELD: "permissions-held",
		/** The page's own key, as the did:key to which a holder delegates. */
		PAGE_KEY: "page-key",
		/** The build the page's code is from, stated where the page didn't start. */
		PAGE_BUILD: "page-build",
	},
	/** The graph filter's own controls, beside its chips. */
	GRAPH_FILTER: {
		SOLO: "graph-filter-solo",
		SCHEMA: "graph-filter-schema",
		LIMIT: "graph-filter-limit",
		LIMIT_VALUE: "graph-filter-limit-value",
		RECENCY: "graph-filter-recency",
		RECENCY_SCOPE: "graph-filter-recency-scope",
	},
	/** HELD_TYPE: a link to the query of a type actuality holds, offered where the address names a type it doesn't hold: `query-held-type-{type}`.
	 *  LAYOUT: the control that shows the index in a layout, or a link to it where the address names a layout the type doesn't have:
	 *  `query-layout-{layout}`. */
	QUERY: {
		ROOT: "shu-query",
		SETTINGS: "index-settings",
		TABLE: "query-table",
		FIRST_ROW: "query-row-first",
		ROW: "query-row",
		RESULTS: "query-results",
		HELD_TYPE: "query-held-type",
		LAYOUT: "query-layout",
		/** The cards or the threads of the index, which a card or thread layout shows in place of the table. */
		STREAM: "query-stream",
		/** The line above the index's records that states its type, sub-searches, order, access and count. A part that a setting
		 *  changes is this id, a hyphen and the test id of the setting's control, which the part opens. */
		SUMMARY: "query-summary",
		/** The field the index orders its records by, in its settings. */
		SORT: "query-sort",
		/** The direction the index orders its records in, in its settings: `query-order-{asc|desc}` for each choice. */
		ORDER: "query-order",
	},
	/** How widely a record is shared, as each view that shows a record's level marks it. */
	ACCESS_LEVEL: "access-level",
	CARD: {
		/** A record's card, by the record's id after it. */
		ROOT: "card",
		HEADLINE: "card-headline",
		BODY: "card-body",
		/** A tally of a card, by the tally's id after it. */
		COUNT: "card-count",
		/** The record a card's record threads under past its parent: off the page, in another thread, or in its own cycle. */
		RELATION: "card-relation",
		/** The control that collapses or opens a thread's replies, by the record's id after it. */
		BRANCH: "card-branch",
		/** Why a press on a card's count was refused. */
		REFUSAL: "card-refusal",
	},
	COLUMN_BROWSER: {
		COLUMN: "browser-column",
		/** A record's view, once its record has opened. */
		ENTITY_DETAILS: "entity-details",
		/** A field's value, by the field's name after it. */
		ENTITY_FIELD: "entity-field",
		/** The frame that states a Class or Property record: its axioms in DL notation and in Manchester syntax. */
		ENTITY_FRAME: "entity-frame",
		/** A call the record offers, by its rel: `entity-offer-{rel}`. */
		ENTITY_OFFER: "entity-offer",
		/** One of the classes an `@type` field names, a link to that class's view. */
		TYPE_VALUE: "type-value",
		PREDICATE_LINK: "predicate-link",
		PREDICATE_LINK_FIRST: "predicate-link-first",
		BODY_IFRAME: "email-body-iframe",
		/** A JSON body, closed under its own disclosure until a reader opens it. */
		BODY_DOCUMENT: "body-document",
		/** The references a body shown in the sandboxed iframe makes, listed beside it where they work. */
		BODY_REFS: "body-refs",
		/** One button per reading of a record's content; the one shown is pressed. */
		BODY_READING: "body-reading-switch",
		REF_SECTION: "ref-section",
		REF_MORE: "entity-more-references",
		/** The links the store adds to every record, such as its provenance, which the record's details hold. */
		PROVENANCE: "entity-provenance",
		/** What a record states beyond its reading, shown while its pane shows its details. */
		RECORD_DETAILS: "record-details",
		/** Who a record is from and to and when it was published, under its title. */
		ENTITY_HEADING: "entity-heading",
		ENTITY_STUB: "entity-stub",
		/** The prefix of an edge target's link, which `edgeTestId` completes with the edge's relation. */
		EDGE: "edge-",
		SPINNER: "spinner",
		ANNOTATED_BODY: "annotated-body",
		/** The passage the annotated body shows selected, which holds the keyboard's focus. */
		ANNOTATED_BODY_SELECTED: "annotated-body-selected",
		ANNOTATED_CONTENT: "annotated-content",
		ANNOTATION_RAIL: "annotation-rail",
		ANNOTATION_GLYPH_RAIL: "annotation-glyph-rail",
		ANNOTATION_CARD: "annotation-card",
		ANNOTATION_CARD_LINK: "annotation-card-link",
		ANNOTATION_TOGGLE: "annotation-toggle",
		ANNOTATION_HIGHLIGHT: "annotation-highlight",
		/** The notes on an earlier text of the Body the annotated body shows, which it lists without highlighting them. */
		ANNOTATION_STALE_NOTES: "annotation-stale-notes",
		ANNOTATION_STALE_NOTE: "annotation-stale-note",
		/** A note card's mark that the text changed after the note quoted it, and its link to the note's anchor. */
		ANNOTATION_CARD_MODIFIED: "annotation-card-modified",
		ANNOTATION_CARD_DETAILS: "annotation-card-details",
		/** A call the record offers on a passage a reader selects in the annotated body, such as a tag of the passage, by its rel. */
		ANNOTATION_PASSAGE_CALL: "annotation-passage-call",
		/** A tagging's chip in the annotated body's rail, and its recall. */
		ANNOTATION_TAG: "annotation-tag",
		ANNOTATION_TAG_RECALL: "annotation-tag-recall",
		/** Why the annotated body's call through a link of its record was refused. */
		ANNOTATION_REFUSAL: "annotation-refusal",
		ENTITY_CONTROLS: "entity-controls",
		FROM_STORE: "entity-from-store",
	},
	/** The steps a record offers or takes, rendered as controls beside it. */
	RECORD_STEPS: {
		ROOT: "record-steps",
		STEP: "record-step",
		MORE: "record-steps-more",
		OUTCOME: "record-step-outcome",
		/** The one field a call a reader fills in place, and its send control. */
	},
	MONITOR: {
		/** What a step produced, shown on its own row: a screenshot taken during it. */
		PRODUCED: "monitor-produced",
		/** Whether the steps run to carry other steps out are shown. */
		SUBSTEPS: "monitor-substeps",
		/** On a substep's row, the step it was run to carry out. */
		ESTABLISHED_BY: "monitor-established-by",
		LOG_STREAM: "monitor-log-stream",
		LOG_ROW: "monitor-log-row",
		/** Actuality's first row: on the page only once a reader has reached the start of actuality and it has loaded. */
		FIRST_ROW: "monitor-log-row-first",
	},
	/** The scroll rail every virtualized column and the annotated body share. */
	SCROLLBAR: {
		RAIL: "scrollbar-rail",
		THUMB: "scrollbar-thumb",
		MARKER: "scrollbar-marker",
		CURSOR: "scrollbar-cursor",
		POS_TOP: "scrollbar-pos-top",
		POS_BOTTOM: "scrollbar-pos-bottom",
	},
	/** What every view that follows the time cursor shares. MOMENT: a row's control that moves the cursor to the row's moment. */
	TIME_CURSOR: { MOMENT: "moment" },
	SETTINGS: { WINDOW_SIZE: "settings-window-size" },
	/** A type's or a domain's view: what it is, its schema, its individuals, and the steps that return and take it. */
	TYPE_COLUMN: {
		DESCRIPTION: "type-description",
		SYSTEM_SCHEMA: "type-system-schema",
		SCHEMA_GRAPH: "type-schema-graph",
		VALUES: "type-values",
		RETURNED_BY: "type-returned-by",
		TAKEN_BY: "type-taken-by",
		INSTANCES: "type-instances",
	},
	/** An action, by the steps this page may call that it allows. */
	/** A thread's cards: each card's type and who sent it. */
	THREAD: { ITEM_TYPE: "thread-item-type", SENDER: "thread-sender", UNREPLIED: "thread-unreplied", EDITED: "thread-edited" },
	ACTION_COLUMN: { ROOT: "action-column", STEP: "action-column-step", REQUIRER: "action-column-requirer", HOLDS: "action-column-holds" },
	/** A step as actuality declares it: its line, the domain of each argument and of what it returns, and its choice. */
	STEP_DEFINITION: {
		ROOT: "step-definition",
		PATTERN: "step-definition-pattern",
		SOURCE: "step-definition-source",
		PARAM: "step-definition-param",
		PRODUCTS: "step-definition-products",
		CHOOSE: "step-definition-choose",
		LACKS: "step-definition-lacks",
	},
	/** The list of views a deployment declares: its root, and a row named by the component it opens. */
	VIEWS_PICKER: { ROOT: "views-picker", ROW: "views-picker-row-" },
	REFUSAL: { ROOT: "refusal", CAUSE: "refusal-cause", STATUS: "refusal-status", REMEDY: "refusal-remedy" },
	/** The claims the reasoner made about a record, each with its status, the status beside each field a claim names, and the link
	 *  from a field to the passage that quotes its value. */
	CLAIMS: {
		LIST: "entity-claims",
		CLAIM: "entity-claim",
		PROOF: "entity-claim-proof",
		STATUS: "entity-claim-status",
		FIELD_STATUS: "entity-field-status",
		EVIDENCE: "entity-field-evidence",
		/** A passage of a field's evidence whose Body changed after the passage quoted it. */
		EVIDENCE_STALE: "entity-field-evidence-stale",
		MADE_BY: "entity-claim-made-by",
	},
	/** The control that opens the proof actuality recorded for a step. */
	WHY: "why",
	/** Whether a step's contract held, on the step's detail. */
	STEP_CONTRACT: "step-contract",
	/** A step's record, as its detail shows it, which a feature names as a container. */
	STEP_DETAIL: "step-detail",
	PLAYBACK: { PLAY: "playback-play", SPEED: "playback-speed", RESTART: "playback-restart", LIVE: "playback-live" },
	COLUMN_PANE: {
		/** The prefix of each pane's own test id, which `paneTestId` completes with the pane's address id. */
		PANE: "pane-",
		SPINE: "pane-spine",
		/** The column's label in its header. A press on it activates the column. */
		LABEL: "pane-label",
		ACTIONS: "pane-actions",
		/** What the pane shows of its declaration while the inspect tap action stands applied. */
		DECLARATION: "pane-declaration",
		TAG: "pane-declaration-tag",
		TITLE: "pane-declaration-title",
		DESCRIPTION: "pane-declaration-description",
		CONCERN: "pane-declaration-concern",
		TYPE: "pane-declaration-type",
		COMPONENT_SOURCE: "pane-component-source",
		SOURCE: "pane-declaration-source",
		SCHEMA: "pane-declaration-schema",
		SUMMARY: "pane-declaration-summary",
		EXPLAIN: "pane-declaration-explain",
	},
	/** The strip of columns, which states its active pane's key (`SHU_ATTR.ACTIVE_PANE`). */
	COLUMN_STRIP: { ROOT: "column-strip" },
	PAGE_STRIP: { SETTINGS: "page-settings" },
	/** What the index reports about itself in the strip it collapses to: which search, and how many it found. */
	INDEX_SUMMARY: { ROOT: "index-summary" },
	/** The client cache view: what the page caches of actuality. Every value has its own id, so a feature asserts cache facts
	 *  through the generic steps (`save text from {id} to {var}`, `variable {var} is …`, `matches`) rather than a probe of
	 *  its own: a source's value is `${SOURCE}${level}-${field}` (fields: events, first, newest, page, cached, cached-rows,
	 *  cursor, state); the live count at a level `${LIVE}${level}`; what the device stores of the last run at a level
	 *  `${STORE}${level}-stored` / `-extent`; an IndexedDB store's records `${IDB}${database}-${store}`. */
	CLIENT_CACHE: {
		ROOT: "client-cache-view",
		STATUS: "client-cache-status",
		CURSOR: "client-cache-cursor",
		/** The moment actuality is read around, or that its newest records are being followed. */
		READING_AT: "client-cache-reading-at",
		/** When the server last responded to this page, or that it has not. */
		SERVER: "client-cache-server",
		REGISTRY: "client-cache-registry",
		LIVE: "client-cache-live-",
		/** One source's row: this prefix and its level, then `-events`, `-first`, `-newest`, `-page`, `-cached`,
		 *  `-cached-rows`, `-cursor`, or what it is doing: `-loading` before its first read, `-disconnected` while the
		 *  stream is down, `-behind` from an announcement until a read begun after it has finished, `-loaded` when it has
		 *  read and every announcement is read, `-ended`, `-unavailable`. A feature waits for the state, never for a
		 *  length of time. */
		SOURCE: "client-cache-source-",
		/** One held actuality's row: this prefix and its key, then `-features`, `-reading`, `-began`, `-newest`, `-read`, or
		 *  `-delete` on every actuality but the one being read, which a press replaces with `-confirming` until a reader confirms or
		 *  cancels the deletion. */
		ACTUALITY: "client-cache-actuality-",
		/** The list of actualities this device holds. It is there once the device holds one, so it states that an actuality
		 *  a page read has been written to the device and that the page can return to it. */
		HELD: "client-cache-held",
		/** The actuality being read, named by the features it ran, which is how a reader tells which one they are reading. */
		READING: "client-cache-reading",
		/** Read the newest actuality this device holds other than the one being read. */
		READ_EARLIER: "client-cache-read-earlier",
		/** What the last deletion removed: the actuality and how many of its records went. It is there once a reader has
		 *  deleted an actuality and the actualities have been read again, so it is the state that shows the list no longer
		 *  holds that actuality. */
		DELETED: "client-cache-deleted",
		/** The control that deletes the actuality whose delete a reader pressed. One deletion waits for its confirmation at a time. */
		DELETE_CONFIRM: "client-cache-delete-confirm",
		/** The control that keeps the actuality whose delete a reader pressed. */
		DELETE_CANCEL: "client-cache-delete-cancel",
		/** Why this device didn't delete the actuality a reader confirmed, with the read of the device again as its remedy. */
		DELETE_REFUSED: "client-cache-delete-refused",
		IDB: "client-cache-idb-",
		/** One database's graph: this prefix and the database's name, then `-held`, `-bound` or `-dropped`, the count of the
		 *  oldest quads it dropped to keep within its bound. */
		GRAPH: "client-cache-graph-",
	},
	DOCUMENT: {
		ROOT: "document-view",
		/** A heading's block: this prefix and the heading's anchor (core's headingAnchor of its name). */
		HEADING: "doc-heading-",
		/** The step that took an expanded screenshot, which the expanded frame shows at its foot. */
		STEP_CAPTION: "doc-step-caption",
	},
	/**
	 * The polymorphic graph view: one graph painted as a force cloud, a layered flow, a gantt or a sequence, with the
	 * controls that switch between them. This file holds its ids because the view is shu's.
	 */
	CLASS_BROWSER: {
		ROOT: "class-browser-root",
		MODE: "class-browser-mode",
		CONTEXT_VIEW: "class-browser-context",
		FIT: "class-browser-fit",
		ROTATE_XY: "class-browser-rotate-xy",
		ROTATE_Z: "class-browser-rotate-z",
		INDIVIDUALS_VIEW: "class-browser-individuals",
	},
	POLYMORPHIC_VIEW: {
		/** The prefix of the entry of a node in the graph's reading, which `graphNodeTestId` completes with the node's id. */
		NODE: "graph-node-",
		/** Each node's line in the graph's reading, which a step counts. */
		NODE_LINE: "graph-node-line",
		ROOT: "polymorphic-graph-view-root",
		SCENE: "polymorphic-a-scene",
		GRAPH_CONTAINER: "polymorphic-graph-container",
		A11Y: "polymorphic-a11y",
		/** The control that carries the reading on from where it stopped. */
		A11Y_READ_ON: "polymorphic-a11y-read-on",
		/** The reading's list of the titles of the boxes drawn around groups. */
		A11Y_GROUPS: "polymorphic-a11y-groups",
		/** The reading's list of the lifelines a view built on actors draws. */
		A11Y_LANES: "polymorphic-a11y-lanes",
		/** A relation button in the accessible reading, keyed by its source, predicate and target. */
		EDGE: "polymorphic-edge-",
		/** What the axes mean where a view gives them a meaning: the gantt's calendar span and how many tasks it places. */
		AXIS_LEGEND: "polymorphic-axis-legend",
		/** The status line: what the graph shows, what it omits and the access of its records, once for the graph. */
		COUNTS: "polymorphic-counts",
		CAMERA: "polymorphic-main-cam",
		VIEW_TYPE: "polymorphic-view-type",
		FLATTEN: "polymorphic-flatten",
		GROUPED: "polymorphic-grouped",
		GROUP_BY: "polymorphic-group-by",
		Z_BASIS: "polymorphic-z-time",
		LABEL_AS_Z: "polymorphic-label-z",
		NODE_LABELS: "polymorphic-node-labels",
		EDGE_LABELS: "polymorphic-edge-labels",
		FIT: "polymorphic-fit",
		FOLLOW: "polymorphic-follow",
		PRUNE: "polymorphic-prune",
		READ: "polymorphic-read",
		/** The head control that opens the axioms of what the graph shows in a pane of their own. */
		AXIOMS: "polymorphic-axioms",
		/** The head toggle of the DL view: the graph's nodes and edges with the axioms that the ontology states of them. */
		DL: "polymorphic-dl",
		/** Each settings group's head icon, keyed by the group it opens (see view-head's SETTINGS_GROUPS): the component
		 *  renders from this map and a driver presses from it, so the two cannot name different controls. */
		SETTINGS: { layout: "polymorphic-settings-layout", filters: "polymorphic-settings-filters", scenes: "polymorphic-settings-scenes" },
		ROTATE_XY: "polymorphic-rotate-xy",
		ROTATE_Z: "polymorphic-rotate-z",
		LATEST_STEP: "polymorphic-latest-step",
		SCENE_PICKER: "polymorphic-scene-picker",
		SCENE_NAME: "polymorphic-scene-name",
		SCENE_SAVE: "polymorphic-scene-save",
		SCENE_ERROR: "polymorphic-scene-error",
	},
	/** The axioms pane: its lines, a frame each. */
	/** The axioms pane: its list of lines, each line by this prefix and its frame's name (`graphSourceLineTestId`), and a passage's link. */
	GRAPH_SOURCE: {
		LINES: "graph-source-lines",
		LINE: "graph-source-line-",
		PASSAGE: "graph-source-passage",
		LONG_LITERAL: "graph-source-long-literal",
		PASSAGE_STALE: "graph-source-passage-stale",
		EDGE_DECLARATION: "graph-source-edge-declaration",
		EDGE_RELATION: "graph-source-edge-relation",
		EDGE_TYPE: "graph-source-edge-type",
		EVALUATE: "graph-source-evaluate",
		VERDICT: "graph-source-verdict",
		REASON: "graph-source-reason",
	},
	AFFORDANCES: {
		ROOT: "shu-affordances",
		GOALS_LIST: "affordances-goals",
		/** The disclosure of the full list of waypoints. */
		WAYPOINTS: "affordances-waypoints",
		EMPTY: "affordances-empty",
		CHAIN: "affordances-chain",
		READING: "affordances-reading",
		BINDING: "affordances-binding",
	},
	DOMAIN_CHAIN: {
		ROOT: "shu-domain-chain",
		GRAPH: "domain-chain-graph",
		READING: "domain-chain-reading",
		/** What the affordances' lint found, and each finding. */
		FINDINGS: "domain-chain-findings",
		FINDING: "domain-chain-finding",
		/** A finding's link to the declaration it names. */
		DECLARATION: "domain-chain-declaration",
	},
} as const;

/** The test id of the pane whose address id is `paneId`, such as a view's tag, which a feature names as a container. */
export const paneTestId = (paneId: string): string => `${SHU_TEST_IDS.COLUMN_PANE.PANE}${paneId}`;

/** The test id of the button that reverses the applied tap action `action`. */
export const tapUndoTestId = (action: TTapAction): string => `${SHU_TEST_IDS.TAP_ACTIONS.UNDO}${action}`;

export const cacheSectionTestId = (section: TClientCacheSection): string => `${SHU_TEST_IDS.CLIENT_CACHE.ROOT}-${section}`;

/** The page's panes as containers a step names, `in ${PANES.GRAPH}, …`: each pane's test id, which a feature registers with
 *  `registerTestIds(PANES)`. */
export const PANES = {
	GRAPH: paneTestId(SHU_TAG.POLYMORPHIC_GRAPH_VIEW),
	QUERY: paneTestId("query"),
	ACTIONS: paneTestId(SHU_TAG.ACTIONS_BAR),
	MONITOR: paneTestId(SHU_TAG.MONITOR_COLUMN),
	DOCUMENT: paneTestId(SHU_TAG.DOCUMENT_COLUMN),
	AFFORDANCES: paneTestId(SHU_TAG.AFFORDANCES_PANEL),
} as const;

/** The parts of a step's form, each found by its call's prefix (`<step key>-<call index>`) and the part's suffix: the form itself,
 *  its run control, each input by its parameter's test name after `INPUT`, the wait while the call runs, the success of a call
 *  without an output schema, and the entailment it states. */
export const STEP_FORM = {
	CALL: "step-call",
	RUN: "step-run",
	INPUT: "step-input-",
	LOADING: "step-loading",
	SUCCESS: "step-success",
	ENTAILMENT: "step-entailment",
	INLINE_FIELD: "step-inline-field",
	INLINE_SEND: "step-inline-send",
} as const;

/** The test id of the part `part` (one of `STEP_FORM`) of the `callIndex`th form of the step whose key is `stepKey`. */
export const stepFormTestId = (stepKey: string, callIndex: number | string, part: string): string => `${stepKey}-${callIndex}-${part}`;

/** The test id of a card's count of the records `countId` names, such as `card-count-likes`, or of one group of it by `bucket`. */
export const cardCountTestId = (countId: string, bucket?: string): string => `${SHU_TEST_IDS.CARD.COUNT}-${countId}${bucket === undefined ? "" : `-${bucket}`}`;

/** The test id of a link to an edge's target, by the edge's relation, such as `edge-references`. */
export const edgeTestId = (rel: string): string => `${SHU_TEST_IDS.COLUMN_BROWSER.EDGE}${rel}`;

/** The test id of the axioms pane's line of the frame named `name`, such as `individual Email-1`. */
export const graphSourceLineTestId = (name: string): string => `${SHU_TEST_IDS.GRAPH_SOURCE.LINE}${name}`;

/** The test id of the entry of the node `id` in a graph's reading. */
export const graphNodeTestId = (id: string): string => `${SHU_TEST_IDS.POLYMORPHIC_VIEW.NODE}${id}`;

/** The accessible relation button for a graph edge, unambiguously keyed by its source, predicate and target. */
export const graphEdgeTestId = (source: string, predicate: string, target: string): string =>
	`${SHU_TEST_IDS.POLYMORPHIC_VIEW.EDGE}${[source, predicate, target].map((part) => `${part.length}-${part}`).join("-")}`;
