/**
 * The mdld grammar: markdown links as data, and the rows of a text that declare records.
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
 * Annotation TextQuoteSelector. A fragment names a part of the record's media as a Web Annotation FragmentSelector does:
 * `page=N` of a PDF (RFC 8118), `t=` of audio or video and `xywh=` of an image (Media Fragments), and `id=` an element of an
 * HTML or markdown document, such as a heading. A page anchor, a relative path, a web address or any other href doesn't state a
 * fact, apart from a typed link in a document read in place, whose links a markdown renderer follows: it names a file by its path
 * from the document and a record by the address that serves it, and `#Type:id` only of a record the document declares
 * (`../derivations/link-resolution.ts`).
 *
 * A text declares a record of a persisted type in a list item or a heading that holds the anchor `<a id="Type:id"></a>`
 * (`../derivations/rows.ts`). This module holds the grammar of a link, of a part and of an anchor, and the schemas of the
 * terms the area reads; `../derivations/markdown.ts` parses a text with markdown-it, apart from this module, so a page that
 * reads a reference doesn't load the parser.
 */
import * as z from "zod";
import { itemAt } from "../../domains/item-at.js";
import type { TPart, TQuoteAnchor, TRelRange } from "../../domains/resources.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { SCHEMA_COMPLETED_ACTION_STATUS, SCHEMA_DESCRIPTION, SCHEMA_POTENTIAL_ACTION_STATUS } from "../../domains/vocabularies.js";
import { MEDIA_FRAGMENTS, isFragment, type TFragment } from "../../domains/media-fragments.js";
import { PartSchema } from "../../domains/web-annotation.js";
import { DENOTES, IndividualAddressSchema, REF_DENOTES, type TIndividualAddress } from "../../domains/references.js";

/** An in-app reference to a type, an individual or a part of an individual. The SPA's renderer takes this shape. */
type TRefHref = { kind: typeof REF_DENOTES.type; target: { domain: string } } | { kind: typeof REF_DENOTES.individual; target: TIndividualAddress & { selector?: TPart } };

/** A statement's target: a typed individual, or a part of it where `anchor` is set, and the record of the other document that declares it
 *  where the link names one (`definedBy`). */
type TAddressableTarget = TIndividualAddress & { kind: typeof DENOTES.individual; anchor?: TPart; definedBy?: TIndividualAddress };

/** What a link's href denotes. A type is a schema term and not an individual. A link to a type navigates and doesn't state a fact. */
type TLinkTarget = TAddressableTarget | { kind: typeof DENOTES.type; persistedAs: string };

/**
 * One fact that a link states about the text containing it. `typed` marks a typed link. `linkText` is the link text
 * before the colon, display text that doesn't name a record. `readTypedLinks` writes it as the label of a typed link's anchor. For an untyped link,
 * `readTypedLinks` writes only the record-level edge and doesn't anchor the passage.
 */
export type TTypedLinkFact = { rel: string; typed?: true; linkText?: string; target: TAddressableTarget; subject?: TIndividualAddress };

/** A persisted type as the grammar reads it: the levels it declares its records at, the field that identifies a record, the field
 *  whose path or web address alone names a record (`locatedBy`), where it declares one, the field or edge each vocabulary term maps to, by the term's rel or its IRI, and whether its records record actuality itself (`instrumentation`). */
export type TLinkedType = {
	readonly levels: readonly AccessLevel[];
	readonly id: string;
	readonly locatedBy?: string;
	readonly instrumentation: boolean;
	fieldOf(term: string): string | undefined;
	rangeOf(field: string): string | undefined;
};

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
	/** The record an address names: one of the types that locate by an address's scheme, a path or web address or a `did:`. */
	locatedAt(location: string): TIndividualAddress | undefined;
};

/** A locator: the address scheme it locates by and the type it locates. An empty scheme locates by a path or a web address. */
export type TLocator = { readonly scheme: string; readonly persistedAs: string };

/** Returns the vocabulary's `locatedAt` over its locators: an address whose scheme matches a locator names the record of that type
 *  whose id is the address. The empty scheme locates a path or a web address. Throws where two locators share a scheme, since an
 *  address would then name a record of each. */
export function locatedAtOf(locating: readonly TLocator[]): TLinkVocabulary["locatedAt"] {
	const byScheme = new Map<string, string>();
	for (const { scheme, persistedAs } of locating) {
		const held = byScheme.get(scheme);
		if (held !== undefined)
			throw new Error(
				`the types ${held} and ${persistedAs} both locate their records by ${scheme === "" ? "a path or web address" : scheme}, so one address would identify a record of each. Declare that on one type only`,
			);
		byScheme.set(scheme, persistedAs);
	}
	const fallback = byScheme.get("");
	return (location) => {
		for (const [scheme, persistedAs] of byScheme) if (scheme !== "" && location.startsWith(scheme)) return { persistedAs, id: location };
		return fallback === undefined ? undefined : { persistedAs: fallback, id: location };
	};
}

/** A typed link as a text writes it: its link text, the rel its text states after a colon, the words before the colon, and its href. */
export const TypedLinkSchema = z.object({
	text: z.string().describe("The link text as written."),
	rel: z.string().optional().describe("The rel the text states after its colon; an untyped link states `mentions`."),
	linkText: z.string().optional().describe("The words before the colon, which render."),
	href: z.string().describe("The link's destination."),
});
export type TTypedLink = z.infer<typeof TypedLinkSchema>;

/** What a `#Type:id` href names: an individual, with the part of it `:~:` names, a Web Annotation selector. */
export const RecordAnchorSchema = IndividualAddressSchema.extend({ anchor: PartSchema.optional().describe("The part of the record the href names.") });

/** A record a text declares in a row: its type, its id, each field the row states by the field's name, and the record the enclosing row
 *  declares, which the record is part of. */
export const DeclaredRowSchema = IndividualAddressSchema.extend({
	fields: z.record(z.string(), z.string()).describe("Each field the row states, by the field's name."),
	links: z.record(z.string(), IndividualAddressSchema).optional().describe("Each resource-ranged label's value, by its rel, as the record address it names."),
	partOf: IndividualAddressSchema.optional().describe("The record the enclosing row declares."),
});
export type TDeclaredRecord = Readonly<z.infer<typeof DeclaredRowSchema>>;

/** A row label a document declares: the words a row writes before a colon, and the literal-ranged rel and the IRI of the term whose
 *  value follows them. A document declares one with a typed link whose href is its rel's IRI, `[State:schemaResult](https://schema.org/result)`. */
export const RowLabelSchema = z.object({
	label: z.string().min(1).describe("The words a row writes before the colon."),
	rel: z.string().min(1).describe("The literal-ranged rel whose value follows the label."),
	iri: z.string().min(1).describe("The IRI of the rel's term."),
});
export type TRowLabel = z.infer<typeof RowLabelSchema>;

/** The kinds of target a link resolves to: a record of the store, a type, an element of the text that holds the link, an address outside
 *  the store, or nothing a reader follows. */
export const LINK_TARGET = { record: "record", type: "type", element: "element", external: "external", unresolved: "unresolved" } as const;

/** What a link denotes: a record with the part it names, a type, an element of the text that holds the link by its id, as a heading's
 *  anchor, an address outside the store, or nothing a reader follows, with why. A record a path names by another document's declaration
 *  anchor states that document's record as `definedBy`. A record the store doesn't hold resolves as a record: a reader's read of it is refused with the remedy that opens its type's collection. */
export const ResolvedLinkSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal(LINK_TARGET.record),
		address: IndividualAddressSchema,
		anchor: PartSchema.optional(),
		definedBy: IndividualAddressSchema.optional().describe("The record of the other document whose anchor declares the record, where a path names one."),
	}),
	z.object({ kind: z.literal(LINK_TARGET.type), persistedAs: z.string().min(1) }),
	z.object({ kind: z.literal(LINK_TARGET.element), id: z.string().min(1) }),
	z.object({ kind: z.literal(LINK_TARGET.external), href: z.string().min(1) }),
	z.object({ kind: z.literal(LINK_TARGET.unresolved), href: z.string(), reason: z.string().min(1) }),
]);
export type TResolvedLink = z.infer<typeof ResolvedLinkSchema>;

/** The vocabulary terms a declared row states its record's fields by: the bold text is its name, the rest of the row its description,
 *  the checkbox its status, and the enclosing row's record the record it is part of. */
export const DECLARED_ROW_TERMS = {
	name: LinkRelations.NAME.rel,
	description: SCHEMA_DESCRIPTION,
	status: LinkRelations.ACTION_STATUS.rel,
	partOf: LinkRelations.PART_OF.rel,
} as const;

/** The status each checkbox of a row states: `[ ]` an action not started, and `[x]` one completed. */
export const CHECKBOX_STATUS: Readonly<Record<string, string>> = { " ": SCHEMA_POTENTIAL_ACTION_STATUS, x: SCHEMA_COMPLETED_ACTION_STATUS, X: SCHEMA_COMPLETED_ACTION_STATUS };

/** The anchor that declares a record in a row, by its type and its id. `declaredRow` reads it back, and a reader opens the row by it. */
export const declarationAnchor = (address: TIndividualAddress): string => `<a id="${address.persistedAs}:${address.id}"></a>`;

/** The anchor `declarationAnchor` writes, by the `Type:id` it declares. */
export const DECLARATION_ANCHOR = /<a id="(?<key>[^"]+)"><\/a>/;
/** What separates a reference to a record from the part of it the reference names. */
export const PART_DIRECTIVE = ":~:";
/** The key of a part that quotes a passage. */
const TEXT_KEY = "text";

const PART_KEYS = [TEXT_KEY, ...MEDIA_FRAGMENTS.map(({ key }) => key)].map((key) => `${key}=`).join(", ");
/** The refusal for a directive whose key isn't a part key, naming the part keys a part is written with. */
export const partNotValidRefusal = (directive: string): string => `"${PART_DIRECTIVE}${directive}" isn't a valid part of a record. Write a part as ${PART_KEYS}`;
/** The refusal for a fragment whose value doesn't take the form its key's kind of media takes. */
export const fragmentNotOfKindRefusal = (directive: string, key: string, of: string): string => `"${directive}" isn't a ${key} fragment of ${of}`;

/** Returns the fragment a `key=value` directive names. Throws where the key isn't a media fragment key or the value
 *  doesn't match the key's form, so a reference never names a part it doesn't locate. */
function parseFragment(directive: string): TFragment {
	const at = directive.indexOf("=");
	const key = directive.slice(0, at);
	const spec = MEDIA_FRAGMENTS.find((fragment) => fragment.key === key);
	if (at < 0 || !spec) throw new Error(partNotValidRefusal(directive));
	if (!spec.form.test(directive.slice(at + 1))) throw new Error(fragmentNotOfKindRefusal(directive, key, spec.of));
	return { conformsTo: spec.conformsTo, value: directive };
}

/**
 * The typed form: link text, a colon, a rel. Whitespace on either side of the colon prevents a match, so prose link
 * text such as "Section 3: Overview" isn't read as typed. The link text is optional (`:cites`).
 */
const TYPED_TEXT = /^(?<linkText>\S(?:.*\S)?)?:(?<rel>[a-zA-Z][a-zA-Z0-9_]*)$/;

/** Returns a link text's words and rel where it is written as a typed text (`words:rel`, or `:rel` without words), whether or not the
 *  rel is declared, or undefined for a text that isn't. */
export function typedText(text: string): { readonly rel: string; readonly linkText?: string } | undefined {
	const groups = TYPED_TEXT.exec(text.trim())?.groups;
	if (groups?.rel === undefined) return undefined;
	return { rel: groups.rel, ...(groups.linkText ? { linkText: groups.linkText } : {}) };
}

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
	const typed = typedText(text);
	const rel = typed !== undefined && vocab.relRange(typed.rel) !== undefined ? typed.rel : LinkRelations.MENTIONS.rel;
	const words = (typed === undefined ? text : (typed.linkText ?? "")).trim();
	return words === "" ? undefined : { from, words, rel };
}

/** Returns the link that completes `draft` to `hit` at `href`, by default the hit's `#Type:id`: the hit's title as its text, typed with the
 *  draft's rel unless the rel is `mentions`, which an untyped link states. */
export const completedLink = (draft: TLinkDraft, hit: TLinkHit, href = typedHref(hit.persistedAs, hit.id)): string =>
	markdownLink(draft.rel === LinkRelations.MENTIONS.rel ? hit.title : `${hit.title}:${draft.rel}`, href);

/** The refusal for a typed link whose rel the ontology doesn't declare. */
export const undeclaredRelRefusal = (text: string, rel: string): string =>
	`typed link "[${text}]": "${rel}" is not a declared rel. Use a declared rel, or write a space after the colon so the link text is read as prose.`;
/**
 * Returns the rel and link text of a typed link, or null for an untyped link. Only the colon form is typed. Throws for
 * a rel the ontology doesn't declare, because the colon marks the text after it as a rel.
 */
export function classifyLinkText(text: string, vocab: TLinkVocabulary): { rel: string; linkText?: string } | null {
	const typed = typedText(text);
	if (typed === undefined) return null;
	if (vocab.relRange(typed.rel) === undefined) throw new Error(undeclaredRelRefusal(text.trim(), typed.rel));
	return typed;
}
