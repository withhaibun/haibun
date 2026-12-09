/**
 * The statements a markdown text makes, read with markdown-it, by the grammar `lib/domains/typed-links.ts` holds: the records its rows
 * declare, and the facts its links state. The parser is apart from the grammar, so a page that reads a reference loads the grammar alone.
 */
import MarkdownIt from "markdown-it";
import { itemAt } from "../../domains/item-at.js";
import { LinkRelations, REL_RANGE, isSubPropertyOf } from "../../domains/resources.js";
import { iriIn, nameIn, namespacesOfType } from "../../domains/context-terms.js";
import {
	DECLARATION_ANCHOR,
	DENOTES,
	PART_DIRECTIVE,
	classifyLinkText,
	declaredRow,
	resolveLinkTarget,
	splitPart,
	typedHref,
	type TLinkHit,
	type TDeclaredRecord,
	type TIndividualAddress,
	type TLinkVocabulary,
	type TTypedLinkFact,
} from "../../domains/typed-links.js";

/** What a text states: the records its rows declare, in the order the text declares them, and the facts its links state. */
export type TTextStatements = { readonly declared: readonly TDeclaredRecord[]; readonly facts: readonly TTypedLinkFact[] };

/** A token markdown-it reads a text as. */
type Token = ReturnType<MarkdownIt["parse"]>[number];

/** One markdown-it instance parses every text. linkify is off, so a bare URL in prose stays prose and only a written link is data. */
let linkParser: MarkdownIt | undefined;

/** Returns the tokens of a markdown text. markdown-it doesn't tokenize code fences or inline code as links. */
function tokensOf(markdown: string): Token[] {
	if (!linkParser) linkParser = new MarkdownIt({ html: false, linkify: false });
	return linkParser.parse(markdown, {});
}

/** Returns every explicit link of an inline token in document order. */
function inlineLinks(block: Token): Array<{ text: string; href: string }> {
	const children = block.children === null ? [] : block.children;
	const links: Array<{ text: string; href: string }> = [];
	for (let i = 0; i < children.length; i++) {
		const opened = itemAt(children, i);
		if (opened.type !== "link_open") continue;
		const href = opened.attrGet("href");
		let text = "";
		let j = i + 1;
		for (; j < children.length && itemAt(children, j).type !== "link_close"; j++) {
			const child = itemAt(children, j);
			if (child.type === "text" || child.type === "code_inline") text += child.content;
		}
		if (j < children.length && href) links.push({ text, href });
		i = j;
	}
	return links;
}

/** Returns every explicit link in the markdown in document order. */
const markdownLinks = (markdown: string): Array<{ text: string; href: string }> => tokensOf(markdown).flatMap((block) => (block.type === "inline" ? inlineLinks(block) : []));

/** A link of a row: the fact it states, or the value a literal-ranged rel states of the record the row declares. */
type TRowLink = { fact: TTypedLinkFact } | { rel: string; value: string; text: string } | undefined;

/** Where a document is kept: its path, and the record each path or web address its typed links name. */
export type TDocumentLocation = { readonly path: string; recordAt(location: string): TIndividualAddress };
/** A document as its links are read: where it is, and the records its anchors declare, by their `Type:id`. */
export type TDocumentAt = TDocumentLocation & { readonly declared: ReadonlySet<string> };

/** What a markdown renderer follows a link by (CommonMark, https://spec.commonmark.org/0.31.2/#links). */
const LINKS_SPEC = "https://spec.commonmark.org/0.31.2/#links";
/** The prefixes a compact IRI is written with: the standards the served context binds, and haibun's. */
const TERM_NAMESPACES = namespacesOfType({});
const COMPACT_IRI = /^([A-Za-z][\w-]*):(?!\/\/)/;
const WEB_ADDRESS = /^https?:\/\//;
const PATH_FRAGMENT = /#.*$/;

/** Returns the `Type:id` of each record a text's anchors declare. */
export const declaredKeys = (markdown: string): Set<string> => new Set([...markdown.matchAll(new RegExp(DECLARATION_ANCHOR, "g"))].flatMap((anchor) => anchor.groups?.key ?? []));

/** Returns why a markdown renderer, such as GitHub's or an editor's preview, doesn't follow `href` in a document whose anchors declare
 *  `declared`, or undefined where it follows it: a compact IRI, and a record's `#Type:id` the document doesn't declare, aren't addresses. */
export function unfollowedTarget(href: string, declared: ReadonlySet<string>): string | undefined {
	const prefix = COMPACT_IRI.exec(href)?.[1];
	const iri = prefix !== undefined && prefix in TERM_NAMESPACES ? iriIn(TERM_NAMESPACES, href) : undefined;
	if (iri !== undefined) return `"${href}" is a compact IRI, which a markdown renderer doesn't follow (${LINKS_SPEC}). Write its IRI, ${iri}`;
	const key = href.startsWith("#") ? href.slice(1).split(PART_DIRECTIVE)[0] : undefined;
	if (key?.includes(":") && !declared.has(key))
		return `"${href}" names a record this document doesn't declare, which a markdown renderer doesn't follow (${LINKS_SPEC}). Link a file by its path from this document, or the address that serves the record`;
	return undefined;
}

/** Returns the path `relative` names from the directory of the document at `path`, with its `.` and `..` segments resolved. */
function pathFrom(path: string, relative: string): string {
	const resolved: string[] = [];
	for (const segment of [...path.split("/").slice(0, -1), ...relative.split("/")]) {
		if (segment === ".." && resolved.length > 0 && resolved.at(-1) !== "..") resolved.pop();
		else if (segment !== "." && segment !== "") resolved.push(segment);
	}
	return resolved.join("/");
}

/** Returns the path from the directory of the document at `path` to `target`, both read from the same root: the inverse of `pathFrom`. */
function pathTo(path: string, target: string): string {
	const from = path.split("/").slice(0, -1);
	const to = target.split("/");
	const shared = from.findIndex((segment, at) => segment !== to[at]);
	const common = shared === -1 ? from.length : shared;
	return [...from.slice(common).map(() => ".."), ...to.slice(common)].join("/");
}

/** Returns the href that names `hit` in the document at `document`, one a markdown renderer follows (`unfollowedTarget`): its `#Type:id`
 *  where the document declares it, else its address, a web address as itself and a path from the document. Undefined where the hit has
 *  neither, so a completion doesn't write a link the document's reading refuses. */
export function documentHref(hit: TLinkHit, document: Pick<TDocumentAt, "path" | "declared">): string | undefined {
	const anchor = typedHref(hit.persistedAs, hit.id);
	if (unfollowedTarget(anchor, document.declared) === undefined) return anchor;
	if (hit.url === undefined) return undefined;
	return WEB_ADDRESS.test(hit.url) ? hit.url : pathTo(document.path, hit.url);
}

/** Returns the record a document's typed link names by a path from the document or a web address, with the part it names. */
function locatedTarget(href: string, document: TDocumentLocation): TTypedLinkFact["target"] {
	const { base, anchor } = splitPart(href);
	const location = WEB_ADDRESS.test(base) ? base : pathFrom(document.path, decodeURI(base.replace(PATH_FRAGMENT, "")));
	return { kind: DENOTES.individual, ...document.recordAt(location), ...(anchor ? { anchor } : {}) };
}

/** Returns what a link states. Throws for a typed link with an undeclared rel, or a target other than a `#Type:id` reference to a
 *  persisted type, or, in a document, a path from it or a web address. In a document, a typed link's target is one a markdown renderer
 *  follows (`unfollowedTarget`), and a value is a term's IRI, which the record states by its compact IRI. An untyped link to any other
 *  target is prose and doesn't state a fact. */
function linkStatement(link: { text: string; href: string }, vocab: TLinkVocabulary, document: TDocumentAt | undefined): TRowLink {
	const typed = classifyLinkText(link.text, vocab);
	const rel = typed === null ? LinkRelations.MENTIONS.rel : typed.rel;
	const range = vocab.relRange(rel);
	const unfollowed = typed && document ? unfollowedTarget(link.href, document.declared) : undefined;
	if (unfollowed !== undefined) throw new Error(`typed link "[${link.text}](${link.href})": ${unfollowed}`);
	if (typed && range === REL_RANGE.literal) {
		if (document && !WEB_ADDRESS.test(link.href))
			throw new Error(`typed link "[${link.text}](${link.href})": a document states a value by the IRI of its term, which a markdown renderer follows (${LINKS_SPEC})`);
		return { rel, value: nameIn(TERM_NAMESPACES, link.href), text: link.text };
	}
	if (typed && range !== REL_RANGE.iri)
		throw new Error(`typed link "[${link.text}]": "${rel}" holds neither a resource nor a value and cannot be a link's rel. Use a rel whose range is a resource or a value.`);
	const target = resolveLinkTarget(link.href, vocab.isType) ?? (typed && document ? locatedTarget(link.href, document) : null);
	if (!target || target.kind === DENOTES.type) {
		if (!typed) return undefined;
		const why = target ? `"${target.persistedAs}" is a type. Link to one of its records as #Type:id.` : "a fact's target is a record. Write the href as #Type:id.";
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
	const at = document === undefined ? undefined : { ...document, declared: declaredKeys(markdown) };
	const declared: TDeclaredRecord[] = [];
	const facts: TTypedLinkFact[] = [];
	const items: Array<TOpenRow & { read: boolean }> = [];
	const headings: TOpenHeading[] = [];
	let headingLevel: number | undefined;
	// X-DECISION: a nested list item is part of its enclosing list item's record before a heading's, so a list states sub-tasks.
	/** The record the innermost declared row encloses, among the open list items and then the open headings. */
	const enclosing = (): TIndividualAddress | undefined =>
		[...items].reverse().find((item) => item.declared !== undefined)?.declared ?? [...headings].reverse().find((heading) => heading.declared !== undefined)?.declared;
	for (const block of tokensOf(markdown)) {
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
			const links = inlineLinks(block).map((link) => ({ link, stated: linkStatement(link, vocab, at) }));
			const values = Object.fromEntries(links.flatMap(({ stated }) => (stated !== undefined && "value" in stated ? [[stated.rel, stated.value]] : [])));
			const record = isRow ? declaredRow(block.content, values, partOf, vocab) : undefined;
			if (record !== undefined) declared.push(record);
			const row: TOpenRow = record === undefined ? {} : { declared: addressOf(record) };
			if (heading !== undefined) headings.push({ ...row, level: heading });
			else if (item !== undefined && isRow) item.declared = row.declared;
			const subject = heading === undefined ? enclosingItem(items) : row.declared;
			for (const { stated } of links) {
				if (stated === undefined) continue;
				if ("value" in stated) {
					if (record === undefined)
						throw new Error(
							`typed link "[${stated.text}]": "${stated.rel}" states a value, which describes the record a row declares. Write it in the first line of a row that declares a record, or use a rel whose range is a resource.`,
						);
					continue;
				}
				facts.push(subject === undefined ? stated.fact : { ...stated.fact, subject });
			}
		}
	}
	return { declared, facts };
}

/** The record the innermost open list item that declares one declares. */
const enclosingItem = (items: readonly TOpenRow[]): TIndividualAddress | undefined => [...items].reverse().find((item) => item.declared !== undefined)?.declared;

/** Returns a mention for each record that a text's links name. It reads only each link's href, so a colon in link text
 *  isn't read as a rel. A caller passes a text whose writer wasn't given the typed form. A model's response is such a text. */
export function linkMentions(markdown: string, vocab: TLinkVocabulary): TTypedLinkFact[] {
	return markdownLinks(markdown).flatMap(({ href }) => {
		const target = resolveLinkTarget(href, vocab.isType);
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
