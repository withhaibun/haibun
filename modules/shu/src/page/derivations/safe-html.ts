/**
 * HTML the page renders as markup (review G6, U3). One branded type, `TSafeHtml`, holds it, and only the functions here and the
 * sanitizer of `sanitized-html.ts` return it: markup whose every value is escaped or is itself safe, a style sheet and a JSON script the
 * page's own code states, and custom elements by validated names. Each sink takes a `TSafeHtml`: `safeHTML` in a template and `setSafeHtml` on an element, so
 * HTML that didn't pass one of these functions doesn't reach the page as markup. `parsedHtml` reads markup into an inert template,
 * which doesn't run a script.
 */
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { isCustomElementName } from "@haibun/core/lib/domains/domain-definition.js";
import { scriptJson } from "../../derivations/script-json.js";

declare const SAFE_HTML: unique symbol;
/** HTML that one of this module's functions made: sanitized, escaped, or the page's own. */
export type TSafeHtml = string & { readonly [SAFE_HTML]: true };

/** The one place a string becomes `TSafeHtml`, which each function here calls once it made the markup safe. */
const branded = (html: string): TSafeHtml => html as TSafeHtml;

/** Escapes a text for an HTML attribute value or an element's text. */
export const escAttr = (s: string): string => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The empty markup, which a surface renders where it shows an empty place. */
export const NO_HTML: TSafeHtml = branded("");

/** HTML the sanitizer made, which `sanitized-html.ts` alone states, so the page's main bundle holds this module without DOMPurify. */
export const markSanitized = (sanitized: string): TSafeHtml => branded(sanitized);

/** Whether a value is markup one of this module's functions made, rather than text to escape. A `TSafeHtml` is a string at run
 *  time, so markup states its safe parts through `safeHtml`'s marker. */
type TPart = string | number | SafeMarkup;
/** A safe part of markup, which `safeMarkup` inserts as it stands. */
class SafeMarkup {
	constructor(readonly html: TSafeHtml) {}
}
/** Marks safe HTML as a part `safeMarkup` inserts as it stands. */
export const asMarkup = (html: TSafeHtml): SafeMarkup => new SafeMarkup(html);

/** Markup from a template the page's code writes, each value escaped, apart from a part `asMarkup` marks. A value can't name an
 *  element or an attribute, since it is escaped as text. */
export const safeMarkup = (strings: TemplateStringsArray, ...values: readonly TPart[]): TSafeHtml =>
	branded(
		strings.reduce((made, piece, at) => {
			const value = values[at - 1];
			return `${made}${value instanceof SafeMarkup ? value.html : escAttr(String(value))}${piece}`;
		}),
	);

/** The message for a name that isn't an element's or an attribute's: it is lower case, with letters, digits and hyphens. */
export const markupNameRefusal = (name: string): string => `${name} isn't an element's or an attribute's name, which is lower case, with letters, digits and hyphens`;

/** The message for names that aren't custom elements' names: an extension's tag is lower case, with a hyphen. */
export const customElementNameRefusal = (names: readonly string[]): string =>
	`${names.join(", ")} isn't a custom element's name, which an extension's tag is: lower case, with a hyphen`;

/** An element's or an attribute's name the page's code states, as markup, which `safeMarkup` would otherwise escape as text. Throws
 *  where it isn't a name: a lower-case letter first, then letters, digits and hyphens. */
export function markupName(name: string): TSafeHtml {
	if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(markupNameRefusal(name));
	return branded(name);
}

/** Safe HTML parts joined, as a list's items are. */
export const joinedHtml = (parts: readonly TSafeHtml[]): TSafeHtml => branded(parts.join(""));

/** A style element of a style sheet the page's code states. A sheet can't end its element, since `</` is escaped. */
export const styleHtml = (css: string): TSafeHtml => branded(`<style>${css.replaceAll("</", "<\\/")}</style>`);

/** A script element that carries `value` as JSON of `mediaType`, which the page reads and doesn't run. The JSON can't end its
 *  element, since `<` is escaped. */
export const jsonScriptHtml = (mediaType: string, value: unknown): TSafeHtml => branded(`<script type="${escAttr(mediaType)}">${scriptJson(JSON.stringify(value))}</script>`);

/** An empty element of each custom element `tags` names, as a slot shows its extensions. Throws where a name isn't a custom
 *  element's, since a name stands in the markup as it is. */
export function customElementsHtml(tags: readonly string[]): TSafeHtml {
	const refused = tags.filter((tag) => !isCustomElementName(tag));
	if (refused.length > 0) throw new Error(customElementNameRefusal(refused));
	return branded(tags.map((tag) => `<${tag}></${tag}>`).join(""));
}

/** The markup of `element`, whose content came from safe HTML and the page's own DOM calls. */
export const elementHtml = (element: Element): TSafeHtml => branded(element.outerHTML);

/** Renders safe HTML in a Lit template. */
export const safeHTML = (html: TSafeHtml) => unsafeHTML(html);

/** Sets `element`'s content to safe HTML. */
export const setSafeHtml = (element: Element, html: TSafeHtml): void => {
	element.innerHTML = html;
};

/** Reads markup into an inert template, which doesn't run a script or load an address, so a caller reads its elements. */
export function parsedHtml(html: string): HTMLTemplateElement {
	const template = document.createElement("template");
	template.innerHTML = html;
	return template;
}
