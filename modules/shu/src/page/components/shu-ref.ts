/**
 * The lit templates of a reference: every panel that shows a structured identifier (seqPath, entity id, domain key, step,
 * action) renders it through these, so the link vocabulary stays consistent. They write `<shu-ref>` markup, the element
 * `shu-ref-element.ts` defines, and are free of it, so a module that renders a reference imports in any context.
 */
import type { TPageConcern } from "../../domains/concern-targets.js";
import { html, nothing, type TemplateResult } from "lit";
import { expandedIri } from "@haibun/core/lib/domains/vocabularies.js";
import { calledParts, factSeqPath } from "@haibun/core/lib/seq-path.js";
import { DENOTES, REF_DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { persistedTypeOf } from "../controllers/registry-controller.js";
import { edgeRecordType, fieldMediaOf, getPropertyDefinition, nameMediaOf } from "../controllers/catalog-controller.js";
import { stepMethodName, type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import type { TAction } from "@haibun/core/lib/domains/actions.js";
import { FEATURE_WAYPOINTS_LABEL } from "@haibun/core/lib/actuality/domains/feature-waypoints.js";
import type { TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { isServedSource, sourceLinkSaid, type TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { CHECK_YES } from "@haibun/core/lib/domains/protocol.js";
import { refLabel, renderRef, stepPathRef, type TRef } from "../derivations/markdown.js";
import { whyOfPathTpl } from "./why.js";
import "./shu-ref-element.js";
import { markdownTpl } from "./shu-markdown.js";
import { externalLinkTpl, linkTpl } from "./ref-navigation.js";
import { paneHref, sourcePane } from "../derivations/pane-kinds.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { safeMarkup, type TSafeHtml } from "../derivations/safe-html.js";

/**
 * The lit form of the same reference, for a view that renders a template rather than a string of markup: one place
 * determines what a reference is made of, so a panel writing `<shu-ref>` by hand cannot drift from what `renderRef`
 * writes. The display text is also child text, as in the string form, so a surface where the element is undefined
 * shows the text rather than an empty element.
 */
export const refTpl = (ref: TRef, text?: string | TemplateResult, concern?: TPageConcern, inlineImage?: boolean): TemplateResult => {
	const display = text ?? refLabel(ref);
	const stated = typeof display === "string" ? display : refLabel(ref);
	return html`<shu-ref
		data-concern=${concern?.concern ?? nothing}
		data-concern-key=${concern?.key ?? nothing}
		kind=${ref.kind}
		linkTarget=${JSON.stringify(ref.target)}
		text=${stated}
		?inline-image=${inlineImage === true}>${display}</shu-ref>`;
};

/** A name, as a surface shows it: its markdown rendered inline where its declaration states that media, and its text otherwise. */
export const nameTpl = (name: string, media: string | undefined): TemplateResult | string => (media === MEDIA_TYPE.markdown ? markdownTpl(name) : name);

/** A pane's title: its label, rendered through <shu-markdown> where the pane's type declares its name markdown. */
export const paneTitleTpl = (label: string, columnType: string): TemplateResult | string => nameTpl(label, nameMediaOf(columnType));

/** A type, as a link to its pane: its label stays text, as a type's label is not a name that holds markdown. */
export const typeRef = (label: string, concern?: TPageConcern): TemplateResult => refTpl({ kind: REF_DENOTES.type, target: { domain: label } }, label, concern);

/** A count, stated in words with its unit (`statedRecords`), as a link to what it counts. */
export const countRef = (stated: string, href: string, concern?: TPageConcern): TemplateResult =>
	html`<a class="count" href=${href} data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing}>${stated}</a>`;

/** A record, by its address, as a link to its view. */
export const recordRef = (address: TIndividualAddress, text?: string, concern?: TPageConcern): TemplateResult =>
	refTpl({ kind: REF_DENOTES.individual, target: address }, text ?? address.id, concern);

/** A feature, by its path, as a link to the record of the waypoints it reaches, which names its file. */
export const featureRef = (path: string, concern?: TPageConcern): TemplateResult => recordRef({ persistedAs: FEATURE_WAYPOINTS_LABEL, id: path }, path, concern);

/** A record that carries bytes (`fileCallOf` names the call), as the page shows it: its view's link, and the image its bytes are, read by
 *  the file's own access rules through the one reference component (`renderRef`'s `inlineImage`). */
export const fileRef = (address: TIndividualAddress, text?: string, concern?: TPageConcern): TemplateResult =>
	refTpl({ kind: REF_DENOTES.individual, target: address }, text ?? address.id, concern, true);

/** What a field of `label` holds: a link to the record it names where the type declares the field an edge, its markdown rendered
 *  inline where the type declares the field's media markdown, and its text otherwise. */
export const fieldRef = (label: string, field: string, value: string, concern?: TPageConcern): TemplateResult | string => {
	const persistedAs = edgeRecordType(label, field);
	if (persistedAs) return recordRef({ persistedAs, id: value }, value, concern);
	return fieldMediaOf(label, field) === MEDIA_TYPE.markdown ? markdownTpl(value) : value;
};

/** An instance's origin as a link to it: an address the browser opens, not a record a pane shows, so the elements under
 *  the link don't take the click. */
export const originLink = (origin: string, concern?: TPageConcern): TemplateResult =>
	html`<a href=${origin} target="_blank" rel="noopener" data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing} @click=${(e: Event) => e.stopPropagation()}>${origin}</a>`;

/** A vocabulary term, by its compact IRI, as a link to the IRI it stands for, where its vocabulary defines the term. */
export const termRef = (compact: string, concern?: TPageConcern): TemplateResult =>
	html`<a class="term" href=${termIri(compact)} target="_blank" rel="noopener" data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing} @click=${(e: Event) => e.stopPropagation()}>${compact}</a>`;

/** The IRI the compact IRI `compact` stands for, which a namespace the vocabularies bind holds. */
function termIri(compact: string): string {
	const iri = expandedIri(compact);
	if (iri === undefined) throw new Error(`${compact} isn't a term of a vocabulary whose namespace is bound, so it links no IRI`);
	return iri;
}

/** A declaration's source, which opens in a pane where the instance serves it and in a tab of its own under another address, named `said`, or by its package, path and line where `said` is undefined, which its tooltip states either way. */
export const sourceRef = (source: TSourceLink, concern?: TPageConcern, said?: string): TemplateResult =>
	isServedSource(source)
		? linkTpl(paneHref(sourcePane(source)), said ?? sourceLinkSaid(source), { concern, title: sourceLinkSaid(source) })
		: externalLinkTpl(source.href, said ?? sourceLinkSaid(source), { concern, title: sourceLinkSaid(source) });

/** A domain, by its key, as a link to its view: the view of the type it persists as, or of the domain itself. */
export const domainRef = (key: TDomainKey, concern?: TPageConcern): TemplateResult => refTpl({ kind: REF_DENOTES.type, target: { domain: persistedTypeOf(key) } }, key, concern);

/** A declared vocabulary relation, linked to its IRI. */
export const relationRef = (relation: string, concern?: TPageConcern): TemplateResult => {
	const definition = getPropertyDefinition(relation);
	if (definition === undefined) throw new Error(`the catalog doesn't declare the vocabulary relation ${relation}`);
	return html`<a href=${definition.iri} target="_blank" rel="noopener" data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing}>${definition.label ?? relation}</a>`;
};

/** A step, by its method, as a link to the step as actuality declares it. */
export const stepRef = (method: TStepMethod, text?: string, concern?: TPageConcern): TemplateResult => refTpl({ kind: "step", target: { method } }, text ?? method, concern);

/** An action a caller holds or a step requires, as a link to what it allows. */
export const actionRef = (action: TAction, concern?: TPageConcern): TemplateResult => refTpl({ kind: "action", target: { action } }, action, concern);

/** What a step's record names it called, as a link to that step. */
export const calledRef = (called: string): TemplateResult => {
	const { stepperName, actionName } = calledParts(called);
	return stepRef(stepMethodName(stepperName, actionName), called);
};

/** The link to what a context pattern names: its individual, or its type. */
export const patternRef = (pattern: TContextPattern): TemplateResult =>
	pattern.kind === DENOTES.individual ? recordRef({ persistedAs: pattern.persistedAs, id: pattern.id }) : typeRef(pattern.persistedAs);

/**
 * Convenience wrappers: each panel typically calls just one or two of these.
 */
const refSeqPath = (path: number[], text?: string): TSafeHtml => renderRef(stepPathRef(path), text);

/** A reference to the step at `path` within the actuality feature the page reads. */
export const stepPathTpl = (path: readonly number[], text: string, concern?: TPageConcern): TemplateResult => refTpl(stepPathRef(path), text, concern);

export const refDomain = (domain: string, text?: string): TSafeHtml => renderRef({ kind: REF_DENOTES.type, target: { domain } }, text);

/** A fact's id as a link to the step that produced it: a fact's id is that step's seqPath, and for one field of its
 *  product, the field. Any other id is text. */
export const factIdRef = (id: string): TSafeHtml => {
	const seqPath = factSeqPath(id);
	return seqPath ? refSeqPath(seqPath, id) : safeMarkup`<code>${id}</code>`;
};

/** A step completed successfully: formatted with `CHECK_YES` (the green check), its statement linked to its definition
 *  where its method is given, and a why link where its path is given. Supports linking per hypermedia design without dead ends. */
export const passedStatementTpl = (statement: string, opts?: { method?: TStepMethod | string; path?: readonly number[] }): TemplateResult =>
	html`<span class="passed-step">${CHECK_YES} ${opts?.method ? stepRef(opts.method as TStepMethod, statement) : statement}</span>${opts?.path ? whyOfPathTpl(opts.path) : nothing}`;
