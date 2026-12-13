/**
 * The sub-search controls of a type: one `<select multiple>` for each field whose values the page holds, as the Index offers them and as the
 * graph filter offers them for the records each type's sample draws. The field's value is a `value` restriction in a class
 * expression (`subSearchesOf`, `searchExpression`), so both state the same query.
 */
import { html, nothing, type TemplateResult } from "lit";
import { live } from "lit/directives/live.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import type { TSelectOption } from "../derivations/catalog.js";
import { getSelectValues, hasSelectValues, subSearchRanges, subSearchFields } from "../controllers/catalog-controller.js";
import { searchExpression, subSearchesOf, type TSubSearches } from "../derivations/index-query.js";
import { fieldLabel } from "../../domains/aria.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import "./shu-field.js";

/** How a surface offers its sub-searches: the concern of each control and of its options, and the key and the label of a field's control. */
export type TSubSearchControls = { control: string; option: string; keyOf: (field: string) => string; nameOf: (field: string) => string };
const plainField = (field: string): string => field;
export const INDEX_SUB_SEARCH: TSubSearchControls = { control: SHU_CONCERNS["sub-search"], option: SHU_CONCERNS["sub-search-option"], keyOf: plainField, nameOf: plainField };

/** Returns the sub-searches the expression `x` holds for the fields of `label`, and the rest of it. */
export const subSearchesOfType = (label: string | undefined, x: string | null): TSubSearches => subSearchesOf(x, label === undefined ? [] : subSearchFields(label));

/** The fields of `label` whose sub-search restricts to a record rather than to text. */
const edgeFields = (label: string | undefined): string[] => (label === undefined ? [] : Object.keys(subSearchRanges(label)));

/** Returns the expression of `x` with the sub-search of `field` set to `values`, or cleared where there are none, keeping the
 *  rest. A field that reaches another type's records restricts to the record itself, as a filter link's expression does. */
export function withSubSearch(label: string | undefined, x: string | null, field: string, values: readonly string[]): string | null {
	const { selected, written } = subSearchesOfType(label, x);
	return searchExpression({ ...selected, [field]: values }, written, edgeFields(label));
}

/** Returns the expression of `x` with the part a reader wrote replaced by `written`, keeping each sub-search as the restriction
 *  its field takes: an edge stays a record, not a string. */
export function withWritten(label: string | undefined, x: string | null, written: string): string | null {
	return searchExpression(subSearchesOfType(label, x).selected, written, edgeFields(label));
}

/** The empty option of a field's sub-search: no restriction on the field, which the control's label names. */
export const ANY = "any";
/** The most rows a field's list shows before it scrolls. */
const LIST_ROWS = 4;

/** Returns the fields of `label` that hold options in the page's select values, each with its options, which its sub-searches offer. */
export const fieldsWithValues = (label: string | undefined): [string, TSelectOption[]][] =>
	label !== undefined && hasSelectValues(label) ? Object.entries(getSelectValues(label)).filter(([, values]) => values.length > 0) : [];

/** Renders the sub-search `<select>` of each field of `label` that holds a value, selecting those `x` states. `change` takes the field and the chosen values, none for any. */
export function subSearchSelects(label: string | undefined, x: string | null, controls: TSubSearchControls, change: (field: string, values: string[]) => void): TemplateResult[] {
	const { selected } = subSearchesOfType(label, x);
	const chosen = (e: Event): string[] => Array.from((e.target as HTMLSelectElement).selectedOptions, (option) => option.value).filter((value) => value !== "");
	return fieldsWithValues(label).map(([field, options]) => {
		const current = selected[field] ?? [];
		return html`<shu-field label=${controls.nameOf(field)}
			><select multiple size=${Math.min(options.length + 1, LIST_ROWS)} data-concern=${controls.control} data-concern-key=${controls.keyOf(field)} @change=${(e: Event) => change(field, chosen(e))}>
				<option value="" .selected=${live(current.length === 0)}>${ANY}</option>
				${options.map((option) => html`<option value=${option.value} .selected=${live(current.includes(option.value))} data-concern=${controls.option} data-concern-key=${`${controls.keyOf(field)}-option-${option.value}`}>${option.label}</option>`)}
			</select></shu-field
		>`;
	});
}

/** The label of the field a reader writes a class expression in. */
export const expressionLabel = (): string => fieldLabel(ViewQuerySchema.shape.x);

/** Renders the field of the class expression `x` holds beyond its sub-searches, which a reader reads and changes. The field is targeted by
 *  `concern`, keyed by `key` where a surface offers one for each of several types. `change` takes what the reader wrote. */
export function writtenExpressionField(label: string | undefined, x: string | null, concern: string, key: string | undefined, change: (written: string) => void): TemplateResult {
	const { written } = subSearchesOfType(label, x);
	return html`<shu-field label=${expressionLabel()}
		><input type="text" class="expression" data-concern=${concern} data-concern-key=${key ?? nothing} .value=${written === undefined ? "" : written} placeholder="such as folder value &quot;Drafts&quot;"
			@change=${(e: Event) => change((e.target as HTMLInputElement).value)}
	/></shu-field>`;
}
