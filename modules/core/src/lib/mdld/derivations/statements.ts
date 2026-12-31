/**
 * The statements a markdown text makes, read through the area's one parse (`markdown.ts`) by the grammar `../domains/typed-links.ts`
 * holds: the records its rows declare (`rows.ts`), and the facts its links state. A link of a document read in place resolves through
 * the area's one resolution (`link-resolution.ts`).
 */
import { itemAt } from "../../domains/item-at.js";
import { isTextRange, LinkRelations, REL_RANGE, isSubPropertyOf } from "../../domains/resources.js";
import { nameIn, namespacesOfType } from "../../domains/context-terms.js";
import { DENOTES, type TIndividualAddress } from "../../domains/references.js";
import {
	LINK_TARGET,
	classifyLinkText,
	resolveLinkTarget,
	readHref,
	splitPart,
	type TDeclaredRecord,
	type TLinkVocabulary,
	type TRowLabel,
	type TTypedLinkFact,
} from "../domains/typed-links.js";
import { blockLinks, parsedText, type TBlockLink, type TMdldToken } from "./markdown.js";
import { LINKS_SPEC, WEB_ADDRESS, declaredKeys, resolvedLink, unfollowedTarget, type TDocumentAt, type TDocumentLocation } from "./link-resolution.js";
import { declaredRow, rowLabelOf } from "./rows.js";

/** What a text states: the records its rows declare, in the order the text declares them, the facts its links state, and the labels it declares. */
export type TTextStatements = { readonly declared: readonly TDeclaredRecord[]; readonly facts: readonly TTypedLinkFact[]; readonly labels: readonly TRowLabel[] };
/** A row of a text that declares a record: the record, the block that holds the row, and each of its links with the record it names. */
export type TReadRow = {
	readonly record: TDeclaredRecord;
	readonly block: TMdldToken;
	readonly links: ReadonlyArray<{ readonly link: TBlockLink; readonly target?: TIndividualAddress }>;
};
/** A text as it was read: what it states, and each row that declares a record, where the text holds it. */
export type TReadText = TTextStatements & { readonly markdown: string; readonly rows: readonly TReadRow[] };
/** What a text states whose words are another party's, such as a passage of a web page: nothing, whatever its markdown holds. */
export const NOTHING_STATED: TTextStatements = { declared: [], facts: [], labels: [] };

/** A link of a row: the fact it states, or the value a literal-ranged rel states of the record the row declares. */
type TRowLink = { fact: TTypedLinkFact } | { rel: string; value: string; text: string } | undefined;

/** The fact a typed link's href states when its target is prose, which names no record. */
export const FACT_TARGET_IS_RECORD_REFUSAL = "a fact's target is a record. Write the href as #Type:id.";
/** The refusal for a value-ranged rel whose link sits in a document that a markdown renderer can't follow, since the value isn't a web address. */
export const valueLinkNotWebAddressRefusal = (rel: string): string =>
	`"${rel}" takes a value, and in a document the link's destination must be the web address (IRI) of that value's term, so a markdown renderer can follow it (${LINKS_SPEC})`;
/** The refusal for a rel whose range is neither a resource nor a value, so it can't state a link. */
export const relNotResourceOrValueRefusal = (rel: string): string =>
	`"${rel}" can't be a link's rel because its range is neither a resource nor a value. Use a rel whose range is a resource or a value.`;
/** The refusal for a value-ranged rel stated outside a row that declares a record, which the value can only describe. */
export const valueOutsideRowRefusal = (rel: string): string =>
	`"${rel}" takes a value, and a value can only describe the record that a row declares. Write the link in the first line of a row that declares a record, or use a rel whose range is a resource.`;
/** The prefixes a compact IRI is written with: the standards the served context binds, and haibun's. */
const TERM_NAMESPACES = namespacesOfType({});

/** Returns the labels the links of a text's blocks declare (`rowLabelOf`). */
const declaredLabels = (blocks: readonly TMdldToken[], vocab: TLinkVocabulary): TRowLabel[] =>
	blocks.flatMap((block) => (block.type === "inline" ? blockLinks(block, "statements").flatMap((link) => rowLabelOf(link, vocab) ?? []) : []));

/** Returns the labels that `markdown` declares for the fields of its rows. */
export const labelsDeclaredIn = (markdown: string, vocab: TLinkVocabulary): TRowLabel[] => declaredLabels(parsedText(markdown, "statements"), vocab);

/** Returns the record a document's typed link names by a path from the document or by a web address, with the part it names. A web address
 *  names the record the vocabulary locates at it, and a path resolves through `resolvedLink`. Throws where neither names a record. */
function locatedTarget(href: string, vocab: TLinkVocabulary, document: TDocumentLocation): TTypedLinkFact["target"] {
	const { base, anchor } = splitPart(href);
	const resolved = WEB_ADDRESS.test(base) ? undefined : resolvedLink(href, vocab, document);
	if (resolved?.kind === LINK_TARGET.record) {
		const { address, anchor: part, definedBy } = resolved;
		return { kind: DENOTES.individual, ...address, ...(part === undefined ? {} : { anchor: part }), ...(definedBy === undefined ? {} : { definedBy }) };
	}
	const located = resolved === undefined ? vocab.locatedAt(base) : undefined;
	if (located === undefined)
		throw new Error(`typed link to "${href}": ${resolved?.kind === LINK_TARGET.unresolved ? resolved.reason : "no persisted type identifies its records by an address"}`);
	return { kind: DENOTES.individual, ...located, ...(anchor === undefined ? {} : { anchor }) };
}

/** Returns what a link states. Throws for a typed link with an undeclared rel, or a target other than a `#Type:id` reference to a
 *  persisted type, or, in a document, a path from it or a web address. In a document, a typed link's target is one a markdown renderer
 *  follows (`unfollowedTarget`), and a value is an address, which the record states as it is, or a term's IRI, which it states by its compact IRI. An untyped link to any other
 *  target is prose and doesn't state a fact. */
function linkStatement(link: { text: string; href: string }, vocab: TLinkVocabulary, document: TDocumentAt | undefined): TRowLink {
	const typed = classifyLinkText(link.text, vocab);
	const rel = typed === null ? LinkRelations.MENTIONS.rel : typed.rel;
	const range = vocab.relRange(rel);
	const unfollowed = typed && document ? unfollowedTarget(link.href, document.declared) : undefined;
	if (unfollowed !== undefined) throw new Error(`typed link "[${link.text}](${link.href})": ${unfollowed}`);
	if (typed && isTextRange(range)) {
		if (document && !WEB_ADDRESS.test(link.href)) throw new Error(`typed link "[${link.text}](${link.href})": ${valueLinkNotWebAddressRefusal(rel)}`);
		return { rel, value: range === REL_RANGE.address ? link.href : nameIn(TERM_NAMESPACES, link.href), text: link.text };
	}
	if (typed && range !== REL_RANGE.iri) throw new Error(`typed link "[${link.text}]": ${relNotResourceOrValueRefusal(rel)}`);
	const target = resolveLinkTarget(link.href, vocab.isType) ?? (typed && document ? locatedTarget(link.href, vocab, document) : null);
	if (!target || target.kind === DENOTES.type) {
		if (!typed) return undefined;
		const why = target ? `"${target.persistedAs}" is a type. Link to one of its records as #Type:id.` : FACT_TARGET_IS_RECORD_REFUSAL;
		throw new Error(`typed link "[${link.text}](${link.href})": ${why}`);
	}
	return { fact: { rel, ...(typed ? { typed: true as const } : {}), ...(typed?.linkText ? { linkText: typed.linkText } : {}), target } };
}

/** A row a text holds open while it reads what the row contains: the record it declares, where it declares one. */
type TOpenRow = { declared?: TIndividualAddress };
/** A heading a text holds open, by its level, until a heading of its level or a higher one. */
type TOpenHeading = TOpenRow & { level: number };

const addressOf = ({ persistedAs, id }: TDeclaredRecord): TIndividualAddress => ({ persistedAs, id });

/**
 * Returns what the markdown states. A list item or a heading whose first line holds a declaration anchor declares a record
 * (`declaredRow`), part of the record the nearest enclosing row declares: an enclosing list item's, else a heading's of a higher level.
 * The links of a declared row state facts about its record, and each other link states a fact about the text itself. A literal-ranged
 * rel states a value of the record its row declares, in the row's first line. Throws for a typed link with an undeclared rel, a
 * literal-ranged rel outside a declared row's first line, a target other than a `#Type:id` reference to a persisted type, and a row
 * `declaredRow` refuses. A `document` reads the text as the document at its location, whose typed links are ordinary markdown links.
 */
export function textStatements(markdown: string, vocab: TLinkVocabulary, document?: TDocumentLocation): TTextStatements {
	const { declared, facts, labels } = statedText(markdown, vocab, document);
	return { declared, facts, labels };
}

/** Returns what `textStatements` does, with each row that declares a record where the text holds it, which an edit of a row reads. */
export function statedText(markdown: string, vocab: TLinkVocabulary, document?: TDocumentLocation): TReadText {
	const at = document === undefined ? undefined : { ...document, declared: declaredKeys(markdown) };
	const blocks = parsedText(markdown, "statements");
	const labels = declaredLabels(blocks, vocab);
	const rows: TReadRow[] = [];
	const facts: TTypedLinkFact[] = [];
	const items: Array<TOpenRow & { read: boolean }> = [];
	const headings: TOpenHeading[] = [];
	let headingLevel: number | undefined;
	// X-DECISION: a nested list item is part of its enclosing list item's record before a heading's, so a list states sub-tasks.
	/** The record the innermost declared row encloses, among the open list items and then the open headings. */
	const enclosing = (): TIndividualAddress | undefined =>
		[...items].reverse().find((item) => item.declared !== undefined)?.declared ?? [...headings].reverse().find((heading) => heading.declared !== undefined)?.declared;
	for (const block of blocks) {
		if (block.type === "list_item_open") items.push({ read: false });
		else if (block.type === "list_item_close") items.pop();
		else if (block.type === "heading_open") {
			headingLevel = Number(block.tag.slice(1));
			while (headings.length > 0 && itemAt(headings, headings.length - 1).level >= headingLevel) headings.pop();
		} else if (block.type === "inline") {
			const item = items.at(-1);
			const heading = headingLevel;
			headingLevel = undefined;
			const isRow = heading !== undefined || (item !== undefined && !item.read);
			if (item !== undefined) item.read = true;
			const partOf = enclosing();
			const links = blockLinks(block, "statements").flatMap((link) => (rowLabelOf(link, vocab) === undefined ? [{ link, stated: linkStatement(link, vocab, at) }] : []));
			const values = Object.fromEntries(links.flatMap(({ stated }) => (stated !== undefined && "value" in stated ? [[stated.rel, stated.value]] : [])));
			const record = isRow ? declaredRow(block.content, { values, partOf, labels, vocab, ...(document === undefined ? {} : { document }) }) : undefined;
			if (record !== undefined) {
				rows.push({ record, block, links: links.map(({ link, stated }) => ({ link, ...(stated !== undefined && "fact" in stated ? { target: stated.fact.target } : {}) })) });
				for (const [rel, address] of Object.entries(record.links ?? {}))
					facts.push({ rel, typed: true, subject: addressOf(record), target: { kind: DENOTES.individual, ...address } });
			}
			const row: TOpenRow = record === undefined ? {} : { declared: addressOf(record) };
			if (heading !== undefined) headings.push({ ...row, level: heading });
			else if (item !== undefined && isRow) item.declared = row.declared;
			const subject = heading === undefined ? enclosingItem(items) : row.declared;
			for (const { stated } of links) {
				if (stated === undefined) continue;
				if ("value" in stated) {
					if (record === undefined) throw new Error(`typed link "[${stated.text}]": ${valueOutsideRowRefusal(stated.rel)}`);
					continue;
				}
				facts.push(subject === undefined ? stated.fact : { ...stated.fact, subject });
			}
		}
	}
	return { declared: rows.map(({ record }) => record), facts, labels, markdown, rows };
}

/** The record the innermost open list item that declares one declares. */
const enclosingItem = (items: readonly TOpenRow[]): TIndividualAddress | undefined => [...items].reverse().find((item) => item.declared !== undefined)?.declared;

/** Returns a mention for each record that a text's links name. It reads only each link's href, so a colon in link text
 *  isn't read as a rel, and a link whose href can't be read names no record. A caller passes a text whose writer wasn't given the
 *  typed form. A model's response is such a text. */
export function linkMentions(markdown: string, vocab: TLinkVocabulary): TTypedLinkFact[] {
	return parsedText(markdown, "statements")
		.flatMap((block) => (block.type === "inline" ? blockLinks(block, "statements") : []))
		.flatMap(({ href }) => {
			const target = readHref(
				() => resolveLinkTarget(href, vocab.isType),
				() => null,
			);
			return target?.kind === DENOTES.individual ? [{ rel: LinkRelations.MENTIONS.rel, target }] : [];
		});
}

/** The relations whose facts a feature's text states of the feature as a whole: its prerequisites and the waypoints it conforms to. */
const FEATURE_SCOPE_RELS = [LinkRelations.INTERVAL_AFTER.rel, LinkRelations.CONFORMS_TO.rel];

/** Returns each fact of `facts` that states a prerequisite or a conformance of the text itself, stated again of each of `holders`, the
 *  records the feature's scope holds: the feature's own record, and each record that conforms to it. A fact a row states of the record
 *  it declares keeps its own subject. */
export const featureScopeFacts = (facts: readonly TTypedLinkFact[], holders: readonly TIndividualAddress[]): TTypedLinkFact[] =>
	facts
		.filter(({ rel, subject }) => subject === undefined && FEATURE_SCOPE_RELS.some((scoped) => isSubPropertyOf(rel, scoped)))
		.flatMap((fact) => holders.map((subject) => ({ ...fact, subject })));

/** Returns the records the facts of `facts` state as prerequisites of the text itself, outside a row that declares a record. */
export const textPrerequisites = (facts: readonly TTypedLinkFact[]): TIndividualAddress[] =>
	facts
		.filter(({ rel, subject }) => subject === undefined && isSubPropertyOf(rel, LinkRelations.INTERVAL_AFTER.rel))
		.map(({ target }) => ({ persistedAs: target.persistedAs, id: target.id }));
