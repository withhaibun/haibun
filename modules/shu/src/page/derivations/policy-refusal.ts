/** States what one of the page's Content-Security-Policies refused: a script, by the policy of the scripts that run (`scriptSources`), or a request to
 *  another origin, by the policy of what a page reaches (core's `page-reach.ts`). States what was refused, under which directive, and where. */
import { PAGE_ORIGINS_OPTION } from "@haibun/core/lib/domains/page-reach.js";
import type { TPolicyRefusal } from "../ports.js";

/** What a page runs and reaches, as a refusal states it. */
export const WHAT_A_PAGE_MAY = `a page runs the script shu serves with it, and each script that script loads from this site, as a component a concern declares by its ui.js; an inline script, an event handler attribute and a script added other than by loading it don't run. A page reads from this site and from the origins ${PAGE_ORIGINS_OPTION} states`;

/** What the browser reports as refused other than by its address, by the keyword it reports. */
const REFUSED_KEYWORDS = new Map([
	["inline", "an inline script or event handler attribute"],
	["eval", "code built from text"],
	["wasm-eval", "WebAssembly"],
]);

/** The failure a refusal reports: what was refused, under which directive, and where. */
export function refusal({ blockedURI, effectiveDirective, sourceFile, lineNumber }: TPolicyRefusal): string {
	const named = effectiveDirective.startsWith("script-src") ? "the script at" : "the request to";
	const refused = REFUSED_KEYWORDS.get(blockedURI) ?? `${named} ${blockedURI}`;
	return `the page's Content-Security-Policy (${effectiveDirective}) refused ${refused}${sourceFile ? ` in ${sourceFile}:${lineNumber}` : ""}`;
}
