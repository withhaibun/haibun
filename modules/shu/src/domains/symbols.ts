/**
 * The symbols of the page's own controls and marks, beside core's (`@haibun/core/lib/domains/symbols.ts`), which mark outcomes, states and
 * relations in every surface. Each is stated once with the word that names it and what it does or means, which the element that shows it
 * states as its native title, so one symbol states one thing on the page. A repository rule refuses a glyph that two symbols share, a symbol
 * without a name or a meaning, and a symbol written as a literal elsewhere.
 */
import type { TSymbol } from "@haibun/core/lib/domains/symbols.js";
import { LOGIC_VIEW } from "./elements.js";

export const SHU_SYMBOLS = {
	// The tap actions, by the action's name.
	close: { glyph: "✕", label: "Close", title: "Close it" },
	minimize: { glyph: "―", label: "Minimize", title: "Collapse it to its spine" },
	maximize: { glyph: "⤢", label: "Maximize", title: "Give it the whole strip" },
	settings: { glyph: "⚙", label: "Settings", title: "Show its settings" },
	pin: { glyph: "📌", label: "Pin", title: "Keep it open while other panes open" },
	position: { glyph: "⬓", label: "Position", title: "Dock it along the bottom of the page" },
	copy: { glyph: "⧉", label: "Copy", title: "Copy what it shows" },
	jsonld: { glyph: "{}", label: "Copy as JSON-LD", title: "Copy its records as JSON-LD, which another instance can import" },
	inspect: { glyph: "ⓘ", label: "Inspect", title: "Show its declaration and where it is written" },
	graph: { glyph: "🕸", label: "Show in graph", title: "Show it in the graph" },
	// The drawers and disclosures.
	tapActions: { glyph: "🎛️", label: "Tap actions", title: "Tap actions" },
	columnActions: { glyph: "☰", label: "Column actions", title: "Column actions" },
	collapsed: { glyph: "▸", label: "closed", title: "Closed: a press opens it" },
	expanded: { glyph: "▾", label: "open", title: "Open: a press closes it" },
	raise: { glyph: "▴", label: "raise", title: "Open the docked pane" },
	// The graph's controls.
	fit: { glyph: "⛶", label: "fit", title: "fit the whole graph in view" },
	expand: { glyph: "⤡", label: "expand", title: "show the graph in the whole window, each node where it is drawn, and return it with a second press or Escape" },
	follow: { glyph: "◎", label: "follow", title: "keep the active node centred and readable" },
	prune: { glyph: "✂", label: "prune", title: "prune nodes without an edge" },
	hold: { glyph: "⚓", label: "hold", title: "keep each record's place and the camera when the filter changes" },
	guide: { glyph: "🧭", label: "guide", title: "guide: every node and what it links to, as a list to read and navigate by" },
	legend: { glyph: "\u2139\uFE0E", label: "info", title: "info: what the layout shows, such as its span of time or its places, and the source of its map" },
	axioms: { glyph: "⊢", label: "axioms", title: `${LOGIC_VIEW.explain} the graph: the axioms of what it shows, in a pane of their own, in the ${LOGIC_VIEW.name}` },
	layout: { glyph: "∠", label: "layout", title: "layout: orientation, the view, grouping, depth, labels" },
	filters: { glyph: "∇", label: "filters", title: "filters: types, properties, limits" },
	scenes: { glyph: "☆", label: "scenes", title: "scenes: save this way of looking, return to one" },
	// Playback.
	restart: { glyph: "⏮", label: "restart", title: "Back to the start" },
	pause: { glyph: "⏸️", label: "pause", title: "Pause" },
	live: { glyph: "⏭", label: "now", title: "Back to now, and follow" },
	// Steps, records and files.
	run: { glyph: "➤", label: "run", title: "Run the step" },
	add: { glyph: "＋", label: "add", title: "Add one" },
	remove: { glyph: "−", label: "remove", title: "Remove it" },
	forTheType: { glyph: "★", label: "for the type", title: "Offered for the selected type" },
	open: { glyph: "↗", label: "open", title: "Open it in a pane" },
	download: { glyph: "⇩", label: "download", title: "Download it as a file" },
	search: { glyph: "🔍", label: "search", title: "A search" },
	attach: { glyph: "📎", label: "attach", title: "Add files to the question" },
	annotation: { glyph: "\u270E\uFE0E", label: "annotation", title: "An annotation" },
	// The conversation.
	reader: { glyph: "🧘", label: "question", title: "The question, as the reader asked it" },
	agent: { glyph: "🤖", label: "agent", title: "The agent: the model it uses, the context it takes, and its limits" },
	// Lists, columns and the rail.
	group: { glyph: "▤", label: "group", title: "Records grouped by a value they share" },
	ascending: { glyph: "▲", label: "ascending", title: "Sorted from the least to the greatest" },
	descending: { glyph: "▼", label: "descending", title: "Sorted from the greatest to the least" },
	toStart: { glyph: "⤒", label: "start", title: "To the start" },
	toEnd: { glyph: "⤓", label: "end", title: "To the end" },
	within: { glyph: "›", label: "within", title: "What follows opened from what stands before it" },
	unbounded: { glyph: "∞", label: "no limit", title: "Without a limit" },
	// The state of a chip.
	selected: { glyph: "◆", label: "current", title: "selected: the type of the record the page is on" },
	narrowed: { glyph: "⌕", label: "narrowed", title: "narrowed: fields of its panel narrow what it shows" },
	// The state of a task and of an action, a call that was refused, and a reference the store doesn't hold.
	blocked: { glyph: "⊖", label: "blocked", title: "It requires work that isn't done" },
	unblocked: { glyph: "⊕", label: "unblocked", title: "What it requires is done" },
	ready: { glyph: "●", label: "ready", title: "An agent can take it now" },
	superseded: { glyph: "↷", label: "superseded", title: "Another task replaces it" },
	unstarted: { glyph: "○", label: "open", title: "It isn't done" },
	active: { glyph: "◐", label: "active", title: "It started and hasn't ended" },
	completed: { glyph: "◉", label: "completed", title: "It is done, which no waypoint has verified" },
	abandoned: { glyph: "⊗", label: "failed", title: "It ended without being done" },
	refused: { glyph: "🛑", label: "refused", title: "It was refused before any statement was judged, so it has no verdict" },
	unheld: { glyph: "◌", label: "not held", title: "Another record names it, and the store doesn't hold it" },
	mutual: { glyph: "↔", label: "linked both ways", title: "Each links the other" },
} as const satisfies Record<string, TSymbol>;
