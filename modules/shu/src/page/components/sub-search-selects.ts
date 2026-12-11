/**
 * The sub-search controls of a type: one `<select>` for each field whose values the page holds, as the Index offers them and as the
 * graph filter offers them for the records each type's sample draws. The field's value is a `value` restriction in a class
 * expression (`subSearchesOf`, `searchExpression`), so both state the same query.
 */
import { html, type TemplateResult } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { getSelectValues, hasSelectValues, subSearchFields } from "../controllers/catalog-controller.js";
import { searchExpression, subSearchesOf, type TSubSearches } from "../derivations/index-query.js";
import "./shu-field.js";

/** How a surface offers its sub-searches: the concern of each control and of its options, and the key and the label of a field's control. */
export type TSubSearchControls = { control: string; option: string; keyOf: (field: string) => string; nameOf: (field: string) => string };
const plainField = (field: string): string => field;
export const INDEX_SUB_SEARCH: TSubSearchControls = { control: SHU_CONCERNS["sub-search"], option: SHU_CONCERNS["sub-search-option"], keyOf: plainField, nameOf: plainField };

/** Returns the sub-searches the expression `x` holds for the fields of `label`, and the rest of it. */
export const subSearchesOfType = (label: string | undefined, x: string | null): TSubSearches => subSearchesOf(x, label === undefined ? [] : subSearchFields(label));

/** Returns the expression of `x` with the sub-search of `field` set to `value`, or cleared where `value` is empty, keeping the rest. */
export function withSubSearch(label: string | undefined, x: string | null, field: string, value: string): string | null {
	const { selected, written } = subSearchesOfType(label, x);
	return searchExpression({ ...selected, [field]: value }, written);
}

/** Renders the sub-search `<select>` of each field of `label` that holds a value, selecting those `x` states. `change` takes the field and the chosen value, empty for "all". */
export function subSearchSelects(label: string | undefined, x: string | null, controls: TSubSearchControls, change: (field: string, value: string) => void): TemplateResult[] {
	const { selected } = subSearchesOfType(label, x);
	const fields = label !== undefined && hasSelectValues(label) ? Object.entries(getSelectValues(label)).filter(([, values]) => values.length > 0) : [];
	return fields.map(([field, values]) => {
		const current = selected[field];
		return html`<shu-field label=${controls.nameOf(field)}
			><select data-concern=${controls.control} data-concern-key=${controls.keyOf(field)} @change=${(e: Event) => change(field, (e.target as HTMLSelectElement).value)}>
				<option value="" ?selected=${current === undefined}>all ${field}s</option>
				${values.map((v) => html`<option value=${v} ?selected=${v === current} data-concern=${controls.option} data-concern-key=${`${controls.keyOf(field)}-option-${v}`}>${v}</option>`)}
			</select></shu-field
		>`;
	});
}
