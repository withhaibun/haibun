/**
 * The sub-search controls of a type: one `<shu-choices>` for each field whose values the page holds, as the Index offers them and as the
 * graph filter offers them for the records each type's sample draws. The field's value is a `value` restriction in a class
 * expression (`subSearchesOf`, `searchExpression`), so both state the same query.
 */
import { graphMarkTpl, MARK_SHAPE } from "./graph-marks.js";
import { html, nothing, type TemplateResult } from "lit";
import { ifDefined } from "lit/directives/if-defined.js";
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../domains/concern-targets.js";
import type { TSelectOption } from "../derivations/catalog.js";
import { catalog, getSelectValues, hasSelectValues, subSearchFields } from "../controllers/catalog-controller.js";
import { searchExpression, subSearchesOf, type TSubSearches } from "../derivations/index-query.js";
import { fieldLabel } from "../../domains/aria.js";
import { ViewQuerySchema } from "../domains/view-query.js";
import { decorative, roleOf } from "./accessible-attributes.js";
import { settingsLinkTpl } from "./settings-area.js";
import { FIELD_ROW_CLASS } from "./styles.js";
import "./shu-field.js";
import "./shu-choices.js";

/** How a surface offers its sub-searches: the concern of each control and of its options, and the key and the label of a field's control. */
export type TSubSearchControls = { control: string; option: string; keyOf: (field: string) => string; nameOf: (field: string) => string };
const plainField = (field: string): string => field;
export const INDEX_SUB_SEARCH: TSubSearchControls = { control: SHU_CONCERNS["sub-search"], option: SHU_CONCERNS["sub-search-option"], keyOf: plainField, nameOf: plainField };

/** Returns the sub-searches the expression `x` holds for the fields of `label`, and the rest of it. */
export const subSearchesOfType = (label: string | undefined, x: string | null): TSubSearches => subSearchesOf(x, label === undefined ? [] : subSearchFields(label));

/** The fields of `label` whose sub-search restricts to a record rather than to text. */
const edgeFields = (label: string | undefined): string[] => (label === undefined ? [] : Object.keys(catalog().subSearchRanges(label)));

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

/** Returns the fields of `label` that hold options in the page's select values, each with its options, which its sub-searches offer. */
export const fieldsWithValues = (label: string | undefined): [string, TSelectOption[]][] =>
	label !== undefined && hasSelectValues(label) ? Object.entries(getSelectValues(label)).filter(([, values]) => values.length > 0) : [];

/** Renders the sub-search control of each field of `label` that holds a value, its values those `x` states. `change` takes the field and the chosen values, none for any. */
export function subSearchSelects(label: string | undefined, x: string | null, controls: TSubSearchControls, change: (field: string, values: string[]) => void): TemplateResult[] {
	const { selected } = subSearchesOfType(label, x);
	return fieldsWithValues(label).map(
		([field, options]) => html`<shu-field label=${controls.nameOf(field)} term=${ifDefined(label === undefined ? undefined : catalog().fieldIri(label, field))}
			><shu-choices
				data-concern=${controls.control}
				data-concern-key=${controls.keyOf(field)}
				.name=${controls.nameOf(field)}
				.options=${options}
				.chosen=${selected[field] ?? []}
				.optionConcern=${controls.option}
				.optionKey=${controls.keyOf(field)}
				.onChoose=${(values: string[]) => change(field, values)}
			></shu-choices></shu-field
		>`,
	);
}

/** The class expression each type's records are selected by, for the types that state one. */
export type TTypeQueries = Readonly<Record<string, string>>;
/** How a surface offers the queries of several types: the concerns of its sub-searches, of their options and of its written expressions, each keyed by its type. */
export type TTypeQueryConcerns = { readonly subSearch: string; readonly option: string; readonly expression: string };

/** Returns `queries` with that of `type` set to `x`, or without it where `x` is null. */
const withQueryOf = (queries: TTypeQueries, type: string, x: string | null): TTypeQueries => {
	const { [type]: _, ...others } = queries;
	return x === null ? others : { ...others, [type]: x };
};

/** What narrows the records of a type: a sub-search or the written expression, with its value, and the field it restricts, which the written expression doesn't have. */
type TNarrowing = { readonly type: string; readonly restricts?: string; readonly field: string; readonly value: string };

/** Returns what narrows the records of `types` by `queries`. Each field is named with its type where there are several. */
export const narrowedBy = (types: readonly string[], queries: TTypeQueries): TNarrowing[] =>
	types.flatMap((type) => {
		const { selected, written } = subSearchesOfType(type, queries[type] ?? null);
		const named = (field: string): string => (types.length > 1 ? `${type} ${field}` : field);
		return [
			...Object.entries(selected).map(([restricts, values]) => ({ type, restricts, field: named(restricts), value: values.join(" or ") })),
			...(written === undefined ? [] : [{ type, field: named(expressionLabel()), value: written }]),
		];
	});

/** Returns the parts of a view's summary that state what narrows the records of `types`, each of which opens the control of it, among those `concerns` names, through `open`. */
export const narrowedParts = (
	types: readonly string[],
	queries: TTypeQueries,
	{ subSearch, expression }: TTypeQueryConcerns,
	open: (setting: TPageConcern) => void,
): TemplateResult[] =>
	narrowedBy(types, queries).map(({ type, restricts, field, value }) => {
		const setting = restricts === undefined ? { concern: expression, key: type } : { concern: subSearch, key: subSearchKey(type, restricts) };
		return settingsLinkTpl(`${field}: ${value}`, pageConcern("settings-summary-part", setting.key), () => open(setting));
	});

/** The key of the sub-search of `field` among those of several types. */
const subSearchKey = (type: string, field: string): string => `${type}-${field}`;

/** The controls of the query of each of `types`: the sub-searches of the fields that offer values and the expression that states the query, which a reader reads and changes. Each type's
 *  controls stand in a group named by its type, which is shown beside them where there are several. Each sub-search is keyed by the type, a hyphen and the field. `change` takes every query as the reader changed it. */
export function typeQueriesTpl(
	types: readonly string[],
	queries: TTypeQueries,
	{ subSearch, option, expression }: TTypeQueryConcerns,
	change: (queries: TTypeQueries) => void,
): TemplateResult[] {
	return types.map((type) => {
		const x = queries[type] ?? null;
		const states = (next: string | null): void => change(withQueryOf(queries, type, next));
		const controls: TSubSearchControls = { control: subSearch, option, keyOf: (field) => subSearchKey(type, field), nameOf: plainField };
		return html`<span class=${types.length > 1 ? `types ${FIELD_ROW_CLASS}` : "one-type"} ${roleOf("group", type)}>
			${types.length > 1 ? html`<span class="type" ${decorative()}>${graphMarkTpl(MARK_SHAPE.type, type)}${type}</span>` : nothing}
			${subSearchSelects(type, x, controls, (field, values) => states(withSubSearch(type, x, field, values)))}
			${writtenExpressionField(type, x, expression, type, (written) => states(withWritten(type, x, written)))}
		</span>`;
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
