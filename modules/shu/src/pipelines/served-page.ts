/**
 * The page a server serves: its hydration, the script that loads its bundle, and the policy that runs only that script, which it names by
 * its hash, and the modules it loads. The page holds nothing of who asks for it, so a shared cache can keep it.
 */
import { createHash, randomBytes } from "node:crypto";
import type { TPageBuild, TServedHydration } from "../domains/hydration.js";
import type { TServedContent } from "../domains/served-content.js";
import { buildSpaHtml, pageLoader, type TLoads } from "../derivations/page-html.js";
import { openInAppHtml } from "../derivations/record-list.js";
import { pagePolicy } from "../derivations/content-security-policy.js";
import type { TBundleFile } from "../ports.js";
import { BUNDLE_NAMES, bundleFileName } from "../domains/bundle-files.js";
import { FALLBACK_FONT, labelFontFallback } from "../derivations/label-font-fallback.js";

/** How many random bytes a page's script nonce holds: 128 bits, as CSP3 requires of a nonce. */
const SCRIPT_NONCE_BYTES = 16;

/** A script nonce: a value the policy of a report names, and each script the report runs states, new for each document. */
export const scriptNonce = (): string => randomBytes(SCRIPT_NONCE_BYTES).toString("base64");

/** The build the served page's code is from: this module's version, and when its bundle was written. A deployment that
 *  serves a page older than its source recognizes it by this. */
export const servedBuild = (bundles: TBundleFile, version: string): TPageBuild => ({ version, builtAt: bundles.pageBuiltAt(bundleFileName(BUNDLE_NAMES.page)) });

/** Returns the path from the address of the request for `url` to the root the server's routes stand under: one level up for each segment after
 *  the first. An address below that root by a proxy's prefix reaches the same root. */
export const rootFrom = (url: string): string => "../".repeat(Math.max(0, new URL(url).pathname.split("/").length - 2));

/** The page served to the request for `url`, with `content` in its main element, which links the app where the address names what the page opens, and the Content-Security-Policy its response carries. */
export function servedPage(url: string, hydration: TServedHydration, content: TServedContent): { html: string; policy: string } {
	const { named } = hydration;
	const loads: TLoads = named === undefined ? "opened" : "keyed";
	const html = named === undefined ? content.html : `${content.html}${openInAppHtml(`${named.root}${named.hash}`)}`;
	const root = rootFrom(url);
	const loader = `sha256-${createHash("sha256").update(pageLoader(root, loads)).digest("base64")}`;
	return { html: buildSpaHtml(hydration, { root, content: { ...content, html }, loads }), policy: pagePolicy(hydration.settings.embedderOrigin, loader) };
}

/** The response to a request of troika's lookup of fallback label fonts at `path`, below the fallback address: an index or
 *  a fallback font's metadata as JSON, the label font or the math font as a fallback font's file, or undefined for another path. */
export function labelFontResponse(bundles: TBundleFile, path: string): { json: unknown } | { font: ArrayBuffer } | undefined {
	const answer = labelFontFallback(path, bundles.labelFontRanges());
	if (answer === undefined) return undefined;
	if (answer.kind === "json") return { json: answer.body };
	return { font: answer.font === FALLBACK_FONT.math ? bundles.mathFont() : bundles.labelFont() };
}
