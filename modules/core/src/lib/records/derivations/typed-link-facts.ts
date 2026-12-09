/**
 * The statements a markdown text makes, read with markdown-it, by the grammar `lib/domains/typed-links.ts` holds: the records its rows
 * declare, and the facts its links state. The parser is apart from the grammar, so a page that reads a reference loads the grammar alone.
 */
import MarkdownIt from "markdown-it";
import { itemAt } from "../../domains/item-at.js";
import { LinkRelations, REL_RANGE, isSubPropertyOf } from "../../domains/resources.js";
import {
	DENOTES,
	classifyLinkText,
	declaredRow,
	resolveLinkTarget,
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

/** Returns what a link states. Throws for a typed link with an undeclared rel, or a target other than a `#Type:id` reference to a
 *  persisted type. An untyped link to any other target is prose and doesn't state a fact. */
function linkStatement(link: { text: string; href: string }, vocab: TLinkVocabulary): TRowLink {
	const typed = classifyLinkText(link.text, vocab);
	const rel = typed === null ? LinkRelations.MENTIONS.rel : typed.rel;
	const range = vocab.relRange(rel);
	if (typed && range === REL_RANGE.literal) return { rel, value: link.href, text: link.text };
	if (typed && range !== REL_RANGE.iri)
		throw new Error(`typed link "[${link.text}]": "${rel}" holds neither a resource nor a value and cannot be a link's rel. Use a rel whose range is a resource or a value.`);
	const target = resolveLinkTarget(link.href, vocab.isType);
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
 * `declaredRow` refuses.
 */
export function textStatements(markdown: string, vocab: TLinkVocabulary): TTextStatements {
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
			const links = inlineLinks(block).map((link) => ({ link, stated: linkStatement(link, vocab) }));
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
