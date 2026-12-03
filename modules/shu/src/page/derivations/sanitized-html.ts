/**
 * The sanitizers of the page's HTML (review G6): DOMPurify under each surface's options, which return `TSafeHtml`. They are apart from
 * `safe-html.ts`, so a view that renders the page's own markup doesn't load DOMPurify.
 */
import DOMPurify, { type Config } from "dompurify";
import { markSanitized, type TSafeHtml } from "./safe-html.js";

/** HTML sanitized by DOMPurify under `options`, which remove a script, an event handler and any element or attribute outside
 *  DOMPurify's allowlist and the options' additions. */
export const sanitizedHtml = (dirty: string, options: Config): TSafeHtml => markSanitized(DOMPurify.sanitize(dirty, { ...options, RETURN_TRUSTED_TYPE: false }));

/** The DOMPurify hook that runs once it sanitized an element's attributes. */
const AFTER_ATTRIBUTES = "afterSanitizeAttributes";

/** HTML sanitized as `sanitizedHtml` does, which also drops each `src` and `href` that loads from elsewhere, so an inline body never
 *  requests another address: the stance the body iframe's policy holds. A `data:` address and an anchor (`#`) stay. The hook is
 *  scoped to this call, so another surface's sanitizing is unaffected. */
export function sanitizedInlineHtml(dirty: string, options: Config): TSafeHtml {
	DOMPurify.addHook(AFTER_ATTRIBUTES, (node: Element) => {
		for (const attr of ["src", "href"] as const) {
			const v = node.getAttribute(attr);
			if (v && !v.startsWith("data:") && !v.startsWith("#")) node.removeAttribute(attr);
		}
	});
	try {
		return sanitizedHtml(dirty, options);
	} finally {
		DOMPurify.removeHooks(AFTER_ATTRIBUTES);
	}
}
