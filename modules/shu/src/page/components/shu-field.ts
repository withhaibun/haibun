/**
 * <shu-field>: one named control: a name and the control it names, on one line, centred against each other.
 *
 * Every settings row is a run of these, so a select, a checkbox and a text box share the same centre line whatever
 * their intrinsic heights are: the alignment is set once here rather than by each row's own markup. A field
 * reads as the declaration it is: its name is the relation and is in its colour, and its value follows, both on one tile.
 * The line under the value states that it can be changed. `trailing` puts the name after the control, which is
 * the place of a checkbox's name.
 *
 * A field that states its `term`, the IRI of the declaration its control reads, names the control by a link to it.
 *
 * A field that states its `phrase`, a phrase of the guide, is named by it, linked to the paragraph that explains it.
 *
 * It doesn't own the control: the control is the host's, slotted in, keeping its own id, value and events.
 */
import { termPage } from "@haibun/core/lib/domains/vocabularies.js";
import { ARIA_PART } from "../../domains/aria.js";
import { setAccessible } from "./accessible-attributes.js";
import { SHU_TAG } from "../../domains/elements.js";
import { PHRASE, type TPhraseKey } from "../../domains/guide.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData, EmptyStateSchema } from "./shu-element.js";
import { CHANGEABLE_LINE } from "./declaration-styles.js";
import { shuBaseStyles } from "./styles.js";
import { phraseTpl } from "./phrase.js";
import { externalLinkTpl } from "./ref-navigation.js";

export class ShuField extends ShuElement<z.ZodObject> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static properties = { label: { attribute: true }, phrase: { attribute: true }, term: { attribute: true }, trailing: { attribute: true, type: Boolean } };

	/** What the control is called. */
	declare label: string;
	/** The phrase of the guide that names the control and describes it. */
	declare phrase: TPhraseKey | undefined;
	/** The IRI of the term the control reads, which the name links to and which describes the control. */
	declare term: string | undefined;
	/** Put the name after the control: the reading a checkbox takes. */
	declare trailing: boolean;

	/** The slot doesn't carry a box of its own, so each slotted control is a flex item that takes the gap between them, and a
	 *  name, its box and its button read as three things. A control keeps its own look and only its alignment is set, so a row of
	 *  fields shares one centre line. */
	static styles = [
		shuBaseStyles,
		css`
			/* A field wider than what holds it states its name above its control, so neither leaves a narrow column. */
			:host { display: inline-flex; flex-wrap: wrap; max-width: 100%; align-items: stretch; overflow: hidden; min-height: var(--shu-control-target); font-size: var(--shu-font-sm); color: var(--shu-fg); background: var(--shu-control-fill, var(--shu-bg-input)); border-radius: var(--shu-radius); }
			/* The control itself is the target a reader presses, and where a row states one width for its controls, it takes that too. */
			::slotted(input), ::slotted(select), ::slotted(textarea) { min-height: var(--shu-control-target); min-width: var(--shu-field-control-width, 0); }
			.name { --shu-link: var(--shu-pred); display: inline-flex; align-items: center; min-height: var(--shu-control-target); padding: 0 var(--shu-space-3); color: var(--shu-pred); background: color-mix(in oklch, var(--shu-pred) 12%, var(--shu-bg)); white-space: nowrap; }
			slot { display: contents; }
			/* What can be changed is the value alone, which stands over the accent's line. */
			::slotted(*) { vertical-align: middle; margin: 0; max-width: 100%; --shu-control-edge: transparent; --shu-control-line: ${unsafeCSS(CHANGEABLE_LINE)}; }
			/* A value that is true or false is its box, whose name follows it. */
			:host([trailing]) { align-items: center; gap: var(--shu-space-2); padding-inline-start: var(--shu-space-3); box-shadow: ${unsafeCSS(CHANGEABLE_LINE)}; }
			:host([trailing]) .name { background: none; padding-inline-start: 0; }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
		this.label = "";
		this.trailing = false;
	}

	render(): TemplateResult {
		// The name is a real label for its control: pressing it acts on the control, and assistive tech announces the two
		// together. A <label for> cannot reach across the shadow boundary to a slotted control, so the association is made
		// the way that does work: the control carries the name as its accessible name, and the name forwards a press.
		// The name of a control that reads a declared term, or that a phrase of the guide explains, is a link to what states it, which its press opens.
		const name =
			this.phrase !== undefined
				? html`<span class="name">${phraseTpl(this.phrase)}</span>`
				: this.term === undefined
					? html`<span class="name" @click=${this.pressControl}>${this.label}</span>`
					: html`<span class="name">${externalLinkTpl(termPage(this.term), this.label, { title: this.term })}</span>`;
		return html`${this.trailing ? html`<slot @slotchange=${this.nameControl}></slot>${name}` : html`${name}<slot @slotchange=${this.nameControl}></slot>`}`;
	}

	/** The slotted control this field names: the first form control in the slot. */
	private control(): HTMLElement | undefined {
		const slot = this.shadowRoot?.querySelector("slot");
		return slot?.assignedElements({ flatten: true }).find((el) => el.matches("input, select, textarea, button")) as HTMLElement | undefined;
	}

	/** Give the control the field's name as its accessible name, unless it already carries one of its own. */
	private nameControl = (): void => {
		const control = this.control();
		if (control === undefined) return;
		const { said, means } = this.phrase === undefined ? { said: this.label, means: this.term } : PHRASE[this.phrase];
		if (said && !control.hasAttribute("aria-label") && !control.hasAttribute("aria-labelledby")) setAccessible(control, { [ARIA_PART.label]: said });
		if (means !== undefined) setAccessible(control, { [ARIA_PART.description]: means });
	};

	/** Pressing the name presses the control, as pressing a label does. */
	private pressControl = (): void => {
		const control = this.control();
		if (control instanceof HTMLInputElement && (control.type === "checkbox" || control.type === "radio")) control.click();
		else control?.focus();
	};

	protected updated(): void {
		this.nameControl(); // a label set after the first render still reaches its control
	}
}

defineElement(SHU_TAG.FIELD, ShuField);
