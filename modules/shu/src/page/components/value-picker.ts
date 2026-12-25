/**
 * The pickers of a value a schema constrains, for any form that names its inputs: a choice among the values a schema lists, and a record a person picks by
 * its title, or states by its id where the store doesn't hold it yet. A record of several types is picked by its type first. Each control states
 * its name, by which the form reads its value, and its page target.
 */
import { html, nothing, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import type { TRecordOptions } from "../controllers/record-options-controller.js";
import { controlState, labelledAs } from "./accessible-attributes.js";
import { loadRefusalTpl } from "./load-renders.js";
import { optionTpl } from "./option.js";
import "./shu-combobox.js";

/** A picker's control: the name the form reads it by, what it is called, the key of its page target, and whether a refusal names it as the input to correct. */
export type TPickerControl = { readonly name: string; readonly label: string; readonly key: string; readonly invalid: boolean };

/** A choice among `choices`, `chosen` chosen, whose empty option shows what the control is called. `title` describes what the choice states. */
export const choiceTpl = (
	{ name, label, key, invalid }: TPickerControl,
	choices: readonly string[],
	chosen: string,
	onChoose: (e: Event) => void,
	title: string = label,
): TemplateResult =>
	html`<select name=${name} class="inline-select" title=${title} ${labelledAs(label)} ${controlState("invalid", invalid)} data-concern=${SHU_CONCERNS["step-input"]} data-concern-key=${key} @change=${onChoose}>
		${optionTpl("", chosen, label)}${choices.map((choice) => optionTpl(choice, chosen))}</select>`;

/** What a record's id is entered into: a text a reader types, or a pick from the records offered. */
export const RECORD_ID_PLACEHOLDER = "(pick or type id)";

/** A record of `type`, whose id is `id`: the records of the type by their titles, and the id a reader types, with the refusal of their read. Another
 *  type draws another control, so it doesn't offer the records of the type before it. */
export const recordTpl = ({ name, label, key, invalid }: TPickerControl, type: string | undefined, id: string, offered: TRecordOptions | undefined): TemplateResult =>
	html`${keyed(
		type,
		html`<shu-combobox name=${name} label=${label} concern=${SHU_CONCERNS["step-input"]} concern-key=${key} placeholder=${`${label} ${RECORD_ID_PLACEHOLDER}`} .accepts=${true} .value=${id} .options=${offered?.options ?? []} .found=${offered?.found ?? ""} .matched=${offered?.matched ?? 0} @combo-words=${(e: CustomEvent<{ words: string }>) => offered?.search(e.detail.words)} ${controlState("invalid", invalid)}></shu-combobox>`,
	)}${offered === undefined ? nothing : loadRefusalTpl(offered.read)}`;
