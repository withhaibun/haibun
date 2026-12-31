/**
 * The record a row of a text declares: a list item or a heading whose first line holds the anchor `<a id="Type:id"></a>`. The row's
 * bold text is the record's name, its checkbox its status (`[ ]` potential, `[x]` completed), and the rest of the line its description.
 * A label the document declares (`RowLabelSchema`) at the start of a sentence states the field of its rel: the text up to the next label
 * is that field's value, without the period that closes its sentence, and leaves the description. A typed link of a resource-ranged rel followed by a colon is a label as well: it
 * states its edge, and its sentence stays in the description, since that sentence states more than the name of the record it links. In a
 * document read in place, each link of the description and of a field's value is stored as the href that opens what it denotes (`storedHref`), so a reader of
 * the record follows it without the document.
 */
import { LinkRelations } from "../../domains/link-relations.js";
import { isTextRange, REL_RANGE } from "../../domains/resources.js";
import { iriIn, namespacesOfType } from "../../domains/context-terms.js";
import type { TIndividualAddress } from "../../domains/references.js";
import {
	CHECKBOX_STATUS,
	DECLARATION_ANCHOR,
	DECLARED_ROW_TERMS,
	LINK_TARGET,
	classifyLinkText,
	type TDeclaredRecord,
	type TLinkedType,
	type TLinkVocabulary,
	type TRowLabel,
} from "../domains/typed-links.js";
import { blockLinks, type TBlockLink } from "./markdown.js";
import { markdownOf } from "../../domains/markdown-parser.js";
import { resolvedLink, storedHref, type TDocumentLocation } from "./link-resolution.js";

const ROW_CHECKBOX = /^\[(?<box>[ xX])\]\s+/;
/** A row's checkbox, with the space before it, up to its closing bracket. */
const ROW_BOX = /^\s*\[[ xX]\]/;
const ROW_NAME = /\*\*(?<name>[^*]+)\*\*/;
/** The punctuation and space between a row's name and its description. */
const LEADING_SEPARATOR = /^[\s.,;:—–-]+/;
/** The text that ends a sentence before the start of another. */
const SENTENCE_END = /[.!?]["')\]]?\s+$/;
/** The prefixes a compact IRI is written with: the standards the served context binds, and haibun's. */
const TERM_NAMESPACES = namespacesOfType({});
/** The compact IRI of each rel the vocabulary declares, by the rel. */
const REL_TERMS: ReadonlyMap<string, string> = new Map(Object.values(LinkRelations).map((entry) => [entry.rel, entry.uri]));

/** What a row is read with: the value each typed link of a literal-ranged rel in it states, by its rel, the record the enclosing row
 *  declares, the labels its document declares, and the document it was read from, where it was read in place. */
/** The refusal for a row's value of an address-ranged rel that isn't the address of a record of any persisted type. */
export const rowValueUnlocatedRefusal = (key: string, value: string, rel: string): string =>
	`the row that declares ${key} gives "${value}" for ${rel}, and that isn't the address of a record of any persisted type. Write the address of a record`;
/** The refusal for a row's value of an address-ranged rel whose located type is not the rel's range. */
export const rowValueTypeRefusal = (key: string, value: string, rel: string, persistedAs: string, range: string | undefined): string =>
	`the row that declares ${key} gives "${value}" for ${rel}, which is a ${persistedAs}, and ${rel} takes a ${range}`;

export type TRowContext = {
	readonly values: Readonly<Record<string, string>>;
	readonly partOf: TIndividualAddress | undefined;
	readonly labels: readonly TRowLabel[];
	readonly vocab: TLinkVocabulary;
	readonly document?: TDocumentLocation;
};

/** Returns the label a typed link declares, where its href is the IRI of its rel's term and the rel's range is a value or a resource:
 *  `[State:schemaResult](https://schema.org/result)` states a value's label, `[Agent:agent](https://schema.org/agent)` a resource's, whose
 *  value the row writes as the address of the record it names. */
export function rowLabelOf(link: { text: string; href: string }, vocab: TLinkVocabulary): TRowLabel | undefined {
	const typed = classifyLinkText(link.text, vocab);
	const term = typed === null ? undefined : REL_TERMS.get(typed.rel);
	const range = typed === null ? undefined : vocab.relRange(typed.rel);
	if (typed === null || typed.linkText === undefined || (!isTextRange(range) && range !== REL_RANGE.iri) || term === undefined) return undefined;
	const iri = iriIn(TERM_NAMESPACES, term);
	return link.href === iri ? { label: typed.linkText, rel: typed.rel, iri } : undefined;
}

/** Returns the field of `type` that the term `term` maps to. Throws where the type doesn't map the term, since the row states it. */
function fieldStated(type: TLinkedType, persistedAs: string, term: string, stated: string): string {
	const field = type.fieldOf(term);
	if (field === undefined) throw new Error(`the row that declares a ${persistedAs} gives its ${stated}, but the type ${persistedAs} has no field for ${term}`);
	return field;
}

/** Returns the links of a line of inline markdown, each with its span in the line. */
const lineLinks = (line: string): TBlockLink[] =>
	markdownOf("statements")
		.parseInline(line, {})
		.flatMap((inline) => blockLinks(inline, "statements"));

/** Whether `at` starts a sentence of `text`. */
const startsSentence = (text: string, at: number): boolean => at === 0 || SENTENCE_END.test(text.slice(0, at));

/** A label's place in a description: where its label starts, where its value starts, and the rel of a literal-ranged label. */
type TPlacedLabel = { readonly start: number; readonly from: number; readonly rel?: string; readonly label: string };

/** Returns each label of `description` in order: each declared label at a sentence's start, and each typed link of a resource-ranged rel
 *  followed by a colon. */
function placedLabels(description: string, labels: readonly TRowLabel[], vocab: TLinkVocabulary): TPlacedLabel[] {
	const declared = labels.flatMap(({ label, rel }) =>
		[...description.matchAll(new RegExp(`${RegExp.escape(label)}:`, "g"))]
			.filter((match) => startsSentence(description, match.index))
			.map((match) => ({ start: match.index, from: match.index + match[0].length, rel, label })),
	);
	const linked = lineLinks(description).flatMap(({ text, span }) => {
		const typed = classifyLinkText(text, vocab);
		return typed !== null && vocab.relRange(typed.rel) === REL_RANGE.iri && description[span.end] === ":" ? [{ start: span.start, from: span.end + 1, label: text }] : [];
	});
	return [...declared, ...linked].sort((a, b) => a.start - b.start);
}

/** The period that closes a label's sentence, which ends the sentence rather than the value. */
const CLOSING_PERIOD = /\.$/;
/** The backticks that wrap a code span: a row writes a literal value, such as a record's address, in backticks, and the reader reads the value between them. */
const CODE_SPAN = /^`+|(?<!`)`+$/g;

/** A label of a row that states a field: its rel and its words, the characters of the description that state it, up to the next label, and
 *  those of its value. */
export type TLabelledSpan = { readonly rel: string; readonly label: string; readonly start: number; readonly end: number; readonly valueStart: number; readonly valueEnd: number };

/** Returns each declared label that `description` holds, in order, with the place of its value. */
export function labelledSpans(description: string, labels: readonly TRowLabel[], vocab: TLinkVocabulary): TLabelledSpan[] {
	const placed = placedLabels(description, labels, vocab);
	return placed.flatMap(({ rel, label, start, from }, at) => {
		if (rel === undefined) return [];
		const end = placed[at + 1]?.start ?? description.length;
		const stated = description.slice(from, end);
		const valueStart = from + stated.length - stated.trimStart().length;
		const value = stated.trim().replace(CLOSING_PERIOD, "");
		return [{ rel, label, start, end, valueStart: Math.min(valueStart, end), valueEnd: Math.min(valueStart, end) + value.length }];
	});
}

/** Returns the description of a row without the part of each literal-ranged label, and the value each such label states, by its rel. */
function labelledParts(description: string, labels: readonly TRowLabel[], vocab: TLinkVocabulary): { description: string; values: Record<string, string> } {
	const values: Record<string, string> = {};
	let kept = "";
	let from = 0;
	for (const { rel, label, start, end, valueStart, valueEnd } of labelledSpans(description, labels, vocab)) {
		const value = description.slice(valueStart, valueEnd);
		if (value === "") throw new Error(`the row's label "${label}:" has no value. Write the value after the colon`);
		values[rel] = value;
		kept += description.slice(from, start);
		from = end;
	}
	return { description: `${kept}${description.slice(from)}`.replace(/\s{2,}/g, " ").trim(), values };
}

/** Where a row that declares a record states its parts: the character in its checkbox, where it has one, the end of its name, and the start of
 *  its description. */
export type TRowPlaces = { readonly box?: number; readonly nameEnd: number; readonly descriptionAt: number };

/** Returns where the row `row`, one that `declaredRow` reads, states its parts. */
export function rowPlaces(row: string): TRowPlaces {
	const anchor = DECLARATION_ANCHOR.exec(row);
	const name = ROW_NAME.exec(row);
	if (anchor === null || name === null) throw new Error("the row doesn't declare a record by its anchor and its name");
	const nameEnd = name.index + name[0].length;
	const checked = ROW_BOX.exec(row.slice(0, name.index).replace(anchor[0], " ".repeat(anchor[0].length)));
	const separator = LEADING_SEPARATOR.exec(row.slice(nameEnd))?.[0].length ?? 0;
	return { ...(checked === null ? {} : { box: checked[0].length - 2 }), nameEnd, descriptionAt: nameEnd + separator };
}

/** Returns `text` with the destination of each link that resolves to a record or a type of the store written as the href that opens it. */
function storedLinks(text: string, vocab: TLinkVocabulary, document: TDocumentLocation): string {
	let written = "";
	let from = 0;
	for (const { href, span } of lineLinks(text)) {
		const resolved = resolvedLink(href, vocab, document);
		if (resolved.kind !== LINK_TARGET.record && resolved.kind !== LINK_TARGET.type) continue;
		written += `${text.slice(from, span.destination.start)}${storedHref(resolved)}`;
		from = span.destination.end;
	}
	return `${written}${text.slice(from)}`;
}

/**
 * Returns the record a row declares, or undefined where the row's text, the source of a list item's or a heading's first line,
 * doesn't hold a declaration anchor of a persisted type. Throws for an anchor of a type the vocabulary doesn't declare, a row without
 * a name, a label without a value, and a field the row states that its type doesn't map.
 */
export function declaredRow(row: string, context: TRowContext): TDeclaredRecord | undefined {
	const { vocab, partOf, document } = context;
	const anchored = DECLARATION_ANCHOR.exec(row);
	const key = anchored?.groups?.key;
	if (anchored === null || key === undefined) return undefined;
	const colon = key.indexOf(":");
	const persistedAs = key.slice(0, colon);
	const id = key.slice(colon + 1);
	const type = colon < 1 || id === "" ? undefined : vocab.typeOf(persistedAs);
	if (type === undefined) throw new Error(`"${anchored[0]}" doesn't declare a record. Write its id as Type:id, where Type is a persisted type`);
	const unanchored = row.replace(anchored[0], "").trim();
	const box = ROW_CHECKBOX.exec(unanchored)?.groups?.box;
	const unboxed = unanchored.replace(ROW_CHECKBOX, "");
	const name = ROW_NAME.exec(unboxed)?.groups?.name?.trim();
	if (name === undefined || name === "") throw new Error(`the row that declares ${key} has no name. Write the record's name in bold`);
	const labelled = labelledParts(unboxed.replace(ROW_NAME, "").replace(LEADING_SEPARATOR, "").trim(), context.labels, vocab);
	const followed = (text: string): string => (document === undefined ? text : storedLinks(text, vocab, document));
	const description = followed(labelled.description);
	const field = (term: string, stated: string) => fieldStated(type, persistedAs, term, stated);
	const status = box === undefined ? undefined : CHECKBOX_STATUS[box];
	const stated = { ...context.values, ...labelled.values };
	const literal: Record<string, string> = {};
	const links: Record<string, TIndividualAddress> = {};
	for (const [rel, value] of Object.entries(stated)) {
		if (vocab.relRange(rel) !== REL_RANGE.iri) {
			literal[rel] = followed(value);
			continue;
		}
		const located = vocab.locatedAt(value.trim().replace(CODE_SPAN, "").trim());
		const edge = field(rel, rel);
		if (located === undefined) throw new Error(rowValueUnlocatedRefusal(key, value, rel));
		const range = type.rangeOf(edge);
		if (range !== located.persistedAs) throw new Error(rowValueTypeRefusal(key, value, rel, located.persistedAs, range));
		links[rel] = located;
	}
	const fields: Record<string, string> = {
		[field(DECLARED_ROW_TERMS.name, "name")]: name,
		...(description === "" ? {} : { [field(DECLARED_ROW_TERMS.description, "description")]: description }),
		...(status === undefined ? {} : { [field(DECLARED_ROW_TERMS.status, "status")]: status }),
		...Object.fromEntries(Object.entries(literal).map(([rel, value]) => [field(rel, rel), value])),
	};
	return { persistedAs, id, fields, ...(Object.keys(links).length === 0 ? {} : { links }), ...(partOf === undefined ? {} : { partOf }) };
}
