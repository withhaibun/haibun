/**
 * Typed markdown links: markdown links as data.
 *
 * A typed link's text ends with a colon and a rel. Only the link text before the colon renders:
 *
 *   [the specification](#File:docs/spec.pdf)                        untyped: the default `mentions`
 *   [the clause it exercises:citesAsEvidence](#File:docs/spec.pdf)  typed: link text renders, the rel is the fact
 *   [that clause:cites](#File:docs/spec.pdf:~:text=a%20quote)       typed, targeting a passage
 *   [the table:cites](#File:docs/spec.pdf:~:page=12)                 typed, targeting a page of the document
 *
 * Link text without the `:rel` form is read as prose and never as a rel.
 *
 * A fact's target is a record of a persisted type. Its href is `#Type:id`. A part may follow `:~:`. A W3C/WICG Text
 * Fragment directive names a passage. It is written `text=[prefix-,]exact[,-suffix]` and maps one-to-one to a Web
 * Annotation TextQuoteSelector. A media fragment names a part of the record's media as a Web Annotation
 * FragmentSelector does: `page=N` of a PDF (RFC 8118), `t=` of audio or video and `xywh=` of an image (Media
 * Fragments). A page anchor, a relative path, a web address or any other href doesn't state a fact, apart from a typed link in a
 * document read in place, whose links a markdown renderer follows: it names a file by its path from the document and a record by the
 * address that serves it, and `#Type:id` only of a record the document declares (`typed-link-facts.ts`).
 *
 * A text declares a record of a persisted type in a list item or a heading that holds the anchor `<a id="Type:id"></a>`
 * (`declaredRow`). The row states the record's fields: its name in bold, its description in the rest of the row, its status in a
 * checkbox (`[ ]` potential, `[x]` completed), and each value a typed link of a literal-ranged rel states, such as
 * `[in progress:actionStatus](https://schema.org/ActiveActionStatus)`, which the record holds as its compact IRI. The typed links of the row state facts about the record it declares.
 *
 * This module implements only the grammar of a link and of a declared row. `records/derivations/typed-link-facts.ts` reads a text's links with markdown-it and returns
 * their facts, apart from this module, so a page that reads a reference doesn't load the parser. `readTypedLinks` in
 * records/pipelines/typed-link-reading.ts writes the facts and resolves each target against the store.
 */
import * as z from "zod";
import { itemAt } from "./item-at.js";
import type { TPart, TQuoteAnchor, TRelRange } from "./resources.js";
import type { AccessLevel } from "./access-levels.js";
import { LinkRelations } from "./link-relations.js";
import { SCHEMA_COMPLETED_ACTION_STATUS, SCHEMA_DESCRIPTION, SCHEMA_POTENTIAL_ACTION_STATUS } from "./vocabularies.js";
import { MEDIA_FRAGMENTS, isFragment, type TFragment } from "./media-fragments.js";
import type { TOpenRef } from "../transport/domains/rpc-wire.js";
import { PartSchema } from "./web-annotation.js";

/**
 * What a reference denotes: one persisted individual or a type. Every surface that distinguishes the two uses these
 * words, so a link, a pane, a statement and an ask name the distinction the same way.
 */
export const DENOTES = { individual: "individual", type: "type" } as const;
/**
 * The same distinction in rendered documents. `<shu-ref kind>` holds it and the ref navigation reads it. Stored
 * documents already contain these words, so the words don't change. Each place that tests them reads them from here.
 */
export const REF_DENOTES = { individual: "entity", type: "domain" } as const;

/** The remedy that opens the reference `ref`. */
const openRemedy = (ref: TOpenedRef): TOpenRef => ({ do: "open", ref });

/** The remedy that opens a domain. A refused read of a record that actuality doesn't hold opens the collection of the
 *  record's type, which lists the records actuality holds (CA1G6). A value that a domain rejects opens the domain, which
 *  states the values it takes. */
export const typeCollectionRemedy = (persistedAs: string): TOpenRef => openRemedy({ kind: REF_DENOTES.type, target: { domain: persistedAs } });

/** The remedy that opens an individual, such as a refusal's witness or a record whose state refused a step. */
export const individualRemedy = (address: { persistedAs: string; id: string }): TOpenRef =>
	openRemedy({ kind: REF_DENOTES.individual, target: { persistedAs: address.persistedAs, id: address.id } });

/** The remedy that opens the individual `address` names with the part `selector` selected, such as a passage of a Body. */
export const partRemedy = (address: { persistedAs: string; id: string }, selector: TPart): TOpenRef =>
	openRemedy({ kind: REF_DENOTES.individual, target: { persistedAs: address.persistedAs, id: address.id, selector } });

export const DOMAIN_INDIVIDUAL_ADDRESS = "individual-address";

/** An individual's address: the type it is persisted as and its id. Every surface names an individual by this pair. A
 *  caller that holds the address reads the individual directly. */
export const IndividualAddressSchema = z.object({
	persistedAs: z.string().describe("The type the individual is persisted as."),
	id: z.string().describe("The individual's id within that type."),
});
export type TIndividualAddress = z.infer<typeof IndividualAddressSchema>;

/** A reference a remedy opens: a type by its name, or an individual by its address, with the part of it selected where one is. */
export const OpenedRefSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal(REF_DENOTES.type), target: z.object({ domain: z.string().min(1) }) }),
	z.object({ kind: z.literal(REF_DENOTES.individual), target: IndividualAddressSchema.extend({ selector: PartSchema.optional() }) }),
]);
export type TOpenedRef = z.infer<typeof OpenedRefSchema>;

/** Returns the words that name what a reference opens: a type's name, or an individual's type and id. */
export const openedRefSaid = ({ kind, target }: TOpenedRef): string => (kind === REF_DENOTES.type ? target.domain : `${target.persistedAs} ${target.id}`);
declare module "./domains.js" {
	interface DomainTypes {
		[DOMAIN_INDIVIDUAL_ADDRESS]: TIndividualAddress;
	}
}

/** An in-app reference to a type, an individual or a part of an individual. The SPA's renderer takes this shape. */
type TRefHref = { kind: typeof REF_DENOTES.type; target: { domain: string } } | { kind: typeof REF_DENOTES.individual; target: TIndividualAddress & { selector?: TPart } };

/** A statement's target: a typed individual, or a part of it where `anchor` is set. */
type TAddressableTarget = TIndividualAddress & { kind: typeof DENOTES.individual; anchor?: TPart };

/** What a link's href denotes. A type is a schema term and not an individual. A link to a type navigates and doesn't state a fact. */
type TLinkTarget = TAddressableTarget | { kind: typeof DENOTES.type; persistedAs: string };

/**
 * One fact that a link states about the text containing it. `typed` marks a typed link. `linkText` is the link text
 * before the colon, display text that doesn't name a record. `readTypedLinks` writes it as the label of a typed link's anchor. For an untyped link,
 * `readTypedLinks` writes only the record-level edge and doesn't anchor the passage.
 */
export type TTypedLinkFact = { rel: string; typed?: true; linkText?: string; target: TAddressableTarget; subject?: TIndividualAddress };

/** A persisted type as the grammar reads it: the levels it declares its records at, the field that identifies a record, the field
 *  or edge each vocabulary term maps to, by the term's rel or its IRI, and whether its records record actuality itself (`instrumentation`). */
export type TLinkedType = { readonly levels: readonly AccessLevel[]; readonly id: string; readonly instrumentation: boolean; fieldOf(term: string): string | undefined };

/**
 * The declared ontology as the grammar reads it: whether a name is a rel, the rel's range, whether a name is a persisted type, the
 * persisted types, and the type a name persists. `linkVocabularyFromDomains` builds it from the registered domains. A consumer's own rels and types work
 * in links without this module naming them.
 */
export type TLinkVocabulary = {
	relRange(rel: string): TRelRange | undefined;
	isType(name: string): boolean;
	types(): readonly string[];
	typeOf(name: string): TLinkedType | undefined;
};

/** A record a text declares in a row: its type, its id, each field the row states by the field's name, and the record the enclosing row
 *  declares, which the record is part of. */
export type TDeclaredRecord = TIndividualAddress & { readonly fields: Readonly<Record<string, string>>; readonly partOf?: TIndividualAddress };

/** The vocabulary terms a declared row states its record's fields by: the bold text is its name, the rest of the row its description,
 *  the checkbox its status, and the enclosing row's record the record it is part of. */
export const DECLARED_ROW_TERMS = {
	name: LinkRelations.NAME.rel,
	description: SCHEMA_DESCRIPTION,
	status: LinkRelations.ACTION_STATUS.rel,
	partOf: LinkRelations.PART_OF.rel,
} as const;

/** The status each checkbox of a row states: `[ ]` an action not started, and `[x]` one completed. */
const CHECKBOX_STATUS: Readonly<Record<string, string>> = { " ": SCHEMA_POTENTIAL_ACTION_STATUS, x: SCHEMA_COMPLETED_ACTION_STATUS, X: SCHEMA_COMPLETED_ACTION_STATUS };

/** The anchor that declares a record in a row, by its type and its id. `declaredRow` reads it back, and a reader opens the row by it. */
export const declarationAnchor = (address: TIndividualAddress): string => `<a id="${address.persistedAs}:${address.id}"></a>`;

/** The anchor `declarationAnchor` writes, by the `Type:id` it declares. */
export const DECLARATION_ANCHOR = /<a id="(?<key>[^"]+)"><\/a>/;
const ROW_CHECKBOX = /^\[(?<box>[ xX])\]\s+/;
const ROW_NAME = /\*\*(?<name>[^*]+)\*\*/;
/** The separators between a row's name and its description. */
const LEADING_SEPARATOR = /^[\s:—–-]+/;

/** Returns the field of `type` that the term `term` maps to. Throws where the type doesn't map the term, since the row states it. */
function fieldStated(type: TLinkedType, persistedAs: string, term: string, stated: string): string {
	const field = type.fieldOf(term);
	if (field === undefined) throw new Error(`the row that declares a ${persistedAs} states its ${stated}, and ${persistedAs} doesn't declare a field for ${term}`);
	return field;
}

/**
 * Returns the record a row declares, or undefined where the row's text, the source of a list item's or a heading's first line,
 * doesn't hold a declaration anchor of a persisted type. `values` holds the value each typed link of a literal-ranged rel in the row
 * states, by its rel, and `partOf` the record the enclosing row declares. Throws for an anchor of a type the vocabulary doesn't
 * declare, a row without a name, and a field the row states that its type doesn't map.
 */
export function declaredRow(row: string, values: Readonly<Record<string, string>>, partOf: TIndividualAddress | undefined, vocab: TLinkVocabulary): TDeclaredRecord | undefined {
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
	const description = unboxed.replace(ROW_NAME, "").replace(LEADING_SEPARATOR, "").trim();
	const field = (term: string, stated: string) => fieldStated(type, persistedAs, term, stated);
	const status = box === undefined ? undefined : CHECKBOX_STATUS[box];
	const fields: Record<string, string> = {
		[field(DECLARED_ROW_TERMS.name, "name")]: name,
		...(description === "" ? {} : { [field(DECLARED_ROW_TERMS.description, "description")]: description }),
		...(status === undefined ? {} : { [field(DECLARED_ROW_TERMS.status, "status")]: status }),
		...Object.fromEntries(Object.entries(values).map(([rel, value]) => [field(rel, rel), value])),
	};
	return { persistedAs, id, fields, ...(partOf === undefined ? {} : { partOf }) };
}

/** What separates a reference to a record from the part of it the reference names. */
export const PART_DIRECTIVE = ":~:";
/** The key of a part that quotes a passage. */
const TEXT_KEY = "text";

const PART_KEYS = [TEXT_KEY, ...MEDIA_FRAGMENTS.map(({ key }) => key)].map((key) => `${key}=`).join(", ");

/** Returns the fragment a `key=value` directive names. Throws where the key isn't a media fragment key or the value
 *  doesn't match the key's form, so a reference never names a part it doesn't locate. */
function parseFragment(directive: string): TFragment {
	const at = directive.indexOf("=");
	const key = directive.slice(0, at);
	const spec = MEDIA_FRAGMENTS.find((fragment) => fragment.key === key);
	if (at < 0 || !spec) throw new Error(`"${PART_DIRECTIVE}${directive}" doesn't name a part of a record: a part is written as ${PART_KEYS}`);
	if (!spec.form.test(directive.slice(at + 1))) throw new Error(`"${directive}" isn't a ${key} fragment of ${spec.of}`);
	return { conformsTo: spec.conformsTo, value: directive };
}

/**
 * The typed form: link text, a colon, a rel. Whitespace on either side of the colon prevents a match, so prose link
 * text such as "Section 3: Overview" isn't read as typed. The link text is optional (`:cites`).
 */
const TYPED_TEXT = /^(?<linkText>\S(?:.*\S)?)?:(?<rel>[a-zA-Z][a-zA-Z0-9_]*)$/;

/** Decodes an href to the text the author wrote, because markdown-it percent-encodes link destinations. */
function decodeHref(href: string, context: string): string {
	try {
		return decodeURIComponent(href);
	} catch {
		throw new Error(`${context}: "${href}" isn't a valid link destination because its percent-encoding is malformed. Write a literal % as %25.`);
	}
}

/**
 * Parses a Text Fragment directive value (`[prefix-,]exact[,-suffix]`) into a quote anchor. The marker dashes are
 * literal in the raw directive, and an encoded %2D is text. Parts are therefore classified before decoding.
 * A range form (`start,end`) doesn't have a TextQuoteSelector equivalent, so it doesn't yield an anchor.
 */
export function parseTextDirective(directive: string): TQuoteAnchor | undefined {
	const parts = directive.split(",");
	const prefix = parts.length > 1 && itemAt(parts, 0).endsWith("-") ? decodeURIComponent(itemAt(parts, 0).slice(0, -1)) : undefined;
	if (prefix !== undefined) parts.shift();
	const suffix = parts.length > 1 && itemAt(parts, parts.length - 1).startsWith("-") ? decodeURIComponent(itemAt(parts, parts.length - 1).slice(1)) : undefined;
	if (suffix !== undefined) parts.pop();
	const [quoted] = parts;
	if (parts.length !== 1 || !quoted) return undefined;
	const exact = decodeURIComponent(quoted);
	return { exact, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) };
}

/** Returns the text directive that quotes an anchor. It is the inverse of `parseTextDirective`. Each part is encoded,
 *  so a dash or a comma in the text is never read as a marker. */
export function textDirectiveFor(anchor: TQuoteAnchor): string {
	const encode = (text: string) => encodeURIComponent(text).replace(/-/g, "%2D");
	return `${anchor.prefix ? `${encode(anchor.prefix)}-,` : ""}${encode(anchor.exact)}${anchor.suffix ? `,-${encode(anchor.suffix)}` : ""}`;
}

/** Returns the directive that follows `:~:` for a part. `splitPart` parses that directive back into the part. */
export function partDirectiveFor(part: TPart): string {
	return isFragment(part) ? part.value : `${TEXT_KEY}=${textDirectiveFor(part)}`;
}

/** Splits an href into the reference and the directive after `:~:`. `resolveLinkTarget` parses the directive only after
 *  the reference resolves to a record, because an address on the web may carry a directive of its own. */
function splitDirective(href: string): { base: string; directive?: string } {
	const at = href.indexOf(PART_DIRECTIVE);
	return at === -1 ? { base: href } : { base: href.slice(0, at).replace(/#$/, ""), directive: href.slice(at + PART_DIRECTIVE.length) };
}

/** Returns the part a directive names: a quoted passage or a media fragment. A range text directive doesn't yield a
 *  quote, so the reference names the whole record. */
function parsePart(directive: string): TPart | undefined {
	return directive.startsWith(`${TEXT_KEY}=`) ? parseTextDirective(directive.slice(TEXT_KEY.length + 1)) : parseFragment(directive);
}

/** Splits a reference to a record into its base and the part it names. */
export function splitPart(href: string): { base: string; anchor?: TPart } {
	const { base, directive } = splitDirective(href);
	const anchor = directive === undefined ? undefined : parsePart(directive);
	return { base, ...(anchor ? { anchor } : {}) };
}

/** Returns the href of a type or of one of its records. `resolveLinkTarget` reads the href back. The id is percent-encoded
 *  with its parentheses, so it stays whole as a markdown link's destination. */
export function typedHref(persistedAs: string, id?: string): string {
	if (id === undefined) return `#${persistedAs}`;
	return `#${persistedAs}:${encodeURIComponent(id).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/** Returns a markdown link to a type or to one of its records. Square brackets in the link text are escaped. A reader
 *  opens the type or the record from the link. */
export const markdownRef = (text: string, persistedAs: string, id?: string): string => markdownLink(text, typedHref(persistedAs, id));

/** Returns a markdown link to `href`, with square brackets in the link text escaped. */
const markdownLink = (text: string, href: string): string => `[${text.replace(/[[\]]/g, "\\$&")}](${href})`;

/**
 * Resolves an href to the type or the record it names. Returns null for an empty href, a plain in-page `#anchor`, a
 * path, an address on the web or any other href that doesn't name a type or a record. An id may contain colons, so the
 * type and the id split at the first colon. A DID is such an id.
 */
export function resolveLinkTarget(href: string | null | undefined, isType: (name: string) => boolean): TLinkTarget | null {
	if (!href) return null;
	const { base, directive } = splitDirective(href);
	if (!base.startsWith("#")) return null;
	const key = decodeHref(base.slice(1), "reference link");
	if (!key) return null;
	const colon = key.indexOf(":");
	if (colon === -1) return isType(key) ? { kind: DENOTES.type, persistedAs: key } : null;
	const persistedAs = key.slice(0, colon);
	const id = key.slice(colon + 1);
	if (!persistedAs || !id || !isType(persistedAs)) return null;
	const anchor = directive === undefined ? undefined : parsePart(directive);
	return { kind: DENOTES.individual, persistedAs, id, ...(anchor ? { anchor } : {}) };
}

/** Parses a `#Type`, `#Type:id` or `#Type:id:~:<part>` href into the in-app reference it names, or null when it isn't one. */
export function parseRefHref(href: string | null | undefined, isType: (name: string) => boolean): TRefHref | null {
	const target = resolveLinkTarget(href, isType);
	if (target?.kind === DENOTES.type) return { kind: REF_DENOTES.type, target: { domain: target.persistedAs } };
	if (target?.kind === DENOTES.individual)
		return { kind: REF_DENOTES.individual, target: { persistedAs: target.persistedAs, id: target.id, ...(target.anchor ? { selector: target.anchor } : {}) } };
	return null;
}

/** A typed link as a writer types it, before its `]`: the offset of its `[` in the line, the words of its link text, which a search for
 *  its target reads, and the rel its text states, `mentions` where it states none or a rel the vocabulary doesn't declare yet. */
export type TLinkDraft = { readonly from: number; readonly words: string; readonly rel: string };

/** A record a draft's link can name: its type, its id, its title, its address where its type maps one, a path or a web address, and the
 *  part of its id the draft typed where the draft names it by its id. */
export type TLinkHit = TIndividualAddress & { readonly title: string; readonly url?: string; readonly typed?: string };

/** Returns the link a writer types at the end of `before`, the line up to the cursor: the text after its last `[` where no `]` follows,
 *  and the words of a typed text before its colon. Undefined where the line ends outside a link's text, or its text holds no word. */
export function linkDraft(before: string, vocab: TLinkVocabulary): TLinkDraft | undefined {
	const from = before.lastIndexOf("[");
	const text = before.slice(from + 1);
	if (from === -1 || text.includes("]")) return undefined;
	const groups = TYPED_TEXT.exec(text.trim())?.groups;
	const rel = groups?.rel !== undefined && vocab.relRange(groups.rel) !== undefined ? groups.rel : LinkRelations.MENTIONS.rel;
	const words = (groups === undefined ? text : (groups.linkText ?? "")).trim();
	return words === "" ? undefined : { from, words, rel };
}

/** Returns the link that completes `draft` to `hit` at `href`, by default the hit's `#Type:id`: the hit's title as its text, typed with the
 *  draft's rel unless the rel is `mentions`, which an untyped link states. */
export const completedLink = (draft: TLinkDraft, hit: TLinkHit, href = typedHref(hit.persistedAs, hit.id)): string =>
	markdownLink(draft.rel === LinkRelations.MENTIONS.rel ? hit.title : `${hit.title}:${draft.rel}`, href);

/**
 * Returns the rel and link text of a typed link, or null for an untyped link. Only the colon form is typed. Throws for
 * a rel the ontology doesn't declare, because the colon marks the text after it as a rel.
 */
export function classifyLinkText(text: string, vocab: TLinkVocabulary): { rel: string; linkText?: string } | null {
	const trimmed = text.trim();
	const groups = TYPED_TEXT.exec(trimmed)?.groups;
	if (!groups) return null;
	const { rel } = groups;
	if (rel === undefined) throw new Error(`typed link "[${trimmed}]": the typed-link pattern matched without capturing a rel`);
	if (vocab.relRange(rel) === undefined)
		throw new Error(`typed link "[${trimmed}]": "${rel}" is not a declared rel. Use a declared rel, or write a space after the colon so the link text is read as prose.`);
	return { rel, ...(groups.linkText ? { linkText: groups.linkText } : {}) };
}
