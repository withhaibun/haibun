/**
 * A text as the page shows it: HTML escaping and a reference's markup. The markdown renderers and a body's HTML by media
 * type are in `markdown-render.ts`, which the views that render markdown load.
 *
 * A reference follows the typed-link grammar (`@haibun/core/lib/mdld/domains/typed-links.js`), the grammar from which the server derives
 * facts: an href of `#Type` names a persisted type, `#Type:id` an individual of that type, and a text directive
 * (`#Type:id:~:text=[prefix-,]exact[,-suffix]`) a passage inside it, which maps one-to-one onto the Web Annotation
 * TextQuoteSelector the graph persists. A rendered reference is a `<shu-ref>`, which opens its target in a column.
 */
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { IndividualAddressSchema, REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { LINK_TARGET } from "@haibun/core/lib/mdld/domains/typed-links.js";
import type { TLinkLocator } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import { PartSchema } from "@haibun/core/lib/domains/resources.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import * as z from "zod";
import type { TPropertyDefinition } from "./catalog.js";
import { recordSaid } from "./record-said.js";
import { escAttr, safeMarkup, type TSafeHtml } from "./safe-html.js";

export { esc, escAttr };

/** The kind of a reference to a step by its path within the actuality feature the page reads. */
const STEP_PATH_KIND = "seqPath";

/** A kind of reference: the schema of the target it names, read at the boundary where a reference arrives as text, an
 *  element's attributes, an event's detail or a remedy, and its identifier. */
const refKind = <S extends z.ZodType<Record<string, unknown>>>(target: S, identifier: (named: z.infer<S>) => string) => ({ target, identifier });

/** The kinds of reference that open no pane: an element of the text the link is in, which the page scrolls to, an address outside the
 *  store, which the browser opens apart from the page, and a link that opens nothing a reader follows, with why (the mdld area's `LINK_TARGET`). */
const UNPANED = { element: LINK_TARGET.element, external: LINK_TARGET.external, unresolved: LINK_TARGET.unresolved } as const;

/** The kinds of reference a `<shu-ref>` names: a step by its path within the actuality feature the page reads, an individual
 *  (or a part of it), a type, a step by its method, an action, an element of the text, an address outside the store, and a link that opens nothing. */
const REF_KINDS = {
	[STEP_PATH_KIND]: refKind(z.object({ seqPath: z.array(z.number()) }), ({ seqPath }) => seqPath.join(".")),
	[REF_DENOTES.individual]: refKind(IndividualAddressSchema.extend({ selector: PartSchema.optional() }), ({ id }) => id),
	[REF_DENOTES.type]: refKind(z.object({ domain: z.string() }), ({ domain }) => domain),
	step: refKind(z.object({ method: StepMethodSchema, params: z.record(z.string(), z.unknown()).optional() }), ({ method }) => method),
	action: refKind(z.object({ action: ActionSchema }), ({ action }) => action),
	[UNPANED.element]: refKind(z.object({ id: z.string().min(1) }), ({ id }) => id),
	[UNPANED.external]: refKind(z.object({ href: z.string().min(1) }), ({ href }) => href),
	[UNPANED.unresolved]: refKind(z.object({ href: z.string(), reason: z.string().min(1) }), ({ href }) => href),
} as const;
type TRefKind = keyof typeof REF_KINDS;
/** The target a reference of kind `K` names. */
export type TRefTarget<K extends TRefKind> = z.infer<(typeof REF_KINDS)[K]["target"]>;
/** A reference: its kind and the target that kind names. */
export type TRef = { [K in TRefKind]: { kind: K; target: TRefTarget<K> } }[TRefKind];

/** Whether `v` names a kind of reference. */
const isRefKind = (v: string | null | undefined): v is TRefKind => typeof v === "string" && Object.hasOwn(REF_KINDS, v);

/** The reference a kind and a target that arrived as data state, or undefined where the kind isn't a reference's or the target
 *  isn't what the kind names. */
export function refOf(kind: string | null | undefined, target: unknown): TRef | undefined {
	if (!isRefKind(kind)) return undefined;
	const parsed = REF_KINDS[kind].target.safeParse(target);
	return parsed.success ? ({ kind, target: parsed.data } as TRef) : undefined;
}

/** A reference to a record by what it names, which opens a pane: not a step by its path, an element of the text, an address outside the
 *  store or a link that opens nothing. */
export type TNamedRef = Exclude<TRef, { kind: typeof STEP_PATH_KIND | (typeof UNPANED)[keyof typeof UNPANED] }>;

/** The id of the element of the text a reference names, where it names one. */
export const elementOf = (ref: TRef): string | undefined => (ref.kind === UNPANED.element ? ref.target.id : undefined);

/** The address outside the store a reference names, where it names one. */
export const externalOf = (ref: TRef): string | undefined => (ref.kind === UNPANED.external ? ref.target.href : undefined);

/** Why a reference opens nothing, where it is a link that opens nothing a reader follows. */
export const unresolvedOf = (ref: TRef): string | undefined => (ref.kind === UNPANED.unresolved ? ref.target.reason : undefined);

/** The path of the step a reference names, where it names a step by its path. */
export const stepPathOf = (ref: TRef): number[] | undefined => (ref.kind === STEP_PATH_KIND ? ref.target.seqPath : undefined);

/** A reference to the step at `path` within the actuality feature the page reads. */
export const stepPathRef = (path: readonly number[]): TRef => ({ kind: STEP_PATH_KIND, target: { seqPath: [...path] } });

/** The identifier of what a reference names, whole. */
export const refIdentifier = ({ kind, target }: TRef): string => (REF_KINDS[kind].identifier as (named: TRef["target"]) => string)(target);

/** The words a reference reads as where its text isn't given: a record's as `recordSaid` states them, and else the identifier. */
export const refLabel = (ref: TRef): string => (ref.kind === REF_DENOTES.individual ? recordSaid(ref.target) : refIdentifier(ref));

/** Returns a reference's markup. The words are also its child text, so a surface where the element isn't defined shows them; the
 *  defined element's shadow root doesn't have a slot, so they never show twice. */
export function renderRef(ref: TRef, text?: string, inlineImage?: boolean): TSafeHtml {
	const display = text ?? refLabel(ref);
	const target = JSON.stringify(ref.target);
	return inlineImage === true
		? safeMarkup`<shu-ref kind="${ref.kind}" linkTarget="${target}" text="${display}" inline-image="true">${display}</shu-ref>`
		: safeMarkup`<shu-ref kind="${ref.kind}" linkTarget="${target}" text="${display}">${display}</shu-ref>`;
}

/** What a text's references read from the catalog: whether a name is a persisted type, the record a path names, and what the ontology
 *  declares of a relation. A page holds one context. */
export type TRefContext = TLinkLocator & { propertyDefinition: (rel: string) => TPropertyDefinition | undefined };

/** Returns the text of a parsed element or fragment, whose text the DOM states. */
export function textOf(node: Node): string {
	const text = node.textContent;
	if (text === null) throw new Error(`a parsed ${node.nodeName} doesn't state its text`);
	return text;
}

/** The reading style of a record's body text, in the page's reading font at its large size. A body the page renders, an HTML body's
 *  frame and the inline annotated view use it, so the annotation gutter doesn't change how the text reads. */
export const BODY_READING_STYLE = "font-family: var(--shu-font-reading); font-size: var(--shu-font-lg); line-height: 1.5;";
