/**
 * The symbols haibun marks things with, each stated once with its name and what it means: the terminal, a report and every view of the page
 * read a symbol from here, so one symbol states one thing. A view's own controls add theirs beside these (shu's `domains/symbols.ts`), and a
 * repository rule refuses a glyph that two symbols share, a symbol without a name or a meaning, and a symbol written as a literal elsewhere.
 *
 * The symbols form one related set, which varies in two visual properties, and each property carries one kind of information.
 *
 * WEIGHT indicates how much a line should interrupt a reader. A symbol of emoji weight indicates an outcome, a warning or an error, which a
 * reader must not miss. A thin glyph indicates a frequent, unremarkable line. A log of ordinary activity then shows thin glyphs, and an
 * exceptional line is visible among them.
 *
 * SHAPE indicates what a symbol reports: a verdict, a tried claim, a returned call or structure. Actuality's verdicts are the check and the
 * cross. A claim actuality tried carries the modal-logic diamond, which indicates possibility. A call actuality handed out has no outcome of
 * its own, so its symbol is the arrow that returns it. Geometric containers indicate structure.
 */

/** A symbol: its glyph, the word that names it, and what it means, which a view states as the native title of the element that shows it. */
export type TSymbol = { glyph: string; label: string; title: string };

export const SYMBOLS = {
	// The outcome of a line, a scenario, a feature or a status a record states.
	passed: { glyph: "✅", label: "passed", title: "It ended as its author expected" },
	failed: { glyph: "❌", label: "failed", title: "It ended in a failure" },
	nestedFailure: { glyph: "◇", label: "failed within its line", title: "A call nested in a line's proof failed, and the line's own verdict states whether the proof holds" },
	returnedToCaller: { glyph: "↩️", label: "returned to its caller", title: "A call that actuality handed out failed, and its caller received the failure" },
	running: { glyph: "⫸", label: "running", title: "It started and hasn't ended" },
	stopped: { glyph: "◼", label: "stopped", title: "It was stopped before it ended" },
	interrupted: { glyph: "↯", label: "interrupted", title: "Its process ended before it did" },
	// The verdict of a statement, and what a later write did to it.
	proved: { glyph: "✓", label: "proved", title: "The records prove the statement" },
	refuted: { glyph: "⊠", label: "refuted", title: "The records refute the statement" },
	unknown: { glyph: "?", label: "unknown", title: "The records don't prove or refute the statement" },
	contradiction: { glyph: "⊥", label: "contradiction", title: "The records both prove and refute the statement" },
	assumed: { glyph: "≈", label: "assumed", title: "The statement rests on input from outside actuality that no claim has determined" },
	"model-derived": { glyph: "✧", label: "model-derived", title: "A model took part in what it states" },
	stale: { glyph: "↻", label: "stale", title: "A later write ended what it depends on as current" },
	revoked: { glyph: "⊘", label: "revoked", title: "It was revoked, so it no longer holds" },
	// Structure, and a line that states no outcome.
	feature: { glyph: "⧇", label: "feature", title: "A feature, which holds scenarios" },
	scenario: { glyph: "⬢", label: "scenario", title: "A scenario, which holds steps" },
	prose: { glyph: "¶", label: "prose", title: "A line a reader reads, which states no outcome" },
	artifact: { glyph: "⌬", label: "artifact", title: "A file or a value a step produced" },
	unmarked: { glyph: "•", label: "line", title: "A line that reports nothing exceptional" },
	info: { glyph: "⊳", label: "info", title: "A line of ordinary activity" },
	warn: { glyph: "⚠️", label: "warning", title: "A line that warns of a condition to look at" },
	error: { glyph: "⛔", label: "error", title: "A line that reports an error, which isn't a verdict" },
	// What a control's step requires, and which option it holds.
	chosen: { glyph: "☑", label: "chosen", title: "The option the control holds" },
	locked: { glyph: "🔒", label: "locked", title: "Its step requires an action that its reader doesn't hold" },
	allowed: { glyph: "🔓", label: "allowed", title: "The held action that allowed the step" },
	// The acts of a discussion, each a relation of a message to what it responds to.
	measure: { glyph: "📊", label: "measure", title: "Measures what it responds to" },
	narrate: { glyph: "💬", label: "narrate", title: "Narrates what it responds to" },
	question: { glyph: "❓", label: "question", title: "Asks about what it responds to" },
	play: { glyph: "▶️", label: "play", title: "Plays it from where it stands" },
	request: { glyph: "🙋", label: "request", title: "Requests a change of what it responds to" },
	grant: { glyph: "🪪", label: "grant", title: "Grants what it responds to" },
	deny: { glyph: "🚫", label: "deny", title: "Denies what it responds to" },
	invoke: { glyph: "⚡", label: "invoke", title: "Invokes what it responds to" },
	// How two things that stand beside each other relate.
	leadsTo: { glyph: "→", label: "to", title: "Leads from what stands before it to what stands after it" },
	comesFrom: { glyph: "←", label: "from", title: "Comes from what stands after it" },
	times: { glyph: "×", label: "times", title: "As many times as the number states" },
} as const satisfies Record<string, TSymbol>;
