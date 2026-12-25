/**
 * The one resolution of a link's href, which every surface that reads a link calls: a text's statements, link completion, the language
 * server and the render tree. A link denotes a record or a type of the store (`#Type:id`, `#Type`, or a path from the document the text was
 * read from), an address outside the store, or nothing a reader can follow, with the reason and the type whose collection a reader opens.
 */
import { DENOTES } from "../../domains/references.js";
import { iriIn, namespacesOfType } from "../../domains/context-terms.js";
import { elementFragment } from "../../domains/media-fragments.js";
import {
	DECLARATION_ANCHOR,
	LINK_TARGET,
	PART_DIRECTIVE,
	decodedHref,
	partDirectiveFor,
	readHref,
	resolveLinkTarget,
	splitPart,
	typedHref,
	type TLinkHit,
	type TLinkVocabulary,
	type TResolvedLink,
} from "../domains/typed-links.js";

/** What a markdown renderer follows a link by (CommonMark, https://spec.commonmark.org/0.31.2/#links). */
export const LINKS_SPEC = "https://spec.commonmark.org/0.31.2/#links";
/** The prefixes a compact IRI is written with: the standards the served context binds, and haibun's. */
const TERM_NAMESPACES = namespacesOfType({});
const COMPACT_IRI = /^([A-Za-z][\w-]*):(?!\/\/)/;
/** An address outside the store, which a reader opens apart from the page. */
export const WEB_ADDRESS = /^(https?:\/\/|mailto:)/;
const FRAGMENT = "#";

/** Where a text was read from: its path from the root its links' paths are read from. The record a path names is the vocabulary's
 *  (`TLinkVocabulary.locatedAt`). */
export type TDocumentLocation = { readonly path: string };
/** A document as its links are read: where it is, and the records its anchors declare, by their `Type:id`. */
export type TDocumentAt = TDocumentLocation & { readonly declared: ReadonlySet<string> };

/** What a resolution reads of the vocabulary: whether a name is a persisted type, and the record a path or a web address names. */
export type TLinkLocator = Pick<TLinkVocabulary, "isType" | "locatedAt">;

/** Returns the path `relative` names from the directory of the document at `path`, with its `.` and `..` segments resolved. */
export function pathFrom(path: string, relative: string): string {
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

/** Returns the location a path from a document names, and the part of it its fragment names: a `:~:` directive, or an element by its id. */
function locatedPart(href: string, document: TDocumentLocation): { location: string; anchor?: ReturnType<typeof splitPart>["anchor"] } {
	const { base, anchor } = splitPart(href);
	const at = base.indexOf(FRAGMENT);
	const path = at === -1 ? base : base.slice(0, at);
	const element = at === -1 ? "" : decodedHref(base.slice(at + 1));
	const location = path === "" ? document.path : pathFrom(document.path, decodedHref(path, decodeURI));
	const part = anchor ?? (element === "" ? undefined : elementFragment(element));
	return { location, ...(part === undefined ? {} : { anchor: part }) };
}

/** Returns the record a path's fragment names where the fragment is a declaration anchor, `<path>#Type:id` of a persisted type: the record
 *  the document at that path declares, as the same anchor names it in that document's own links. A markdown renderer follows the link to
 *  the row. The record the vocabulary locates at the path is its `definedBy`, unless the path names the text's own document or the
 *  vocabulary locates no record by a path. Undefined for a path whose fragment names an element of the file. */
function declaredIn(href: string, vocab: TLinkLocator, document: TDocumentLocation): Extract<TResolvedLink, { kind: typeof LINK_TARGET.record }> | undefined {
	const at = href.indexOf(FRAGMENT);
	const declared = at > 0 ? resolveLinkTarget(href.slice(at), vocab.isType) : null;
	if (declared?.kind !== DENOTES.individual) return undefined;
	const location = pathFrom(document.path, decodedHref(href.slice(0, at), decodeURI));
	const definedBy = location === document.path ? undefined : vocab.locatedAt(location);
	const address = { persistedAs: declared.persistedAs, id: declared.id };
	return { kind: LINK_TARGET.record, address, ...(declared.anchor ? { anchor: declared.anchor } : {}), ...(definedBy === undefined ? {} : { definedBy }) };
}

/**
 * Returns what `href` denotes. A `#Type:id` or `#Type` of a persisted type names a record or a type, and so does a path from a document
 * whose fragment is the declaration anchor `#Type:id`, which names the record the document at that path declares. An address on the web and a compact
 * IRI of a bound prefix are external. In a text read from `document`, a path from the document, or an in-page `#anchor`, names the record
 * the vocabulary locates at that path (`locatedAt`), with the element its fragment names; in another text an in-page `#anchor` names an
 * element of the text itself. Any other href is unresolved, with the reason a reader reads, and so is one that can't be read.
 */
export const resolvedLink = (href: string, vocab: TLinkLocator, document?: TDocumentLocation): TResolvedLink =>
	readHref(
		() => denotedBy(href, vocab, document),
		(reason) => ({ kind: LINK_TARGET.unresolved, href, reason }),
	);

/** Returns what an href that can be read denotes. */
function denotedBy(href: string, vocab: TLinkLocator, document: TDocumentLocation | undefined): TResolvedLink {
	const typed = resolveLinkTarget(href, vocab.isType);
	if (typed?.kind === DENOTES.type) return { kind: LINK_TARGET.type, persistedAs: typed.persistedAs };
	if (typed !== null) return { kind: LINK_TARGET.record, address: { persistedAs: typed.persistedAs, id: typed.id }, ...(typed.anchor ? { anchor: typed.anchor } : {}) };
	if (WEB_ADDRESS.test(href)) return { kind: LINK_TARGET.external, href };
	const prefix = COMPACT_IRI.exec(href)?.[1];
	if (prefix !== undefined && prefix in TERM_NAMESPACES) return { kind: LINK_TARGET.external, href: iriIn(TERM_NAMESPACES, href) };
	if (href === "" || COMPACT_IRI.test(href)) return { kind: LINK_TARGET.unresolved, href, reason: `"${href}" is neither a record of the store nor a web address` };
	if (document === undefined && href.startsWith(FRAGMENT)) return { kind: LINK_TARGET.element, id: decodedHref(href.slice(1)) };
	if (document === undefined) return { kind: LINK_TARGET.unresolved, href, reason: pathWithoutDocumentReason(href) };
	const declaredElsewhere = declaredIn(href, vocab, document);
	if (declaredElsewhere !== undefined) return declaredElsewhere;
	const { location, anchor } = locatedPart(href, document);
	const address = vocab.locatedAt(location);
	if (address === undefined) return { kind: LINK_TARGET.unresolved, href, reason: `"${href}" resolves to ${location}, ${NO_TYPE_LOCATES_PATH}` };
	return { kind: LINK_TARGET.record, address, ...(anchor === undefined ? {} : { anchor }) };
}

/** Returns the href that opens what a resolved link denotes in a text the store holds: a record's `#Type:id` with its part, a type's
 *  `#Type`, an element's `#id`, or the href itself. */
export function storedHref(resolved: TResolvedLink): string {
	if (resolved.kind === LINK_TARGET.record) {
		const href = typedHref(resolved.address.persistedAs, resolved.address.id);
		return resolved.anchor === undefined ? href : `${href}${PART_DIRECTIVE}${partDirectiveFor(resolved.anchor)}`;
	}
	if (resolved.kind === LINK_TARGET.type) return typedHref(resolved.persistedAs);
	return resolved.kind === LINK_TARGET.element ? `${FRAGMENT}${encodeURIComponent(resolved.id)}` : resolved.href;
}

/** Returns the `Type:id` of each record a text's anchors declare. */
export const declaredKeys = (markdown: string): Set<string> => new Set([...markdown.matchAll(new RegExp(DECLARATION_ANCHOR, "g"))].flatMap((anchor) => anchor.groups?.key ?? []));

/** The end of the reason a path href resolves to a location that no persisted type identifies by a path. */
export const NO_TYPE_LOCATES_PATH = "and no persisted type identifies its records by a path";
/** The reason a path href can't resolve where the text doesn't record the document it came from. */
export const pathWithoutDocumentReason = (href: string): string => `"${href}" is a path, and it can't be resolved because the text doesn't record which document it came from`;
/** The refusal for a compact IRI href, which a markdown renderer doesn't follow, naming the IRI it stands for. */
export const compactIriRefusal = (href: string, iri: string): string =>
	`"${href}" is a compact IRI, which a markdown renderer doesn't follow (${LINKS_SPEC}). Write its IRI, ${iri}`;
/** The refusal for a record's `#Type:id` href that the document doesn't declare, which a markdown renderer doesn't follow. */
export const undeclaredRecordLinkRefusal = (href: string): string =>
	`"${href}" names a record this document doesn't declare, which a markdown renderer doesn't follow (${LINKS_SPEC}). Link a file by its path from this document, or the address that serves the record`;
/** Returns why a markdown renderer, such as GitHub's or an editor's preview, doesn't follow `href` in a document whose anchors declare
 *  `declared`, or undefined where it follows it: a compact IRI, and a record's `#Type:id` the document doesn't declare, aren't addresses. */
export function unfollowedTarget(href: string, declared: ReadonlySet<string>): string | undefined {
	const prefix = COMPACT_IRI.exec(href)?.[1];
	const iri = prefix !== undefined && prefix in TERM_NAMESPACES ? iriIn(TERM_NAMESPACES, href) : undefined;
	if (iri !== undefined) return compactIriRefusal(href, iri);
	const key = href.startsWith(FRAGMENT) ? href.slice(1).split(PART_DIRECTIVE)[0] : undefined;
	if (key?.includes(":") && !declared.has(key)) return undeclaredRecordLinkRefusal(href);
	return undefined;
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
