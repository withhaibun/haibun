/** A record's field value as a line of a view shows it: the one rendering a table's cell and a thread's card share. */
import type { TemplateResult } from "lit";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { TASK_UNRESOLVED_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { UnheldCauseSchema } from "@haibun/core/lib/domains/refusal.js";
import { ellipsize } from "@haibun/core/lib/domains/util.js";
import { referenceOf } from "../derivations/record-fields.js";
import { formatInstant, isDateValue, readerZone } from "../derivations/time-format.js";
import { joined } from "./joined.js";
import { jsonTpl } from "./json-disclosure.js";
import { referenceTpl } from "./reference-statement.js";
import { fieldRef, recordRef, statementRef } from "./shu-ref.js";

/** The text cap of a value: past it the value is ellipsized, and its line stays one line. The full value is in the record the line opens. */
const VALUE_MAX = 50;
const VALUE_SEPARATOR = ", ";

/** What a field holds: its text, which a copy or a sort reads, and its content, which links each record the value names. */
export type TFieldValue = { readonly text: string; readonly content: TemplateResult | string };

/** What the field `field` of a record of the type `label`, undefined where the record states none, holds in `value`. */
export function fieldValue(value: unknown, label: string | undefined, field: string): TFieldValue {
	if (Array.isArray(value)) {
		const items = value.map((item) => fieldValue(item, label, field));
		return {
			text: items.map(({ text }) => text).join(VALUE_SEPARATOR),
			content: joined(
				items.map(({ content }) => content),
				VALUE_SEPARATOR,
			),
		};
	}
	// A prerequisite the store doesn't hold as a record is stated as a reference.
	if (field === TASK_UNRESOLVED_FIELD && value !== undefined) {
		const cause = UnheldCauseSchema.parse(value);
		return { text: curieOf({ label: cause.ref.persistedAs, id: cause.ref.id }), content: referenceTpl(cause) };
	}
	const reference = referenceOf(value);
	if (reference) return { text: reference.text, content: recordRef({ persistedAs: reference.name.label, id: reference.name.id }) };
	const statement = statementRef(value);
	if (statement !== undefined) return { text: JSON.stringify(value), content: statement };
	// A literal object is data, shown as the structure it has, closed so the line stays one line; its text is its JSON.
	if (value !== null && typeof value === "object") return { text: JSON.stringify(value), content: jsonTpl(value, "", false) };
	const text = String(value ?? "");
	if (typeof value === "string") {
		const content = fieldRef(label, field, value);
		if (typeof content !== "string") return { text, content };
	}
	return { text, content: isDateValue(text) ? formatInstant(text, new Date(), readerZone()) : ellipsize(text, VALUE_MAX) };
}
