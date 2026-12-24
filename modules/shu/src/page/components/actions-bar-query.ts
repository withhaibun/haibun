/**
 * The actions bar's search mode: the text search, the level records are selected at, and the searches recorded in the bar's history. The Index
 * settings hold the type, its sub-searches and the class expression. A reader's change of the text writes the view query, and the
 * search the bar describes is announced as a filter change, which the query runs. The trail label names what the search is about,
 * for the bar's breadcrumb.
 */
import { labelledAs } from "./accessible-attributes.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { fieldLabel } from "../../domains/aria.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { html, type ReactiveController, type TemplateResult } from "lit";
import { SHU_EVENT, SHU_TAG, NOTHING_SELECTED_LABEL } from "../../domains/elements.js";
import type { TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { viewQuery, appAccessLevel } from "../controllers/view-query-controller.js";
import { HASH_WRITE } from "../controllers/hash-controller.js";
import { serializeViewQuery } from "../derivations/view-query.js";
import { contextLabel, isEntitySelection, type TContextExtra } from "../derivations/layout.js";
import type { TControllerHost } from "./controller-host.js";
import type { ShuActivityHistory } from "./shu-activity-history.js";
import { ShuSearchSummary } from "./shu-search-summary.js";
import { readSlashCommand } from "../derivations/step-input.js";
import { ClockController } from "../controllers/clock-controller.js";

/** The name of the typed search's trailing pause. */
const TYPED_SEARCH = "typed-search";

/** How long typing rests before the search text is committed. */
export const SEARCH_DEBOUNCE_MS = 300;

/** What the query reads from the bar: the history searches are recorded in, and the breadcrumb it requests to
 *  read the trail label again. */
type TActionsBarQueryDeps = { history: ShuActivityHistory; onTrailChange: () => void };

export class ActionsBarQuery implements ReactiveController {
	readonly #host: TControllerHost;
	readonly #deps: TActionsBarQueryDeps;
	#contextPatterns: TContextPattern[] = [];
	/** The level every query here selects records at, opening at the level the page opened at, so the bar and the snapshot
	 *  cannot open at different levels. */
	#readLevel = appAccessLevel();
	#trailLabel = NOTHING_SELECTED_LABEL;
	/** Each recorded search's number, never reused, so removing one never leaves two sharing a page target key. */
	#searchNumber = 0;
	/** The search box's text when it took the focus, undefined while the box doesn't hold the focus. */
	#heldAtFocus: string | undefined;
	/** The search typed text commits after a trailing pause (`SEARCH_DEBOUNCE_MS`). */
	#clock: ClockController;

	constructor(host: TControllerHost, deps: TActionsBarQueryDeps) {
		this.#host = host;
		this.#deps = deps;
		host.addController(this);
		this.#clock = new ClockController(host);
	}

	hostDisconnected(): void {
		this.#cancelPendingSearch();
	}

	/** After each render, the search box shows the stored text. It is uncontrolled while a reader types, so never while it
	 *  has focus. */
	hostUpdated(): void {
		const input = this.#searchBox();
		if (!input || this.#host.shadowRoot?.activeElement === input) return;
		const q = viewQuery.signals.q.get();
		const text = q === null ? "" : q;
		if (input.value !== text) input.value = text;
	}

	get readLevel(): AccessQueryLevel {
		return this.#readLevel;
	}

	/** The type the index reads, which the Index settings choose, or empty text where it doesn't read one. */
	get selectedLabel(): string {
		const label = viewQuery.signals.label.get();
		return label === null ? "" : label;
	}

	get trailLabel(): string {
		return this.#trailLabel;
	}

	/** Take the context a view offers: its patterns, the access it reads at, and its total and label, which the trail names. */
	setContext(patterns: TContextPattern[], readLevel: AccessQueryLevel, extra?: TContextExtra): void {
		this.#contextPatterns = patterns;
		this.#readLevel = readLevel;
		if (!isEntitySelection(patterns)) this.#trailLabel = contextLabel(patterns, extra);
		this.#deps.onTrailChange();
	}

	/** The search mode's input line: the mode and the text the search reads. The Index settings hold the type the search reads. */
	template(modeToggle: TemplateResult): TemplateResult {
		return html`<div class="filter-bar">
			${modeToggle}
			<input type="text" class="text-search" data-concern=${SHU_CONCERNS["text-search"]} ${labelledAs(fieldLabel(ViewQuerySchema.shape.q))} placeholder="search..." @input=${this.#onTextInput} @focus=${this.#onTextFocus} @blur=${this.#onTextBlur} />
		</div>`;
	}

	/** Emit the search the bar now describes, with its read level. A reader's search restores the index pane from its spine. */
	#announce(): void {
		this.#trailLabel = contextLabel(this.#contextPatterns, { label: this.selectedLabel });
		this.#deps.onTrailChange();
		this.#host.dispatchEvent(new CustomEvent(SHU_EVENT.FILTER_CHANGE, { detail: { asked: true, readLevel: this.#readLevel }, bubbles: true, composed: true }));
	}

	/** Commit the search text to the view query, the source of the hash and a restore, and announce the search. Typing,
	 *  leaving the box and Go commit the same way. */
	#commitSearch(value: string): void {
		// U-DECISION: the search text replaces the history's entry, so typing doesn't add an entry for each character.
		// A search reads from its first page; the text the query already holds leaves its page as it is.
		const q = value || null;
		viewQuery.set(q === viewQuery.current.q ? { q } : { q, offset: 0 }, HASH_WRITE.replacement);
		this.#announce();
	}

	#searchBox(): HTMLInputElement | null {
		return this.#host.renderRoot.querySelector<HTMLInputElement>(".text-search");
	}

	#cancelPendingSearch(): void {
		this.#clock.cancel(TYPED_SEARCH);
	}

	// U-DECISION: the history records the bar's text searches; a change in the Index settings is held by the address alone.
	/**
	 * Record the committed search in the history as an entry a reader can restore. Only a search that searches, by text or
	 * a class expression, is recorded, and not again while it is the newest entry. The history itself is compared, so a removed
	 * entry lets the same search be recorded again.
	 */
	#recordSearch(): void {
		const query = viewQuery.current;
		if (!query.q && !query.x) return;
		const history = this.#deps.history;
		const newest = Array.from(history.querySelectorAll<ShuSearchSummary>(SHU_TAG.SEARCH_SUMMARY)).at(-1);
		if (newest?.query && serializeViewQuery(newest.query) === serializeViewQuery(query)) return;
		const entry = new ShuSearchSummary();
		entry.query = query;
		// The search's page target is set before the entry connects, so the entry keeps it in place of its tag's concern.
		entry.dataset.concern = SHU_CONCERNS["search-summary"];
		entry.dataset.concernKey = String(this.#searchNumber++);
		history.append(entry);
	}

	#onTextInput = (e: Event): void => {
		const text = searchText((e.target as HTMLInputElement).value);
		this.#cancelPendingSearch();
		if (text !== undefined) this.#clock.trailing(TYPED_SEARCH, SEARCH_DEBOUNCE_MS, () => this.#commitSearch(text));
	};

	#onTextFocus = (e: Event): void => {
		this.#heldAtFocus = (e.target as HTMLInputElement).value;
	};

	// U-DECISION: leaving the search box records a search where its text changed while it held the focus. Choosing the Search mode
	// moves the focus to the box, and a reader who passes through it without typing hasn't searched.
	/** Leaving the search box commits exactly what was typed and records it. */
	#onTextBlur = (e: Event): void => {
		const value = (e.target as HTMLInputElement).value;
		const unchanged = value === this.#heldAtFocus;
		this.#heldAtFocus = undefined;
		const text = searchText(value);
		this.#cancelPendingSearch();
		if (text === undefined || unchanged) return;
		this.#commitSearch(text);
		this.#recordSearch();
	};

	/** Searches for `text`, as the reader typing it and leaving the search box does. */
	enter(text: string): void {
		const box = this.#searchBox();
		if (box) box.value = text;
		this.#cancelPendingSearch();
		this.#commitSearch(text);
		this.#recordSearch();
	}

	/** The search box, where the bar renders it. */
	get inputElement(): Element | null {
		return this.#searchBox();
	}

	/** Moves the focus to the search box. */
	focus(): void {
		this.#searchBox()?.focus();
	}
}

/** The text that a search box's value searches. A value opening with a slash command is a command until Enter runs it, and
 *  isn't searched; a value opening with a double slash searches for its text with one slash. */
function searchText(value: string): string | undefined {
	const command = readSlashCommand(value);
	if (!command) return value;
	return command.kind === "literal" ? command.text : undefined;
}
