/**
 * The accessible part an element's state field states in its schema, through Zod's `.meta(aria(part))`: the ARIA attribute the
 * element carries for the field, which the element's base class reflects from its state. A field's `.describe()` text labels the
 * control that sets it, so the schema is the one source of what an element exposes to a reader and to an agent.
 */
import * as z from "zod";

/** Each accessible part a field can state, by the ARIA attribute the element carries for it. */
export const ARIA_PART = {
	label: "aria-label",
	description: "aria-description",
	expanded: "aria-expanded",
	pressed: "aria-pressed",
	selected: "aria-selected",
	current: "aria-current",
	checked: "aria-checked",
	busy: "aria-busy",
	invalid: "aria-invalid",
	disabled: "aria-disabled",
} as const;
export type TAriaPart = keyof typeof ARIA_PART;
/** Each accessible part, by its name, as a control's binding names it. */
export const ARIA_PARTS = Object.fromEntries(Object.keys(ARIA_PART).map((part) => [part, part])) as { [P in TAriaPart]: P };
const AriaPartSchema = z.enum(Object.keys(ARIA_PART) as [TAriaPart, ...TAriaPart[]]);

/** The roles of ARIA's table pattern, which a grid states where a native table can't hold its rows, such as a virtualized list. */
export const TABLE_ROLE = { table: "table", rowgroup: "rowgroup", row: "row", columnheader: "columnheader", cell: "cell" } as const;
export type TTableRole = (typeof TABLE_ROLE)[keyof typeof TABLE_ROLE];
/** A part's place in ARIA's table pattern: the table's count of rows, a row's index from 1, a cell's span of columns, a column
 *  header's order of sort, and whether a row is selected. */
export type TTablePlace = { rowcount?: number; rowindex?: number; colspan?: number; sort?: "ascending" | "descending" | "none"; selected?: boolean };

/** Where a field's accessible part stands: on the element itself, or on the control inside it that sets the field. */
export const ARIA_TARGET = { host: "host", control: "control" } as const;
export type TAriaTarget = (typeof ARIA_TARGET)[keyof typeof ARIA_TARGET];

/** The metadata a field states its accessible part on the element itself with: `z.boolean().meta(aria("expanded"))`. */
export const aria = (part: TAriaPart): { aria: TAriaPart; target: TAriaTarget } => ({ aria: part, target: ARIA_TARGET.host });

/** The metadata a field states its accessible part on the control that sets it with: `z.boolean().meta(ariaOnControl("pressed"))`,
 *  which the element's `controlOf(field)` binds. */
export const ariaOnControl = (part: TAriaPart): { aria: TAriaPart; target: TAriaTarget } => ({ aria: part, target: ARIA_TARGET.control });

/** The accessible part `schema` states, and where it stands; undefined for a field that doesn't state one. */
function ariaOf(schema: z.ZodType): { part: TAriaPart; target: TAriaTarget } | undefined {
	const meta = schema.meta();
	if (meta?.aria === undefined) return undefined;
	return { part: AriaPartSchema.parse(meta.aria), target: meta.target === ARIA_TARGET.control ? ARIA_TARGET.control : ARIA_TARGET.host };
}

/** Returns the ARIA attribute each field of `shape` states on the element itself, by the attribute, as `[attribute, field]` pairs. */
export function ariaBindings(shape: Readonly<Record<string, z.ZodType>>): [string, string][] {
	return Object.entries(shape).flatMap(([field, schema]) => {
		const stated = ariaOf(schema);
		return stated === undefined || stated.target !== ARIA_TARGET.host ? [] : [[ARIA_PART[stated.part], field] as [string, string]];
	});
}

/** The part a field states on a control, which a control's binding requires. */
function controlPart(schema: z.ZodType): TAriaPart {
	const stated = ariaOf(schema);
	if (stated === undefined || stated.target !== ARIA_TARGET.control)
		throw new Error(`a control binds a field that states its part on a control, and ${schema.description} doesn't`);
	return stated.part;
}

/** The accessible attributes of the control that sets the field `schema` states, at `value`: its label, the field's description,
 *  and the field's part as `value` states it. */
export function controlAria(schema: z.ZodType, value: unknown): Readonly<Record<string, string>> {
	const part = controlPart(schema);
	return { [ARIA_PART.label]: fieldLabel(schema), ...(part === "label" ? {} : { [ARIA_PART[part]]: String(value) }) };
}

/** The accessible state of the control that sets the field `schema` states to `option`, one of several such controls: the field's
 *  part, which holds where `value` is `option`. The option's own text names its control. */
export function optionAria(schema: z.ZodType, value: unknown, option: unknown): Readonly<Record<string, string>> {
	return { [ARIA_PART[controlPart(schema)]]: String(value === option) };
}

/** The label of the control that sets the field `schema` states: the field's `.describe()` text. */
export function fieldLabel(schema: z.ZodType): string {
	return z.string().parse(schema.description);
}
