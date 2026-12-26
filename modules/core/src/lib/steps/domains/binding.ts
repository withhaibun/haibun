/**
 * A binding: `given <name> as <value>` names a value for the lines after it, and `given <name> as <statement>` names what the statement returns. A line writes text in
 * quotes, so a value without quotes is one of the forms below, and a text whose quotes are left out is refused where the line loads. A list's items are texts and numbers,
 * which aren't statements, so `given note as "ready" and passes` binds the note and then proves the statement.
 */
import * as z from "zod";
import { DOMAIN_BINDING_NAME, DOMAIN_BINDING_VALUE, DOMAIN_CLAUSE } from "../../domains/domains.js";
import { jsonCarried } from "../../domains/json-text.js";
import { isName, namesValue, templateParts, VERIFICATION_TIME, VERIFICATION_TIME_TERM } from "./names.js";
import { isQuotedTerm, isWithinQuotes, partsBetween, QUOTED_SPAN, quotedTerm, quotedText } from "./quoted-term.js";
import { textsOfSecretFields } from "./secrets.js";
import { isNumberText, valueTerm, type TValueTermExpr } from "./statement-ast.js";

/** The pattern of the step that names a value. */
export const VALUE_BINDING_PATTERN = `given {what: ${DOMAIN_BINDING_NAME}} as {value: ${DOMAIN_BINDING_VALUE}}`;
/** The pattern of the step that names what a statement returns. */
export const STATEMENT_BINDING_PATTERN = `given {what: ${DOMAIN_BINDING_NAME}} as {statement: ${DOMAIN_CLAUSE}}`;

/** The words between two items of a list. */
export const ITEM_WORDS = " and ";
/** A count of random characters, as a line states it. */
const RANDOM_TERM = /^(\d+) random characters$/;
/** The most random characters a line states. */
export const MOST_RANDOM_CHARACTERS = 100;

/** A text as a value of a domain, as `Levels:"info"` states it: the domain's label, then the quoted text. */
const TYPED_TERM = new RegExp(`^([A-Za-z][\\w-]*):(${QUOTED_SPAN})$`);

/** Returns the term that states `text` as a value of `domain`. The text is a template, so a name in braces is filled. */
export const typedTerm = (domain: string, text: string): string => `${domain}:${quotedTerm(text)}`;

/** The forms of a value. */
export const VALUE_FORM = { text: "text", number: "number", list: "list", typed: "typed", random: "random", json: "json", computed: "computed", named: "named" } as const;
/** A text, whose names in braces a run fills, or a number. */
type TLiteralForm = { readonly form: typeof VALUE_FORM.text; readonly template: string } | { readonly form: typeof VALUE_FORM.number; readonly number: number };
/** A value as a line states it: a text, a number, a list of them, a text as a value of a domain, a count of random characters, a JSON object or list, a value computed from others,
 *  or the value a name names. */
export type TValueForm =
	| TLiteralForm
	| { readonly form: typeof VALUE_FORM.list; readonly items: readonly TLiteralForm[] }
	| { readonly form: typeof VALUE_FORM.typed; readonly label: string; readonly template: string }
	| { readonly form: typeof VALUE_FORM.random; readonly length: number }
	| { readonly form: typeof VALUE_FORM.json; readonly template: string }
	| { readonly form: typeof VALUE_FORM.computed; readonly computes: TValueTermExpr }
	| { readonly form: typeof VALUE_FORM.named; readonly name: string };

// C-DECISION: a number is one that reads back as the line writes it, so 007, 1.10 and a number of more digits than a number holds are texts, which a line quotes.
/** The text or the number `written` states, or undefined where it states neither. */
function literalForm(written: string): TLiteralForm | undefined {
	if (isNumberText(written)) return String(Number(written)) === written ? { form: VALUE_FORM.number, number: Number(written) } : undefined;
	return isQuotedTerm(written) ? { form: VALUE_FORM.text, template: quotedText(written.slice(1, -1)) } : undefined;
}

/** The JSON object or list `written` states, or undefined where it states neither. A name in braces stays within a string, and is null elsewhere, where a run fills it with a value. */
function jsonOfTemplate(written: string): unknown {
	if (!/^[{[]/.test(written)) return undefined;
	const parts = templateParts(written).map((part) => ("text" in part ? part.text : isWithinQuotes(written, part.at) ? `{${part.name}}` : "null"));
	return jsonCarried(parts.join(""));
}

/** Whether `written` is a JSON object or list once a run fills each name in braces it holds. */
export const isJsonTemplate = (written: string): boolean => jsonOfTemplate(written) !== undefined;

/** The form of a value a line writes, or undefined where it isn't one. */
export function valueForm(written: string): TValueForm | undefined {
	const parts = partsBetween(written, ITEM_WORDS);
	const literals = parts.flatMap((part) => literalForm(part) ?? []);
	if (parts.length > 1) return literals.length === parts.length ? { form: VALUE_FORM.list, items: literals } : undefined;
	const [literal] = literals;
	if (literal !== undefined) return literal;
	const [, label, typed] = TYPED_TERM.exec(written) ?? [];
	if (label !== undefined && typed !== undefined) return { form: VALUE_FORM.typed, label, template: quotedText(typed.slice(1, -1)) };
	const random = RANDOM_TERM.exec(written)?.[1];
	if (random !== undefined) return { form: VALUE_FORM.random, length: Number(random) };
	const computes = valueTerm(written);
	if (computes !== undefined) return { form: VALUE_FORM.computed, computes };
	if (namesValue(written) && !isNumberText(written)) return { form: VALUE_FORM.named, name: written };
	return isJsonTemplate(written) ? { form: VALUE_FORM.json, template: written } : undefined;
}

/** The texts a value without quotes states literally, by which a secret is found: a number, a list's items, JSON and its fields, or the text of a domain's value. */
export function literalTexts(written: string): string[] {
	const stated = valueForm(written);
	if (stated?.form === VALUE_FORM.typed) return [stated.template];
	if (stated?.form === VALUE_FORM.json) return [stated.template, ...textsOfSecretFields(jsonOfTemplate(stated.template))];
	return stated?.form === VALUE_FORM.list ? stated.items.flatMap(memberText) : stated?.form === VALUE_FORM.number ? memberText(stated) : [];
}

/** The refusal of a value without quotes that is none of the forms a line writes one in. */
export const unquotedTextRefusal = (written: string): string =>
	`isn't a value: ${written} is neither a statement, a name, a number written as it reads nor JSON. State a text in quotes, as "text", and a list of texts or numbers with ${ITEM_WORDS.trim()} between them`;
/** The refusal of a count of random characters out of range. */
export const RANDOM_CHARACTERS_REFUSED = `takes 1 to ${MOST_RANDOM_CHARACTERS} random characters`;
/** The refusal of a term that isn't a variable's name. */
export const notNameRefusal = (written: string): string =>
	`isn't a name: ${written}. A name is one word or several, of letters, digits, hyphens and apostrophes, without quotes, doesn't hold as, is, and, or, or then, and isn't a number or ${VERIFICATION_TIME_TERM}`;

/** Whether a line binds `written` as a name. A number, the words of another form of a value and those of the time of verification, which every reader reads first, aren't a name. */
const isBindingName = (written: string): boolean => isName(written) && valueForm(written)?.form === VALUE_FORM.named && !VERIFICATION_TIME.test(written);
/** Why a line doesn't bind `written` as a name, or undefined where it does. */
export const nameRefusal = (written: string): string | undefined => (isBindingName(written) ? undefined : notNameRefusal(written));

/** Why `written`, a value without quotes, isn't one, or undefined where it is. `names` returns whether a domain names the term as its own, as a page's target is. */
export function valueRefusal(written: string, names: (term: string) => boolean): string | undefined {
	const value = valueForm(written);
	if (value === undefined) return names(written) ? undefined : unquotedTextRefusal(written);
	return value.form === VALUE_FORM.random && (value.length < 1 || value.length > MOST_RANDOM_CHARACTERS) ? RANDOM_CHARACTERS_REFUSED : undefined;
}

/** The text a set holds of a member stated as a text or as a number, or none where the member is neither. */
const memberText = (stated: TLiteralForm | undefined): string[] => (stated === undefined ? [] : [stated.form === VALUE_FORM.number ? String(stated.number) : stated.template]);
/** The members a declaration gives a set: its own, or those of each declared set it names. */
export type TSetMembers = { readonly values: readonly string[] } | { readonly sets: readonly string[] };
/** The refusal of a set's members that are neither texts and numbers nor the names of sets. */
export const notMembersRefusal = (written: string): string =>
	`isn't a set's members: ${written}. State texts in quotes, or numbers, or the names of declared sets, with ${ITEM_WORDS.trim()} between them`;
/** A set's members, as a line writes them. */
export const SetMembersSchema = z.string().transform((written, ctx): TSetMembers => {
	const parts = partsBetween(written, ITEM_WORDS);
	const values = parts.flatMap((part) => memberText(literalForm(part)));
	if (values.length === parts.length) return { values };
	if (parts.every(isBindingName)) return { sets: parts };
	ctx.addIssue(notMembersRefusal(written));
	return z.NEVER;
});
