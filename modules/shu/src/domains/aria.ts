/**
 * The accessible part an element's state field states in its schema, through Zod's `.meta(aria(part))`: the ARIA attribute the
 * element carries for the field, which the element's base class reflects from its state. A field's `.describe()` text labels the
 * control that sets it, so the schema is the one source of what an element exposes to a reader and to an agent.
 */
import * as z from "zod";

/** Each accessible part a field can state, by the ARIA attribute the element carries for it. */
export const ARIA_PART = {
	label: "aria-label",
	expanded: "aria-expanded",
	pressed: "aria-pressed",
	selected: "aria-selected",
	current: "aria-current",
	checked: "aria-checked",
} as const;
export type TAriaPart = keyof typeof ARIA_PART;
const AriaPartSchema = z.enum(Object.keys(ARIA_PART) as [TAriaPart, ...TAriaPart[]]);

/** The metadata a field states its accessible part with: `z.boolean().meta(aria("expanded"))`. */
export const aria = (part: TAriaPart): { aria: TAriaPart } => ({ aria: part });

/** Returns the ARIA attribute each field of `shape` states, by the attribute, as `[attribute, field]` pairs. */
export function ariaBindings(shape: Readonly<Record<string, z.ZodType>>): [string, string][] {
	return Object.entries(shape).flatMap(([field, schema]) => {
		const part = schema.meta()?.aria;
		return part === undefined ? [] : [[ARIA_PART[AriaPartSchema.parse(part)], field] as [string, string]];
	});
}

/** The label of the control that sets the field `schema` states: the field's `.describe()` text. */
export function fieldLabel(schema: z.ZodType): string {
	return z.string().parse(schema.description);
}
