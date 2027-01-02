/**
 * The one hypermedia navigation router, kept free of any custom-element (HTMLElement) definition so it is importable in
 * any context, a component, a graph click handler, a node test, without dragging a DOM class into the module graph.
 * A link is an anchor whose href is the address of a pane (`paneHref`), and the page follows its own addresses
 * (`followPaneLink`): a click opens the addressed pane beside the one in which it was clicked. A typed reference (seqPath /
 * entity / domain / step / action) is addressed through `refHref`, and a view that isn't an anchor, a row or a card, opens the
 * same pane with `openRef`.
 */
import { currentAs, labelledAs } from "./accessible-attributes.js";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { formatRecordName } from "@haibun/core/lib/seq-path.js";
import { readingActualityFeature } from "../client-cache/controllers/device-controller.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { html, nothing, type TemplateResult } from "lit";
import type { DirectiveResult } from "lit/directive.js";
import { elementOf, externalOf, stepPathOf, unresolvedOf, type TNamedRef, type TRef, type TRefTarget } from "../derivations/markdown.js";
import { deepLinkOf, followDeepLink, requestPaneFrom } from "../controllers/pane-controller.js";
import { addsToSelection, columnEntryOf, paneHref, type DesiredPane } from "../derivations/pane-kinds.js";
import { catalog } from "../controllers/catalog-controller.js";
import type { TEvidence } from "../domains/claims.js";
import { SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { safeMarkup, type TSafeHtml } from "../derivations/safe-html.js";
import { revealInDocument } from "./reveal.js";
import { PART_DIRECTIVE } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { HASH_START, columnTextOf } from "../derivations/address.js";
import { HEADING_ANCHOR_ATTRIBUTE } from "@haibun/core/lib/domains/markdown-parser.js";
import { UNHELD_LINK, markLinks } from "./link-styles.js";
import { unheldMark } from "./unheld-mark.js";
import { onPointed } from "./pointed.js";
import { curieOf, recordOfCurie } from "@haibun/core/lib/records/domains/unit.js";
import { pointedRecord } from "../controllers/page-cell-controller.js";
import type { TPointedRecord } from "../domains/page-state.js";

/** The class of a link that opens a pane in the column browser. */
const COL_LINK = "col-link";

/** The pane each kind of reference to a record opens. A part of an individual addresses a passage or a fragment of media inside
 *  it, so the pane stays the individual's and the part rides along. A type opens the type column, a step its declaration, and
 *  an action what it allows. */
const PANE_OF: { [K in TNamedRef["kind"]]: (target: TRefTarget<K>) => DesiredPane } = {
	[REF_DENOTES.individual]: ({ persistedAs, id, selector }) => ({ paneType: "entity", persistedAs, id, ...(selector === undefined ? {} : { selector }) }),
	[REF_DENOTES.type]: ({ domain }) => ({ paneType: "type", persistedAs: domain }),
	step: ({ method }) => ({ paneType: "step", method }),
	action: ({ action }) => ({ paneType: "action", action }),
};

/** The pane a reference opens. ONE reading of a reference, so what a ref's href addresses is what clicking it opens: a second
 *  reading would drift, and the href would then advertise the wrong destination. A step is a record, named by the actuality
 *  feature being read and its path, and opens as its record's view (CA4D9); a typed fact's subject is its step's path, so a
 *  reference to a fact's step opens the step that produced it, and before the page reads an actuality feature a step's path
 *  doesn't name a record. */
export function desiredPaneFor(ref: TRef): DesiredPane | null {
	if (elementOf(ref) !== undefined || externalOf(ref) !== undefined || unresolvedOf(ref) !== undefined) return null;
	const path = stepPathOf(ref);
	if (path === undefined) return (PANE_OF[(ref as TNamedRef).kind] as (target: TRef["target"]) => DesiredPane)(ref.target);
	const actualityFeature = readingActualityFeature();
	return actualityFeature === undefined
		? null
		: { paneType: "entity", persistedAs: catalog().typeShownIn(SHU_TAG.STEP_DETAIL), id: formatRecordName({ actuality: actualityFeature, path }) };
}

/**
 * The address of what a reference points at: the view showing that one thing. Clicking does not navigate there: the
 * page opens the pane beside the one it was clicked from (Miller-column), which is a different, composite address. So
 * this addresses the thing itself, not the reader's resulting column set.
 */
export function refHref(ref: TRef): string | undefined {
	const desired = desiredPaneFor(ref);
	return desired ? paneHref(desired) : undefined;
}

/** The link in an event's path, or undefined where it came through none. */
const linkOf = (e: Event): HTMLAnchorElement | undefined => e.composedPath().find((target): target is HTMLAnchorElement => target instanceof HTMLAnchorElement);

/** What opens a pane on a press, each as the attribute that holds the pane's address and the selector of its elements: a link to an address of the page, and a row or a card, which isn't a link. */
const PANE_OPENERS = [
	["href", `a[href^="${HASH_START}"]`],
	[SHU_ATTR.OPENS, `[${SHU_ATTR.OPENS}]`],
] as const;

/** The kinds of pane that list what relates to one record. */
const ABOUT_A_RECORD = ["filter-incoming", "thread"] as const;

/** What a graph may draw of the pane that an element opens, a link, a row or a card: its record, the record it is about, the record of its criterion, or its type. */
function pointedBy(opener: Element | null | undefined): TPointedRecord | null {
	const address = PANE_OPENERS.find(([, selector]) => opener?.matches(selector))?.[0];
	const pane = address === undefined ? undefined : deepLinkOf(opener?.getAttribute(address) ?? "")?.pane;
	if (pane?.paneType === "entity") return { id: pane.id, type: pane.persistedAs };
	if (pane?.paneType === "filter-incoming" || pane?.paneType === "thread") return { id: pane.subject, type: pane.persistedAs };
	const judged = pane?.paneType === "path" ? recordOfCurie(pane.plan) : undefined;
	if (judged !== undefined) return { id: judged.id, type: judged.label };
	return pane?.paneType === "type" ? { id: pane.persistedAs } : null;
}

/** Returns the selectors of the links, the rows and the cards that `pointedBy` reads as `record`. An address ends with its pane (`RouteStateSchema`), so the view's state before it is any, and a part of the record may follow the record. */
export function linksNaming({ id, type }: TPointedRecord): string[] {
	const ending = (pane: DesiredPane): string => `$=${JSON.stringify(columnTextOf(columnEntryOf(pane)))}`;
	const openersOf = (...addresses: string[]): string[] => PANE_OPENERS.flatMap(([attribute, selector]) => addresses.map((address) => `${selector}[${attribute}${address}]`));
	const ofType = ending({ paneType: "type", persistedAs: id });
	if (type === undefined) return openersOf(ofType);
	const record: DesiredPane = { paneType: "entity", persistedAs: type, id };
	const inPart = `*=${JSON.stringify(columnTextOf(`${columnEntryOf(record)}${PART_DIRECTIVE}`))}`;
	const about = ABOUT_A_RECORD.map((paneType) => ending({ paneType, persistedAs: type, subject: id }));
	return openersOf(ofType, ending(record), ...about, ending({ paneType: "path", plan: curieOf({ label: type, id }) }), inPart);
}

/** Marks each link, row and card of the page that names `record`, whichever pane holds it, as a graph hovers it, or none. */
export const markLinksTo = (record: TPointedRecord | undefined): void => markLinks(record === undefined ? [] : linksNaming(record));

/** States what the link, the row or the card that a reader points at within `page` names, by the pointer or the keyboard focus, which each graph of the page hovers. Each holds the address of the pane it opens, so each is read here, whichever view wrote it. A link in a row is read before the row, which is read where the link names nothing a graph draws. Returns what ends it. */
export const followPointedLinks = (page: Element): (() => void) =>
	onPointed<Element | null>(
		page,
		(e) => e.composedPath().find((target): target is Element => target instanceof Element && pointedBy(target) !== null) ?? null,
		(opener) => pointedRecord.set(pointedBy(opener)),
	);

/** Follow a click on a link to a pane, in the capture phase at the page's root: the pane opens beside the one the link
 *  was clicked in, and the elements under the link don't take the click. A link to anything else is left to the browser. */
export function followPaneLink(e: MouseEvent): void {
	if (e.button !== 0) return;
	const link = linkOf(e);
	const addressed = link ? deepLinkOf(link.getAttribute("href") ?? "") : null;
	if (!addressed) return;
	e.preventDefault();
	e.stopPropagation();
	followDeepLink(e, addressed, addsToSelection(e));
}

/** Open what a reference points at from a view that isn't a link. */
export function openRef(source: Element | Event, ref: TRef, addToSelection = false): void {
	const desired = desiredPaneFor(ref);
	if (!desired) throw new Error(`the ${ref.kind} reference to ${JSON.stringify(ref.target)} can't be opened in a pane`);
	requestPaneFrom(source, desired, addToSelection);
}

/** The address of the passage `evidence` quotes: its source's pane, opened with the passage selected. */
export const passageHref = ({ quote, source }: TEvidence): string | undefined =>
	refHref({ kind: REF_DENOTES.individual, target: { persistedAs: source.label, id: source.id, selector: quote } });

/** The name of a link to the passage that quotes `what`, by where the passage is and the step that extracted it. */
export const passageName = (what: string, { source, extractedBy }: TEvidence): string =>
	`${what} as ${source.label} ${source.id} quotes it${extractedBy === undefined ? "" : `, which step ${extractedBy} extracted`}`;

/** What a link states beside its address: its page target, its accessible name where its text alone doesn't state where it goes, its
 *  title, its class where it isn't a column link, whether the store holds its target only as a reference, and whether the page shows its target now. */
export type TLinkAttributes = {
	readonly concern?: TPageConcern;
	readonly label?: string;
	readonly title?: string;
	readonly linkClass?: string;
	readonly unheld?: boolean;
	readonly current?: boolean;
};

/** A link the page follows in its own tab: an anchor whose href is a pane's address, which the page opens as a column
 *  (`followPaneLink`), or another of the page's addresses, such as its sign-in. Without an address, the content alone. Every link of a view is this anchor, `elementLinkTpl`'s or `externalLinkTpl`'s. */
// C-DECISION: a link to a record the store holds only as a reference stays a link, as a wiki's link to an unwritten page does, marked with a
// symbol and a dashed line, so its colour isn't its only signal and a reader reaches the statement of the reference and its form through it.
export function linkTpl(href: string, content: string | TemplateResult, attributes?: TLinkAttributes): TemplateResult;
export function linkTpl<C extends string | TemplateResult>(href: string | undefined, content: C, attributes?: TLinkAttributes): TemplateResult | C;
export function linkTpl<C extends string | TemplateResult>(href: string | undefined, content: C, attributes?: TLinkAttributes): TemplateResult | C {
	if (href === undefined) return content;
	const linkClass = attributes?.linkClass === undefined ? COL_LINK : attributes.linkClass;
	const unheld = attributes?.unheld === true;
	return html`<a class=${unheld ? `${linkClass} ${UNHELD_LINK}` : linkClass} href=${href} title=${attributes?.title ?? nothing} data-concern=${attributes?.concern?.concern ?? nothing} data-concern-key=${attributes?.concern?.key ?? nothing} ${labelledAs(attributes?.label)} ${currentAs(attributes?.current === true)}>${unheld ? html`${unheldMark()} ` : nothing}${content}</a>`;
}

/** Reveals the element a text names by `id` (a heading's `data-heading`, or an element's id), found from `from` outward through each
 *  shadow root that holds it, so a link in a text reveals the heading of the text it is in. Returns whether the text shows the element. */
export function revealNamedElement(from: Node, id: string): boolean {
	const selector = `[${HEADING_ANCHOR_ATTRIBUTE}="${CSS.escape(id)}"], [id="${CSS.escape(id)}"]`;
	for (let root = from.getRootNode(); ; ) {
		const found = (root as ParentNode).querySelector(selector);
		if (found) {
			revealInDocument(found, { block: "start", inline: "nearest", behavior: "smooth" });
			return true;
		}
		if (!(root instanceof ShadowRoot)) return false;
		root = root.host.getRootNode();
	}
}

/** A link to an element of the text it is in, by the element's id: the click scrolls the element into view, and the event goes on to the
 *  column, which may hold the text's element outside what it renders (`#goToHeading`). */
export const elementLinkTpl = (id: string, content: string | TemplateResult, attributes?: TLinkAttributes): TemplateResult => {
	const onClick = (e: Event): void => {
		e.preventDefault();
		revealNamedElement(e.currentTarget as Node, id);
	};
	return html`<a class=${attributes?.linkClass ?? nothing} href=${`#${id}`} title=${attributes?.title ?? nothing} ${labelledAs(attributes?.label)} @click=${onClick}>${content}</a>`;
};

/** A link to an address outside the page's panes: a web address, a served file or another page, which the browser opens in a tab of its
 *  own, so the page the reader reads stays. The elements under the link don't take the click. */
export const externalLinkTpl = (href: string | DirectiveResult, content: string | TemplateResult, attributes?: TLinkAttributes): TemplateResult =>
	html`<a class=${attributes?.linkClass ?? nothing} href=${href} target="_blank" rel="noopener" title=${attributes?.title ?? nothing} data-concern=${attributes?.concern?.concern ?? nothing} data-concern-key=${attributes?.concern?.key ?? nothing} ${labelledAs(attributes?.label)} @click=${(e: Event) => e.stopPropagation()}>${content}</a>`;

/** The markup of a link in a copy, which a document the copy is pasted into follows: an anchor to `href`, or the text alone without one. */
export const copiedLinkMarkup = (href: string | undefined, text: string): TSafeHtml => (href === undefined ? safeMarkup`${text}` : safeMarkup`<a href="${href}">${text}</a>`);

/** The markup of `externalLinkTpl` for a view that writes markup: a link to an address outside the page's panes. */
export const externalLinkMarkup = (href: string, text: string): TSafeHtml => safeMarkup`<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
