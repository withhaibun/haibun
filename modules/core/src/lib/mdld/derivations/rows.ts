/**
 * The record a row of a text declares: a list item or a heading whose first line holds the anchor `<a id="Type:id"></a>`. The row's
 * bold text is the record's name, its checkbox its status (`[ ]` potential, `[x]` completed), and the rest of the line its description.
 * A label the document declares (`RowLabelSchema`) at the start of a sentence states the field of its rel: the text up to the next label
 * is that field's value, without the period that closes its sentence, and leaves the description. A typed link of a resource-ranged rel followed by a colon is a label as well: it
 * states its edge, and its sentence stays in the description, since that sentence states more than the name of the record it links. In a
 * document read in place, each link of the description is stored as the href that opens what it denotes (`storedHref`), so a reader of
 * the record follows it without the document.
 */
import { LinkRelations } from "../../domains/link-relations.js";
import { REL_RANGE } from "../../domains/resources.js";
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
import { blockLinks, markdownOf, type TBlockLink } from "./markdown.js";
import { resolvedLink, storedHref, type TDocumentLocation } from "./link-resolution.js";

const ROW_CHECKBOX = /^\[(?<box>[ xX])\]\s+/;
const ROW_NAME = /\*\*(?<name>[^*]+)\*\*/;
/** The punctuation and space between a row's name and its description. */
const LEADING_SEPARATOR = /^[\s.,;:—–-]+/;
/** The text that ends a sentence before the start of another. */
const SENTENCE_END = /[.!?]["')\]]?\s+$/;
/** The prefixes a compact IRI is written with: the standards the served context binds, and haibun's. */
const TERM_NAMESPACES = namespacesOfType({});
/** The compact IRI of each rel the vocabulary declares, by the rel. */
const REL_TERMS: ReadonlyMap<string, string> = new Map(Object.values(LinkRelations).map((entry) => [entry.rel, entry.uri]));
/** A row's text that states a place in a schedule: a numbered `order`, or a row stated as running `beside` another. */
const ORDER_IN_TEXT = /(?:\border\s+\d+|,\s*beside\b)/;

/** What a row is read with: the value each typed link of a literal-ranged rel in it states, by its rel, the record the enclosing row
 *  declares, the labels its document declares, and the document it was read from, where it was read in place. */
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
	if (typed === null || typed.linkText === undefined || (range !== REL_RANGE.literal && range !== REL_RANGE.iri) || term === undefined) return undefined;
	const iri = iriIn(TERM_NAMESPACES, term);
	return link.href === iri ? { label: typed.linkText, rel: typed.rel, iri } : undefined;
}

/** Returns the field of `type` that the term `term` maps to. Throws where the type doesn't map the term, since the row states it. */
function fieldStated(type: TLinkedType, persistedAs: string, term: string, stated: string): string {
	const field = type.fieldOf(term);
	if (field === undefined) throw new Error(`the row that declares a ${persistedAs} states its ${stated}, and ${persistedAs} doesn't declare a field for ${term}`);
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
		[...description.matchAll(new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:`, "g"))]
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
const CODE_SPAN = /^`+|`+$/g;

/** Returns the description of a row without the part of each literal-ranged label, and the value each such label states, by its rel. */
function labelledParts(description: string, labels: readonly TRowLabel[], vocab: TLinkVocabulary): { description: string; values: Record<string, string> } {
	const placed = placedLabels(description, labels, vocab);
	const values: Record<string, string> = {};
	let kept = "";
	let from = 0;
	placed.forEach((label, at) => {
		if (label.rel === undefined) return;
		const end = at + 1 < placed.length ? (placed[at + 1] as TPlacedLabel).start : description.length;
		const value = description.slice(label.from, end).trim().replace(CLOSING_PERIOD, "");
		if (value === "") throw new Error(`the row's label "${label.label}:" doesn't state a value: write the value after the colon`);
		values[label.rel] = value;
		kept += description.slice(from, label.start);
		from = end;
	});
	return { description: `${kept}${description.slice(from)}`.replace(/\s{2,}/g, " ").trim(), values };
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
 * a name, a label without a value, a field the row states that its type doesn't map, and a row whose type states what it waits for
 * writing a place in a schedule into its text instead of the records it waits for.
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
	if (type === undefined) throw new Error(`"${anchored[0]}" doesn't declare a record: its id is written Type:id, of a persisted type`);
	const unanchored = row.replace(anchored[0], "").trim();
	const box = ROW_CHECKBOX.exec(unanchored)?.groups?.box;
	const unboxed = unanchored.replace(ROW_CHECKBOX, "");
	const name = ROW_NAME.exec(unboxed)?.groups?.name?.trim();
	if (name === undefined || name === "") throw new Error(`the row that declares ${key} doesn't name it: write its name in bold`);
	const labelled = labelledParts(unboxed.replace(ROW_NAME, "").replace(LEADING_SEPARATOR, "").trim(), context.labels, vocab);
	const description = document === undefined ? labelled.description : storedLinks(labelled.description, vocab, document);
	const field = (term: string, stated: string) => fieldStated(type, persistedAs, term, stated);
	const status = box === undefined ? undefined : CHECKBOX_STATUS[box];
	const stated = { ...context.values, ...labelled.values };
	const literal: Record<string, string> = {};
	const links: Record<string, TIndividualAddress> = {};
	for (const [rel, value] of Object.entries(stated)) {
		if (vocab.relRange(rel) !== REL_RANGE.iri) {
			literal[rel] = value;
			continue;
		}
		const located = vocab.locatedAt(value.trim().replace(CODE_SPAN, "").trim());
		const edge = field(rel, rel);
		if (located === undefined)
			throw new Error(`the row that declares ${key} states "${value}" for ${rel}, which no persisted type names by an address. Write the address of a record`);
		const range = type.rangeOf(edge);
		if (range !== located.persistedAs) throw new Error(`the row that declares ${key} states "${value}" for ${rel}, which names a ${located.persistedAs}, not a ${range}`);
		links[rel] = located;
	}
	const waits = type.fieldOf(LinkRelations.REQUIRES.rel) !== undefined && (literal[LinkRelations.ACTION_STATUS.rel] ?? status) !== CHECKBOX_STATUS.x;
	const placed = waits ? ORDER_IN_TEXT.exec(unboxed) : null;
	if (placed !== null)
		throw new Error(
			`the row that declares ${key} states "${placed[0].trim()}" in its text, which places it in a schedule. Its place comes from its nesting and its ${LinkRelations.REQUIRES.rel} links, so write each record it waits for as [what:${LinkRelations.REQUIRES.rel}](#Type:id)`,
		);
	const fields: Record<string, string> = {
		[field(DECLARED_ROW_TERMS.name, "name")]: name,
		...(description === "" ? {} : { [field(DECLARED_ROW_TERMS.description, "description")]: description }),
		...(status === undefined ? {} : { [field(DECLARED_ROW_TERMS.status, "status")]: status }),
		...Object.fromEntries(Object.entries(literal).map(([rel, value]) => [field(rel, rel), value])),
	};
	return { persistedAs, id, fields, ...(Object.keys(links).length === 0 ? {} : { links }), ...(partOf === undefined ? {} : { partOf }) };
}
