/**
 * The page targets of shu's views: each control and region a feature or an agent names by its concern, `shu:<local name>`, which
 * the page states as `data-concern`. A keyed target names one of several elements of its concern by the key the page states as
 * `data-concern-key`, such as a graph node's id.
 */
import * as z from "zod";
import { declareTargets } from "@haibun/core/lib/domains/declared-at.js";
import { isConcernCurie, keyedTargetOf } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_VOCABULARY } from "@haibun/core/lib/domains/vocabularies.js";
import { SHU_TAG } from "./elements.js";

const plain = (description: string) => ({ keyed: false, description }) as const;
const keyed = (description: string) => ({ keyed: true, description }) as const;

export const {
	targets: SHU_TARGETS,
	concerns: SHU_CONCERNS,
	declarations: SHU_TARGET_DECLARATIONS,
} = declareTargets(SHU_VOCABULARY, {
	// The tap actions of a pane's strip.
	"tap-action-close": plain("The tap action that closes a pane"),
	"tap-action-minimize": plain("The tap action that minimizes a pane"),
	"tap-action-maximize": plain("The tap action that maximizes a pane"),
	"tap-action-settings": plain("The tap action that opens a pane's settings"),
	"tap-action-pin": plain("The tap action that pins a pane"),
	"tap-action-position": plain("The tap action that moves a pane to another position"),
	"tap-action-copy": plain("The tap action that copies what a pane shows"),
	"tap-action-inspect": plain("The tap action that shows a pane's declaration"),
	"tap-actions-drawer": plain("The strip's control that opens the drawer holding the tap actions"),
	"tap-action-cancel": plain("The strip's control that drops a primed action, shown while it waits for its target"),
	"tap-action-notice": plain("The strip's notice of the primed action and of what the last copy did"),
	"tap-undo": keyed("The button that reverses an applied tap action, by the action"),

	// The page and its strip.
	"page-root": plain("The root of the page's HTML, which holds its header and its main area"),
	header: plain("The page's header"),
	main: plain("The page's main area, which holds its columns"),
	"dock-toggle": plain("The page strip's control that opens and closes the pane docked along the bottom of the page"),
	"page-settings": plain("The page strip's control that opens the page's settings"),
	status: plain("The page strip's statement of the page's connection to actuality"),
	"time-offset": plain("The page strip's statement of the time cursor's offset from now"),
	"playback-popover": plain("The popover that holds the playback controls"),
	"access-indicator": plain("The access indicator, which opens the permissions area"),
	permissions: plain("The permissions panel, inside the access popover"),
	"permissions-actions": plain("The actions the permissions panel lists"),
	"permissions-principals": plain("The principals the permissions panel lists"),
	"permissions-awaiting": plain("The permissions panel's row that states how many requests await a decision, which opens its subject"),
	"permissions-held": plain("An action this reader caches, which opens the record that granted it"),
	"page-key-did": plain("The did:key of the page's own key, alone, which a reader copies"),
	"page-key": plain("The view of the page's own key, which states its did:key and what a holder delegates to it"),
	"page-build": plain("The build the page's code is from, stated where the page didn't start"),
	"search-summary": keyed("A search the actions bar holds in its history, by its number, counted from 0"),
	"mode-select": plain("The actions bar's choice between its modes"),
	"step-select": plain("The actions bar's choice of the step to call"),
	"text-search": plain("The actions bar's field that searches the records' text"),
	"type-select": plain("The index's choice of the type it lists"),
	"sub-search": keyed("A sub-search of the index's type, by its field"),
	"sub-search-option": keyed("A value of a sub-search of the index's type, by its field, a hyphen, `option`, a hyphen and the value"),
	expression: plain("The class expression a search runs, which a reader writes"),

	// The conversation with a model.
	"question-settings": plain("The control that opens the settings of the question being written"),
	"chat-input": plain("The field a reader writes a question in"),
	"chat-submit": plain("The control that sends the question a reader wrote"),
	"ask-attach": plain("The icon that opens the file input, to add files to the question being written"),
	"ask-file": plain("The control that adds a file to the question being written"),
	"ask-file-shown": plain("A file the question being written carries"),
	"chat-output": plain("The conversation's messages"),
	"chat-text": plain("A message's text"),
	"chat-context": plain("The context a question carries to the model"),
	"chat-calls": plain("The calls a turn made"),
	"chat-call-by-reader": plain("The mark of a call the reader ran under the page's key, rather than the turn's model"),
	"chat-record": plain("A message's link to the Note actuality recorded for it"),
	"chat-arrived": plain("The control that states what arrived after a reader scrolled away from the end, and returns them to it"),
	"chat-other-branch": plain("The control that follows another branch of the conversation from a reply"),
	"chat-fork": plain("The control that forks the conversation from a question, sending the question again as it was"),
	"chat-edit": plain("The control that forks the conversation after putting a question in the input to edit"),
	"chat-carries": plain("The records a question's bundle names, each a link"),
	"turn-ran": plain("The record of the step a reader ran beside a refused call, which the next question carries"),
	"turn-allow": plain("The control that allows a refused call's action for the page's later turns"),
	"session-select": plain("The choice of the conversation's session"),
	"model-select": plain("The choice of the model a question is sent to"),
	"providers-without": plain("The providers the page holds no model of, which the model choice names"),
	"no-models": plain("The statement that actuality holds no model to send a question to"),
	"tool-limit": plain("The field that limits how many calls a turn may make"),
	"chat-forking": plain("The statement that the conversation is forking from a question"),
	"turn-run": plain("The control that runs a refused call with the page's key"),
	"turn-held": plain("The statement of the actions the last turn held"),

	// The graph's filter.
	"graph-filter-solo": plain("The graph filter's control that shows one type alone"),
	"graph-filter-schema": plain("The graph filter's control that shows the types' schema"),
	"graph-filter-limit": plain("The graph filter's control of how many records of each type the graph reads"),
	"graph-filter-limit-value": plain("The number of records of each type the graph reads"),
	"graph-filter-recency": plain("The graph filter's control of how recent the records it shows are"),
	"graph-filter-recency-scope": plain("The graph filter's choice of what the recency applies to"),

	// The index.
	query: plain("The index of records"),
	"index-settings": plain("The control that opens the index's settings"),
	"query-table": plain("The index's table of records"),
	"query-row-first": plain("The first row of the index's table"),
	"query-row": plain("A row of the index's table"),
	"query-total": plain("The index's count of the records it found, a link to the collection it counts"),
	"query-results": plain("The index's results"),
	"address-index": plain("A link to the index, offered where the address names a record without its type"),
	"address-type": keyed("A link to the view of a type the page reads, by the type, offered where the address names a record without its type"),
	"query-held-type": keyed("A link to the query of a type actuality holds, by the type, offered where the address names a type it doesn't hold"),
	"query-layout": keyed("The control or the link that shows the index in a layout, by the layout"),
	"query-stream": plain("The cards or the threads of the index, which a card or thread layout shows in place of the table"),
	"query-summary": plain("The line above the index's records that states its type, sub-searches, order, access and count"),
	"query-summary-part": keyed("A part of the index's summary that a setting changes, by the local name of the setting's control and its key"),
	"query-sort": plain("The field the index orders its records by, in its settings"),
	"query-order": keyed("A direction the index orders its records in, in its settings, by the direction"),
	"index-summary": plain("What the index states about itself in the strip it collapses to: which search, and how many it found"),

	// A record's card and thread.
	"access-level": plain("How widely a record is shared, as each view that shows a record's level marks it"),
	card: keyed("A record's card, by the record's id"),
	"card-headline": plain("A card's headline"),
	"card-body": plain("A card's body"),
	"card-count": keyed("A tally of a card, by the tally's id, and by its group after a hyphen where it states one"),
	"card-relation": plain("The record a card's record threads under past its parent: off the page, in another thread, or in its own cycle"),
	"card-branch": keyed("The control that collapses or opens a thread's replies, by the record's id"),
	"card-refusal": plain("Why a press on a card's count was refused"),
	"thread-item-type": plain("A thread card's type"),
	"thread-sender": plain("Who sent a thread card's record"),
	"thread-unreplied": plain("The mark of a thread card that has no reply"),
	"thread-edited": plain("The mark of a thread card whose record was edited"),

	// A record's view.
	"browser-column": plain("A column of the record browser"),
	"entity-details": plain("A record's view, once its record has opened"),
	"entity-field": keyed("A field's value in a record's view, by the field's name"),
	"entity-fields": plain("The table of a record's fields in its view"),
	"entity-governance": plain("The table of the fields that govern a record, such as its access"),
	"entity-body": keyed("A literal body of a record's view, by its field's name"),
	"field-json": keyed("The JSON a field carries, shown as a tree, by the field's name"),
	vocab: keyed("The vocabulary prefix of a field's IRI, by the field's name"),
	json: keyed("A JSON object or array in a tree, by its name, or `root`"),
	"body-reading": plain("The statement that a record's body is being read"),
	"entity-frame": plain("The frame that states a Class or Property record: its axioms in DL notation and in Manchester syntax"),
	"entity-offer": keyed("A call a record offers, by its rel"),
	"type-value": plain("One of the classes an `@type` field names, a link to that class's view"),
	"predicate-link": plain("A link to a predicate's view"),
	"predicate-link-first": plain("The first link to a predicate's view"),
	"email-body-iframe": plain("The sandboxed iframe that shows a record's HTML body"),
	"body-document": plain("A JSON body, closed under its own disclosure until a reader opens it"),
	"body-refs": plain("The references a body shown in the sandboxed iframe makes, listed beside it where they work"),
	"body-reading-switch": plain("A button that shows one reading of a record's content; the one shown is pressed"),
	"ref-section": plain("A record's section of references"),
	"entity-more-references": plain("The control that shows more of a record's references"),
	"entity-provenance": plain("The links the store adds to every record, such as its provenance, which the record's details hold"),
	"record-vocabulary": plain("The disclosure of the vocabulary term of each of a record's fields, in its details"),
	"record-json": plain("The disclosure that holds the whole record as JSON, last in its details"),
	"record-details": plain("What a record states beyond its reading, shown while its pane shows its details"),
	"entity-heading": plain("Who a record is from and to and when it was published, under its title"),
	"entity-stub": plain("A record's view before its record has opened"),
	edge: keyed("The link to an edge's target, by the edge's relation"),
	spinner: plain("The mark of a read in progress"),
	"annotated-body": plain("A record's body with its annotations"),
	"annotated-body-selected": plain("The passage the annotated body shows selected, which holds the keyboard's focus"),
	"annotated-content": plain("The text of the annotated body"),
	"annotation-rail": plain("The rail beside the annotated body that holds its notes"),
	"annotation-glyph-rail": plain("The rail of glyphs that mark where the annotated body's notes are"),
	"annotation-card": plain("A note on the annotated body"),
	"annotation-card-link": plain("A note's link to the passage it quotes"),
	"annotation-toggle": plain("The control that shows and hides a record's annotations"),
	"annotation-highlight": plain("A passage of the annotated body that a note quotes"),
	"annotation-stale-notes": plain("The notes on an earlier text of the Body the annotated body shows, listed without highlights"),
	"annotation-stale-note": plain("A note on an earlier text of the Body the annotated body shows"),
	"annotation-card-modified": plain("A note's mark that the text changed after the note quoted it, and its link to the note's anchor"),
	"annotation-card-details": plain("A note's details"),
	"annotation-passage-call": plain("A call a record offers on a passage a reader selects in the annotated body, such as a tag of the passage"),
	"annotation-tag": plain("A tagging's chip in the annotated body's rail"),
	"annotation-tag-recall": plain("The control that recalls a tagging from the annotated body's rail"),
	"annotation-refusal": plain("Why the annotated body's call through a link of its record was refused"),
	"annotation-compose": plain("The form that writes a note on a passage of the annotated body"),
	"annotation-compose-input": plain("The field of the form that writes a note on a passage"),
	"annotation-kinds": plain("The choice of the kinds of note the annotated body shows"),
	"annotation-preparing": plain("The statement that the annotated body is preparing its text"),
	"entity-controls": plain("The controls of a record's view"),
	"entity-from-store": plain("The mark of a record's view read from the store"),

	// The steps a record offers.
	"record-steps": plain("The steps a record offers or takes, rendered as controls beside it"),
	"record-step": keyed("A step a record offers, by the step's name"),
	"record-steps-more": plain("The control that shows more of the steps a record offers"),
	"record-step-outcome": plain("What a step a record offers returned"),

	// The monitor.
	"monitor-produced": plain("What a step produced, shown on its own row: a screenshot taken during it"),
	"monitor-substeps": plain("The control that shows or hides the steps run to carry out other steps"),
	"monitor-established-by": plain("On a substep's row, the step it was run to carry out"),
	"monitor-log-stream": plain("The monitor's rows of actuality"),
	"monitor-log-row": plain("A row of the monitor"),
	"monitor-log-row-first": plain("Actuality's first row: on the page once a reader has reached the start of actuality and it has loaded"),
	moment: plain("A row's control that moves the time cursor to the row's moment"),

	// The scroll rail every virtualized column and the annotated body share.
	"scrollbar-rail": plain("A scroll rail"),
	"scrollbar-thumb": plain("A scroll rail's thumb"),
	"scrollbar-marker": plain("A mark on a scroll rail"),
	"scrollbar-cursor": plain("A scroll rail's mark of the time cursor"),
	"scrollbar-pos-top": plain("A scroll rail's control that moves to the top"),
	"scrollbar-pos-bottom": plain("A scroll rail's control that moves to the bottom"),
	"settings-window-size": plain("The setting of the window's size"),

	// A type's or a domain's view.
	"type-description": plain("What a type is, on its view"),
	"type-system-schema": plain("A type's schema, on its view"),
	"type-schema-graph": plain("The graph of a type's schema, on its view"),
	"type-values": plain("The values a domain lists, on its view"),
	"type-returned-by": plain("The steps that return a type, on its view"),
	"type-taken-by": plain("The steps that take a type, on its view"),
	"type-instances": plain("A type's individuals, on its view"),

	// An action's view, a step's definition and the list of views.
	"action-column": plain("An action's view, by the steps this page may call that it allows"),
	"action-column-step": plain("A step an action allows"),
	"action-column-requirer": plain("A step that requires an action"),
	"action-column-holds": plain("Whether the page holds an action"),
	"step-definition": plain("A step as actuality declares it"),
	"step-definition-pattern": plain("A step's line"),
	"step-definition-source": plain("The source that declares a step"),
	"step-definition-param": plain("The domain of a step's argument"),
	"step-definition-products": plain("The domain of what a step returns"),
	"step-definition-choose": plain("A step's choice"),
	"step-definition-lacks": plain("The action a step requires that the page lacks"),
	"views-picker": plain("The list of views a deployment declares"),
	"views-picker-row": keyed("A row of the list of views, by the component it opens"),

	// A refusal, a record's claims and a step's proof.
	refusal: plain("A refusal"),
	"refusal-cause": plain("A refusal's cause"),
	"refusal-status": plain("A refusal's status"),
	"refusal-remedy": plain("A refusal's remedy, a control"),
	"entity-claims": plain("The claims the reasoner made about a record"),
	"entity-claim": plain("A claim the reasoner made about a record"),
	"entity-claim-proof": plain("A claim's proof"),
	"entity-claim-status": plain("A claim's status"),
	"entity-field-status": keyed("The status beside a field a claim names, by the field's name"),
	"entity-field-evidence": keyed("The link from a field to the passage that quotes its value, by the field's name"),
	"entity-field-evidence-stale": keyed("A passage of a field's evidence whose Body changed after the passage quoted it, by the field's name"),
	"entity-claim-made-by": plain("What made a claim"),
	why: plain("The control that opens the proof actuality recorded for a step"),
	"step-contract": plain("Whether a step's contract held, on the step's detail"),
	"step-detail": plain("A step's record, as its detail shows it"),

	// Playback.
	"playback-play": plain("The control that plays actuality back"),
	"playback-speed": plain("The speed actuality plays back at"),
	"playback-restart": plain("The control that plays actuality back from its start"),
	"playback-live": plain("The control that follows actuality as it runs"),

	// A column's pane.
	pane: keyed("A pane, by its address id, such as a view's tag"),
	"pane-spine": plain("A pane's spine, shown while it is collapsed"),
	"pane-label": plain("A column's label in its header, which activates the column"),
	"pane-actions": plain("A pane's tap actions"),
	"pane-declaration": plain("What a pane shows of its declaration while the inspect tap action stands applied"),
	"pane-declaration-tag": plain("The tag a pane's declaration states"),
	"pane-declaration-title": plain("The title a pane's declaration states"),
	"pane-declaration-description": plain("The description a pane's declaration states"),
	"pane-declaration-concern": plain("The concern a pane's declaration states"),
	"pane-declaration-type": plain("The type a pane's declaration states"),
	"pane-component-source": plain("The source of a pane's component"),
	"pane-declaration-source": plain("The source of a pane's declaration"),
	"pane-declaration-schema": plain("The schema a pane's declaration states"),
	"pane-declaration-summary": plain("The summary of a pane's declaration"),
	"pane-declaration-explain": plain("The control that explains a pane's declaration"),
	"column-strip": plain("The strip of columns, which states its active pane's key"),

	// The client cache.
	"client-cache-view": plain("The client cache view: what the page caches of actuality"),
	"client-cache-section": keyed("A section of the client cache view, by the section"),
	"client-cache-status": plain("The client cache's status"),
	"client-cache-cursor": plain("The client cache's time cursor"),
	"client-cache-reading-at": plain("The moment actuality is read around, or that its newest records are being followed"),
	"client-cache-server": plain("When the server last responded to this page, or that it has not"),
	"client-cache-registry": plain("The step registry the client cache holds"),
	"client-cache-live": keyed("The live count at a level, by the level, and its newest instant, by the level and `-newest`"),
	"client-cache-source": keyed("A value of one source's row, by its level, a hyphen and the value's name or the source's state"),
	"client-cache-actuality": keyed("One held actuality's row, by its key, and a value or a control of the row, by its key, a hyphen and the value's name"),
	"client-cache-held": plain("The list of actualities this device holds"),
	"client-cache-reading": plain("The actuality being read, named by the features it ran"),
	"client-cache-read-earlier": plain("The control that reads the newest actuality this device holds other than the one being read"),
	"client-cache-deleted": plain("What the last deletion removed: the actuality and how many of its records went"),
	"client-cache-delete-confirm": plain("The control that deletes the actuality whose delete a reader pressed"),
	"client-cache-delete-cancel": plain("The control that keeps the actuality whose delete a reader pressed"),
	"client-cache-delete-refused": plain("Why this device didn't delete the actuality a reader confirmed, with a read of the device as its remedy"),
	"client-cache-idb": keyed("An IndexedDB store's records, by its database, a hyphen and its store"),
	"client-cache-graph": keyed("A value of one database's graph, by the database's name, a hyphen and `held`, `bound` or `dropped`"),

	// The document view.
	"document-view": plain("The document view of actuality"),
	"doc-heading": keyed("A heading's block, by the heading's anchor"),
	"doc-step-caption": plain("The step that took an expanded screenshot, at the expanded frame's foot"),

	// The class browser.
	"class-browser-root": plain("The class browser"),
	"class-browser-mode": plain("The class browser's choice of mode"),
	"class-browser-context": plain("The class browser's context view"),
	"class-browser-fit": plain("The class browser's control that fits the graph to its view"),
	"class-browser-rotate-xy": plain("The class browser's control that rotates the graph about its vertical axis"),
	"class-browser-rotate-z": plain("The class browser's control that rotates the graph about its depth axis"),
	"class-browser-individuals": plain("The class browser's view of individuals"),

	// The polymorphic graph view.
	"graph-node": keyed("The entry of a node in the graph's reading, by the node's id"),
	"graph-node-line": plain("A node's line in the graph's reading"),
	"graph-task-earlier": keyed("The control in a task's line of the graph's reading that moves its start and end a day earlier, by the task's id"),
	"graph-task-later": keyed("The control in a task's line of the graph's reading that moves its start and end a day later, by the task's id"),
	"polymorphic-graph-view-root": plain("The polymorphic graph view's root"),
	"polymorphic-a-scene": plain("The graph's scene"),
	"polymorphic-graph-container": plain("The element that holds the graph's drawing"),
	"polymorphic-a11y": plain("The graph's accessible reading"),
	"polymorphic-a11y-read-on": plain("The control that continues the graph's reading from where it stopped"),
	"polymorphic-a11y-groups": plain("The reading's list of the titles of the boxes drawn around groups"),
	"polymorphic-a11y-lanes": plain("The reading's list of the lifelines a view built on actors draws"),
	"polymorphic-edge": keyed("A relation button in the graph's reading, by its source, predicate and target, each after its length"),
	"polymorphic-axis-legend": plain("What the axes mean where a view gives them a meaning"),
	"polymorphic-counts": plain("The graph's status line: what it shows, what it omits and the access of its records"),
	"polymorphic-main-cam": plain("The graph's camera"),
	"polymorphic-view-type": plain("The choice of how the graph is drawn"),
	"polymorphic-flatten": plain("The control that draws the graph flat"),
	"polymorphic-grouped": plain("The control that groups the graph's nodes"),
	"polymorphic-group-by": plain("The choice of what groups the graph's nodes"),
	"polymorphic-z-time": plain("The control that places the graph's nodes in depth by time"),
	"polymorphic-label-z": plain("The control that places the graph's nodes in depth by label"),
	"polymorphic-node-labels": plain("The control that shows the graph's node labels"),
	"polymorphic-edge-labels": plain("The control that shows the graph's edge labels"),
	"polymorphic-fit": plain("The control that fits the graph to its view"),
	"polymorphic-follow": plain("The control that follows the latest step in the graph"),
	"polymorphic-prune": plain("The control that prunes the graph"),
	"polymorphic-read": plain("The control that reads the graph aloud"),
	"polymorphic-axioms": plain("The head control that opens the axioms of what the graph shows in a pane of their own"),
	"polymorphic-dl": plain("The head toggle of the DL view: the graph's nodes and edges with the axioms the ontology states of them"),
	"polymorphic-settings": keyed("A settings group's head icon, by the group it opens"),
	"polymorphic-rotate-xy": plain("The control that rotates the graph about its vertical axis"),
	"polymorphic-rotate-z": plain("The control that rotates the graph about its depth axis"),
	"polymorphic-latest-step": plain("The latest step the graph shows"),
	"polymorphic-scene-picker": plain("The choice of a saved scene"),
	"polymorphic-scene-name": plain("The field that names a scene to save"),
	"polymorphic-scene-save": plain("The control that saves a scene"),
	"polymorphic-scene-error": plain("Why a scene wasn't saved"),

	// The axioms pane.
	"graph-source-lines": plain("The axioms pane's list of lines"),
	"graph-source-line": keyed("A line of the axioms pane, by its frame's name"),
	"graph-source-passage": plain("A passage's link in the axioms pane"),
	"graph-source-long-literal": plain("A long literal in the axioms pane"),
	"graph-source-passage-stale": plain("A passage in the axioms pane whose Body changed after the passage quoted it"),
	"graph-source-edge-declaration": plain("An edge's declaration in the axioms pane"),
	"graph-source-edge-relation": plain("An edge's relation in the axioms pane"),
	"graph-source-edge-type": plain("An edge's type in the axioms pane"),
	"graph-source-evaluate": plain("The control that evaluates the axioms pane's statement"),
	"graph-source-verdict": plain("The verdict of the axioms pane's statement"),
	"graph-source-reason": plain("The reason for the axioms pane's verdict"),

	// The Unification view and the domain chain.
	"unification-goals": plain("The goals the Unification view lists"),
	"unification-waypoints": plain("The disclosure of the full list of waypoints"),
	"unification-empty": plain("The Unification view's statement that it holds no goal"),
	"unification-chain": plain("The chain of steps to a goal"),
	"unification-reading": plain("The Unification view's reading"),
	"unification-binding": plain("A binding of a path to a goal"),
	goal: keyed("A goal's card, by the goal's domain"),
	"goal-toggle": keyed("The control that opens a goal's paths, by the goal's domain"),
	"goal-finding": keyed("What a goal's assessment found, by the goal's domain"),
	"goal-description": keyed("A goal's description, by the goal's domain"),
	"goal-name": keyed("A goal's name, by the goal's domain"),
	"goal-facts": keyed("The facts a goal's assessment read, by the goal's domain"),
	"goal-graph": keyed("The graph of a goal's paths, by the goal's domain"),
	"path-card": keyed("A path to a goal, by the goal's index, a hyphen and the path's index"),
	"start-path": keyed("The control that starts a path to a goal, by the goal's domain, a hyphen and the path's index"),
	waypoint: keyed("A waypoint, by its outcome"),
	"waypoint-proof": keyed("The disclosure of the statements that prove a waypoint, by its outcome"),
	"waypoint-run": keyed("The control that runs a waypoint's wayfare, by its outcome"),
	"waypoint-state": keyed("The state of a waypoint's verdict, ensured or needs proof, by its outcome"),
	"waypoint-select": keyed("The control that selects a waypoint, lighting the features that establish it and use it, by its outcome"),
	"waypoint-standing-query": keyed("The link to the standing query a waypoint is registered as, by the waypoint's outcome"),
	"waypoint-unwatched": keyed("The cause the read rule states of a waypoint whose proof isn't a read, which isn't registered as a standing query, by its outcome"),
	"waypoint-conformed-by": keyed("The list of the records that state dcterms:conformsTo to a waypoint, each with its task states, by the waypoint's outcome"),
	"domain-chain-graph": plain("The domain chain's graph"),
	"domain-chain-reading": plain("The domain chain's reading"),
	"domain-chain-findings": plain("What the unification's lint found"),
	"domain-chain-finding": plain("A finding of the unification's lint"),
	"domain-chain-declaration": plain("A finding's link to the declaration it names"),

	// A step's form, each part by its call's prefix: the step's key, a hyphen and the call's index.
	"step-call": keyed("A step's form, by its call's prefix"),
	"step-run": keyed("A step form's run control, by its call's prefix"),
	"step-input": keyed("A step form's input, by its call's prefix, a hyphen and the parameter's test name"),
	"step-loading": keyed("The wait while a step form's call runs, by its call's prefix"),
	"step-success": keyed("The success of a step form's call without an output schema, by its call's prefix"),
	"step-entailment": keyed("The entailment a step form states, by its call's prefix"),
	"step-inline-field": keyed("The one field of a call a reader fills in place, by its call's prefix"),
	"step-inline-send": keyed("The send control of a call a reader fills in place, by its call's prefix"),
	"combobox-ready": keyed("The mark a combobox states once its options have loaded, by the target its input states"),
});

/** The concern of one of shu's page targets, `shu:<local name>`. */
export type TShuConcern = (typeof SHU_CONCERNS)[keyof typeof SHU_CONCERNS];

/** A page element's concern, and its key where its target is keyed, as the page states them in `data-concern` and `data-concern-key`. */
export const PageConcernSchema = z.object({ concern: z.string().refine(isConcernCurie, "a concern is a CURIE"), key: z.string().min(1).optional() }).strict();
export type TPageConcern = Readonly<z.infer<typeof PageConcernSchema>>;
/** Returns the concern of the shu target `local`, with `key` where the target is keyed, as a page element states it. */
export const pageConcern = (local: keyof typeof SHU_CONCERNS, key?: string): TPageConcern =>
	key === undefined ? { concern: SHU_CONCERNS[local] } : { concern: SHU_CONCERNS[local], key };

/** The page's panes as containers a step names, `in ${PANES.GRAPH}, …`: each pane's target, keyed by its address id. */
export const PANES = {
	GRAPH: SHU_TARGETS.pane(SHU_TAG.POLYMORPHIC_GRAPH_VIEW),
	QUERY: SHU_TARGETS.pane("query"),
	ACTIONS: SHU_TARGETS.pane(SHU_TAG.ACTIONS_BAR),
	MONITOR: SHU_TARGETS.pane(SHU_TAG.MONITOR_COLUMN),
	DOCUMENT: SHU_TARGETS.pane(SHU_TAG.DOCUMENT_COLUMN),
	UNIFICATION: SHU_TARGETS.pane(SHU_TAG.UNIFICATION),
} as const;

/** The key of the `callIndex`th form of the step whose key is `stepKey`, which each part of the form states: the form, its run
 *  control, the wait while it runs and the rest. An input's key adds its parameter's test name after a hyphen. */
export const stepCallKey = (stepKey: string, callIndex: number | string): string => `${stepKey}-${callIndex}`;
/** The key of the ready mark of the combobox whose input states `concern`, and `key` where its target is keyed: the input's target
 *  as a line writes it. */
export const comboboxReadyKey = (concern: string, key?: string): string => (key === undefined ? concern : keyedTargetOf(concern, key));
/** The key of a card's tally of the records `countId` names, such as `likes`, and of one group of it by `bucket`. */
export const cardCountKey = (countId: string, bucket?: string): string => (bucket === undefined ? countId : `${countId}-${bucket}`);
/** The key of the relation button of a graph's reading for the edge from `source` by `predicate` to `target`: each part after
 *  its length, so no part's text can end another part. */
export const graphEdgeKey = (source: string, predicate: string, target: string): string => [source, predicate, target].map((part) => `${part.length}-${part}`).join("-");
