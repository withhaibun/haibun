/**
 * <shu-combobox>: a text input that offers options, filters them by what a reader types, and holds the one a reader picks.
 * The list renders in the combobox's own shadow root as a manual popover, so it shows in the top layer above a container
 * that clips, and a click on it lands within the view that holds the combobox. A pick dispatches `combo-change`, and what a reader types
 * dispatches `combo-words`, by which a holder whose options are a part of more records searches them and states what it found (`found`,
 * `matched`).
 */
import { comboboxPart, roleOf, optionPart, labelledAs, decorative } from "./accessible-attributes.js";
import { comboboxReadyKey, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, nothing, unsafeCSS, type TemplateResult } from "lit";
import { state } from "lit/decorators.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { ComboboxSchema, type TComboboxOption } from "../../domains/schemas.js";
import { SHU_METADATA_CSS, SHU_POPOVER_CSS, shuBaseStyles } from "./styles.js";
import { revealInDocument } from "./reveal.js";
import { placeAt } from "./popover-place.js";
import { pointedAt } from "./pointed.js";
import { ClockController } from "../controllers/clock-controller.js";
import { ComboboxController } from "../controllers/combobox-controller.js";
import { isEntered } from "../domains/keys.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** How long after the input loses focus the list closes, so a click on an option lands before it closes, and the name of
 *  that delay. */
const BLUR_MS = 150;
const BLUR = "blur";
/** The least width of the list, which is as wide as the input where the input is wider. */
const LIST_MIN_WIDTH = 200;
/** The id of the list in the combobox's own root, and of the option at `index`, which the input names to a screen reader. */
const LIST_ID = "options";
const optionId = (index: number): string => `${LIST_ID}-${index}`;
/** The line under typed text the control offers as a value of its own. */
const NEW_ENTRY = "new";

/** The attributes a holder sets on the control: its placeholder, its accessible name, its value and the page target of its input. */
const COMBOBOX_ATTR = { placeholder: "placeholder", label: "label", value: "value", concern: "concern", concernKey: "concern-key" } as const;

/** What the list states where more records match than it offers. */
export const moreRecordsSaid = (offered: number, matched: number): string => `${offered} of ${matched} records are offered, and typing the title or the id of another chooses it.`;

export class ShuCombobox extends ShuElement<typeof ComboboxSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: inline-block; font: inherit; }
			.combo-input { font: inherit; font-size: var(--shu-font-md); width: 100%; min-height: var(--shu-input-h); box-sizing: border-box; }
			.list { ${unsafeCSS(SHU_POPOVER_CSS)} padding: 0; display: flex; font-size: var(--shu-font-md); }
			ul { max-height: var(--shu-list-max-h); }
			ul { margin: 0; padding: 0; list-style: none; overflow-y: auto; flex: 0 0 auto; }
			li { display: flex; align-items: baseline; gap: var(--shu-space-2); padding: var(--shu-space-1) var(--shu-space-3); cursor: pointer; white-space: nowrap; }
			li.focused, li[role="option"]:hover { background: var(--shu-bg-hover); }
			li.group { font-size: var(--shu-font-xs); font-weight: 600; letter-spacing: 0.05em; color: var(--shu-fg-faded); background: var(--shu-bg-soft); cursor: default; }
			.choices { display: flex; flex-direction: column; flex: 0 0 auto; }
			.more { display: block; padding: var(--shu-space-1) var(--shu-space-3); color: var(--shu-fg-faded); }
			li.unmatched { color: var(--shu-fg-faded); font-style: italic; cursor: default; }
			.mark { flex: 0 0 1.1em; text-align: center; }
			.option { flex: 1 1 auto; min-width: 0; }
			.chosen { font-weight: 600; }
			.secondary { ${unsafeCSS(SHU_METADATA_CSS)} white-space: nowrap; }
			aside { border-left: var(--shu-border-w) solid var(--shu-border); background: var(--shu-bg-soft); font-size: var(--shu-font-sm); white-space: pre-wrap; padding: var(--shu-space-2) var(--shu-space-3); flex: 1 1 auto; min-width: 240px; max-width: 480px; overflow-y: auto; max-height: inherit; }
		`,
	];

	static observedHtmlAttributes = Object.values(COMBOBOX_ATTR);

	readonly #clock = new ClockController(this);
	readonly #list = new ComboboxController(this);
	/** The value of the option a reader pointed at last, whose details the list shows while it offers the option. */
	@state() private accessor pointed: string | undefined = undefined;
	/** The option a reader picked, whose label the closed control shows where a later search's options leave it out. */
	#picked: TComboboxOption | undefined;
	/** The text a reader typed and left that named no option, which an option read later may hold as its label. */
	#left: string | undefined;

	constructor() {
		super(ComboboxSchema, { value: "", options: [], placeholder: "", label: "", shown: "", accepts: false, found: "", matched: 0 });
	}

	protected override onAttributeChanged(name: string, _old: string | null, val: string | null): void {
		if (val === null) return;
		if (name === COMBOBOX_ATTR.placeholder) this.setState({ placeholder: val });
		if (name === COMBOBOX_ATTR.label) this.setState({ label: val });
		if (name === COMBOBOX_ATTR.value) this.setValue(val);
		// The input carries the page target the host is given, so a change of it renders the input again.
		if (name === COMBOBOX_ATTR.concern || name === COMBOBOX_ATTR.concernKey) this.requestUpdate();
	}

	/** What the control shows for the value it holds, where its holder states it, in place of the chosen option's label. */
	set shown(text: string) {
		this.setState({ shown: text });
	}
	get shown(): string {
		return this.state.shown;
	}

	/** The options the control offers. A parent binds `.options`, and a view that builds the element calls `setOptions`. A title a reader typed
	 *  and left before the options that hold it were read names its option once they are. */
	setOptions(options: TComboboxOption[]): void {
		this.setState({ options });
		const named = this.#left !== undefined && this.#left === this.state.value ? this.#named(this.#left) : undefined;
		if (named === undefined) return;
		this.#left = undefined;
		this.setState({ value: named.value });
	}
	set options(options: TComboboxOption[]) {
		this.setOptions(options);
	}
	get options(): TComboboxOption[] {
		return this.state.options;
	}

	/** Whether text that doesn't name an option is a value of its own, such as the id of a record not yet stored. */
	set accepts(accepts: boolean) {
		this.setState({ accepts });
	}

	/** The words the holder found the options for, empty where they are the first of what it offers. */
	set found(found: string) {
		this.setState({ found });
	}

	/** How many records match what the holder offers, which may be more than its options. */
	set matched(matched: number) {
		this.setState({ matched });
	}

	/** Holds `value` and closes the list. */
	setValue(value: string): void {
		this.setState({ value });
		this.#close();
	}

	/** Holds `value`. A parent binds `.value` at each render, including while a reader picks, so the bound value leaves an
	 *  open list open, and its filter as the reader typed it. */
	set value(value: string) {
		if (value !== this.state.value) this.setState({ value });
	}
	get value(): string {
		return this.state.value;
	}

	/** Enters `text` in the input, as the reader typing it does, which filters the options. */
	enter(text: string): void {
		this.#onInput(text);
	}

	/** What a form reads from the control. Where the control accepts any text and a reader is typing one, it is the option that text names, or else the text,
	 *  and it is the value the control holds otherwise. */
	get entered(): string {
		const typed = this.state.accepts ? this.#list.typed?.trim() : undefined;
		return typed === undefined ? this.state.value : (this.#named(typed)?.value ?? typed);
	}

	/** The option `text` names: the one whose value it is, or else the only one whose label it is. */
	#named(text: string): TComboboxOption | undefined {
		const { options } = this.state;
		const labelled = options.filter((o) => o.label === text);
		return options.find((o) => o.value === text) ?? (labelled.length === 1 ? labelled[0] : undefined);
	}

	/** Moves the focus to the input, as the reader pressing it does. */
	override focus(): void {
		this.shadowRoot?.querySelector<HTMLInputElement>(".combo-input")?.focus();
	}

	/** What the closed control shows: the text its holder states, else the chosen option's label, else the value itself. */
	get #held(): string {
		if (this.state.shown !== "") return this.state.shown;
		const chosen = this.state.options.find((o) => o.value === this.state.value) ?? (this.#picked?.value === this.state.value ? this.#picked : undefined);
		return chosen === undefined ? this.state.value : chosen.label;
	}

	/** The options the open list offers for its filter: the text itself first where the control accepts it and the text isn't
	 *  an option's value, then the options whose label holds the text, then those whose value or secondary text holds it. */
	get #offered(): TComboboxOption[] {
		const text = this.#list.filter.trim();
		const q = text.toLowerCase();
		if (q === "") return this.state.options;
		// Options the holder found for the text may hold it in a field they don't show, so each is offered.
		const found = text === this.state.found;
		const entered = this.state.accepts && !this.state.options.some((o) => o.value === text) ? [{ value: text, label: text, secondary: NEW_ENTRY }] : [];
		const labelled = this.state.options.filter((o) => o.label.toLowerCase().includes(q));
		const other = this.state.options.filter(
			(o) => !o.label.toLowerCase().includes(q) && (found || o.value.toLowerCase().includes(q) || o.secondary?.toLowerCase().includes(q) === true),
		);
		return [...entered, ...labelled, ...other];
	}

	#offer = (e: Event): void => {
		// A focus or a press within the delay after a blur keeps the list, so the close the blur held doesn't put it away under what
		// the reader types next.
		this.#clock.cancel(BLUR);
		if (this.#list.open) return;
		(e.target as HTMLInputElement).select();
		this.#list.offer();
		if (this.state.found !== "") this.#words("");
	};

	/** Filters the options by what the reader typed. The control holds its value until a pick, as its holder does. */
	#onInput(text: string): void {
		this.#list.filterBy(text, true);
		this.#words(text);
	}

	/** States what a reader typed, for a holder that searches for it. */
	#words(words: string): void {
		this.dispatchEvent(new CustomEvent("combo-words", { detail: { words } }));
	}

	/** Closes the list, whose options a reader no longer points at. */
	#close(): void {
		this.pointed = undefined;
		this.#list.close();
	}

	/** Closes the list without a pick. A control that accepts any text holds what the reader entered, and any other keeps its value. */
	#putAway(): void {
		const { entered } = this;
		if (this.#list.typed !== undefined) this.#left = this.#named(entered) === undefined ? entered : undefined;
		this.setState({ value: entered });
		this.#close();
	}

	#onKeydown = (e: KeyboardEvent): void => {
		if (e.key === "Tab") {
			this.#putAway();
			return;
		}
		const input = e.target as HTMLInputElement;
		// A driver that fills the input can press a key before the input event commits its text.
		if (!this.#list.open) this.#list.filterBy(input.value, input.value !== this.#held);
		else if (input.value !== this.#list.filter) this.#onInput(input.value);
		const offered = this.#offered;
		if (e.key === "ArrowDown" || e.key === "ArrowUp") {
			e.preventDefault();
			this.pointed = undefined;
			this.#list.move(e.key === "ArrowDown" ? 1 : -1, offered.length);
		} else if (isEntered(e)) {
			e.preventDefault();
			const picked = this.#entered(offered);
			if (picked !== undefined) this.#pick(picked);
		} else if (e.key === "Escape") {
			this.#putAway();
			input.blur();
		}
	};

	/** The option Enter picks: the focused one, the one offered alone, the option whose value or label the reader typed whole,
	 *  the first whose label begins with the words typed, so a word a reader types and enters picks the option it begins,
	 *  and else the text itself where the control accepts it. Words are whole: `individual` begins `individual … is a …`
	 *  and doesn't begin `individuals of …`. */
	#entered(offered: TComboboxOption[]): TComboboxOption | undefined {
		const focus = this.#list.focus;
		if (focus !== undefined) return offered[focus];
		if (offered.length === 1) return offered[0];
		const q = this.#list.filter.trim();
		const words = `${q.toLowerCase()} `;
		return this.#named(q) ?? this.state.options.find((o) => o.label.toLowerCase().startsWith(words)) ?? offered.find((o) => o.value === q || o.label === q);
	}

	#onBlur = (): void => {
		this.#clock.trailing(BLUR, BLUR_MS, () => this.#putAway());
	};

	/** A press on an option picks it: on mousedown, so the input's blur doesn't close the list first, and on click, which a
	 *  driver sends without a reliable mousedown. */
	#onPress = (e: Event): void => {
		e.preventDefault();
		const item = (e.target as HTMLElement).closest<HTMLLIElement>("li[data-value]");
		if (item === null) return;
		const option = this.#offered.find((o) => o.value === item.dataset.value);
		if (option === undefined) throw new Error(`the combobox lists the item ${item.dataset.value}, but none of its options has that value`);
		this.#pick(option);
	};

	#pick(option: TComboboxOption): void {
		this.#picked = option;
		this.#left = undefined;
		this.setState({ value: option.value });
		this.#close();
		this.dispatchEvent(new CustomEvent("combo-change", { detail: { value: option.value, label: option.label }, bubbles: true, composed: true }));
	}

	protected override onDisconnected(): void {
		this.#close();
	}

	/** Shows the open list as a popover, placed under the input, or over it where the viewport doesn't have room below, and
	 *  brings the focused option into view. */
	protected override updated(): void {
		const list = this.shadowRoot?.querySelector<HTMLElement>(".list");
		const input = this.shadowRoot?.querySelector<HTMLInputElement>(".combo-input");
		if (list === null || list === undefined || input === null || input === undefined) return;
		if (!list.matches(":popover-open")) list.showPopover();
		placeAt(list, input, LIST_MIN_WIDTH);
		const focused = list.querySelector("li.focused");
		if (focused !== null) revealInDocument(focused, { block: "nearest", inline: "nearest", behavior: "auto" });
	}

	private renderList(): TemplateResult {
		const offered = this.#offered;
		const focus = this.#list.focus;
		const detailed = offered.some((o) => o.details !== undefined);
		const shownDetails = (offered.find(({ value }) => value === this.pointed) ?? offered[focus ?? 0])?.details;
		let group: string | undefined;
		const items = offered.flatMap((o, i) => {
			const header = o.group !== undefined && o.group !== group ? html`<li class="group" ${roleOf("presentation")}>${o.group}</li>` : nothing;
			group = o.group;
			const chosen = o.value === this.state.value;
			const option = html`<li ${optionPart(chosen, optionId(i))} data-value=${o.value} class=${i === focus ? "focused" : ""}
				${pointedAt(o.value, (pointed) => pointed && (this.pointed = o.value))}><span class="mark" ${decorative()}>${chosen ? SYMBOLS.chosen.glyph : ""}</span><div class="option"><div class=${chosen ? "chosen" : ""}>${o.mark}${o.label}</div>${o.secondary === undefined ? nothing : html`<div class="secondary">${o.secondary}</div>`}</div></li>`;
			return [header, option];
		});
		const more = this.state.matched > this.state.options.length ? moreRecordsSaid(this.state.options.length, this.state.matched) : "";
		return html`<div class="list" popover="manual">
			<div class="choices"><ul id=${LIST_ID} ${roleOf("listbox")} tabindex="-1" @mousedown=${this.#onPress} @click=${this.#onPress}>${offered.length === 0 ? html`<li class="unmatched">The text doesn't match an option</li>` : items}</ul>
			<span class="more" ${roleOf("status")} data-concern=${SHU_CONCERNS["combobox-more"]}>${more}</span></div>
			${detailed ? html`<aside data-role="details-panel">${shownDetails}</aside>` : nothing}
		</div>`;
	}

	render(): TemplateResult {
		const open = this.#list.open;
		// The control states that it holds options to offer, as a marker a driver waits on before it picks, rather than on
		// the list, which shows only while open.
		const concern = this.getAttribute(COMBOBOX_ATTR.concern);
		const concernKey = this.getAttribute(COMBOBOX_ATTR.concernKey);
		const ready =
			concern !== null && this.state.options.length > 0
				? html`<span data-concern=${SHU_CONCERNS["combobox-ready"]} data-concern-key=${comboboxReadyKey(concern, concernKey ?? undefined)} hidden></span>`
				: nothing;
		const focus = open ? this.#list.focus : undefined;
		return html`<input type="text" class="combo-input" ${comboboxPart(LIST_ID, open, focus === undefined ? undefined : optionId(focus))} placeholder=${this.state.placeholder} ${labelledAs(this.state.label === "" ? undefined : this.state.label)} .value=${open ? this.#list.filter : this.#held} autocomplete="off" data-concern=${concern === null ? nothing : concern} data-concern-key=${concernKey === null ? nothing : concernKey}
				@focus=${this.#offer} @pointerdown=${this.#offer} @input=${(e: Event) => this.#onInput((e.target as HTMLInputElement).value)} @keydown=${this.#onKeydown} @blur=${this.#onBlur} />${ready}${open ? this.renderList() : nothing}`;
	}
}

defineElement(SHU_TAG.COMBOBOX, ShuCombobox);
