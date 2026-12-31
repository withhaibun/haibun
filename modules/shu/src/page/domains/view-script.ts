/**
 * How the page imports the script of a view a concern declares. A concern names `ui.js` as a path relative to the page's
 * own bundle, but the loaders that run the import are split into chunks below the page's folder, so a bare name reaches the
 * chunk's folder rather than the page's. The page's entry records its own bundle URL here, so a bare name is resolved beside
 * the page bundle, under whatever prefix serves the page.
 */
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";

/** The refusal of a page whose bundle a site didn't serve where it serves every page's. */
export const notServedBundleRefusal = (at: string | undefined): string =>
	`the page's bundle was loaded from ${at === undefined ? "no recorded address" : at}, and a site serves it at ${PAGE_BUNDLE_JS} below its prefix, from which the page reads where to call the site`;

/** The page's own bundle URL, set by the page's entry before it loads a view. */
let pageBundleUrl: string | undefined;

/** Records the page bundle's URL, so a bare view name resolves beside it. */
export function setPageBundleUrl(url: string): void {
	pageBundleUrl = url;
}

/** The address from which the page imports a view's script `ref`. A ref the concern already addresses (a path below the
 *  page's folder (`./`), an absolute path (`/`), or a URL with a scheme) is imported as it stands. A bare name (without a
 *  scheme or path prefix) and a path leading up (`../`) name a bundle beside or above the page's own bundle, so they resolve
 *  against the page bundle's folder, under whatever prefix serves the page. A report's inlined bundle records the report's own
 *  URL, so such a ref resolves beside the report. Where the entry hasn't recorded its URL, that ref is returned as it stands. */
export function resolveViewScript(ref: string): string {
	if (/^[a-z][a-z\d+\-.]*:/i.test(ref) || ref.startsWith("/") || ref.startsWith("./")) return ref;
	return pageBundleUrl ? new URL(ref, pageBundleUrl).href : ref;
}

/** The refusal of a view's script that is at another origin than the page's, which names the script, its origin and the page's. */
export const viewScriptOriginRefusal = (ref: string, at: string, origin: string): string =>
	`the view script ${ref} is at ${at}, and a page imports a view's script from its own origin, ${origin}. Serve the script from this site.`;

/** The address from which the page at `page` imports a view's script `ref`, as `resolveViewScript` resolves it, refused where it is
 *  on another origin (review C17). The page's policy lets a script it trusts import from any origin, so a concern that named a script
 *  elsewhere, or a `data:` address, would run code the site doesn't serve. */
export function viewScriptAt(ref: string, page: string): string {
	const at = new URL(resolveViewScript(ref), page);
	const { origin } = new URL(page);
	if (at.origin !== origin) throw new Error(viewScriptOriginRefusal(ref, at.origin, origin));
	return at.href;
}

/** The address of an asset the page serves beside its own bundle, such as the label font. `ref` is a path relative to the page
 *  bundle (e.g. `../shu-label-font.woff`), so it carries whatever prefix serves the page, as `resolveViewScript` does. Throws
 *  where the entry hasn't recorded the bundle URL: such a page carries its assets rather than reading them from a server. */
export function resolvePageAsset(ref: string): string {
	if (pageBundleUrl === undefined) throw new Error("the page records its own bundle URL before it reads an asset beside it");
	return new URL(ref, pageBundleUrl).href;
}

/** Returns the path prefix the site's routes are served under, from the page bundle's own address: empty where the site serves the page's
 *  assets at its origin, and a reverse proxy's prefix where the page is addressed under it. Every page a site serves loads the one bundle, so
 *  the prefix is the same at each address a page is served at. Throws where the bundle's address isn't one a site serves it at. */
export function servedUnder(): string {
	const under = servedAt();
	if (under === undefined) throw new Error(notServedBundleRefusal(pageBundleUrl === undefined ? undefined : new URL(pageBundleUrl).pathname));
	return under;
}

/** Returns the prefix `servedUnder` returns, or undefined for a page that no site serves, such as a saved report. */
export function servedAt(): string | undefined {
	const at = pageBundleUrl === undefined ? undefined : new URL(pageBundleUrl).pathname;
	return at?.endsWith(PAGE_BUNDLE_JS) === true ? at.slice(0, -PAGE_BUNDLE_JS.length) : undefined;
}
