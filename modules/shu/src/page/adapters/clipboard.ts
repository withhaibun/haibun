/**
 * The page's clipboard. The asynchronous Clipboard API is absent or refused in a page outside a secure context, such as a
 * report opened from `file://`, and there the adapter copies the text through `execCommand("copy")` on a hidden text area. A copy that
 * states HTML writes it beside its text, so a document it is pasted into keeps its links.
 */
import type { TClipboard } from "../ports.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";

/** Returns the clipboard of `page`. */
export function browserClipboard(page: Window): TClipboard {
	return {
		copy: async ({ text, html }) => {
			// The declaration of `navigator.clipboard` doesn't state that a page outside a secure context lacks it.
			const clipboard = "clipboard" in page.navigator ? page.navigator.clipboard : undefined;
			if (html !== undefined && clipboard !== undefined && typeof ClipboardItem === "function") {
				try {
					const item = new ClipboardItem({ [MEDIA_TYPE.plain]: new Blob([text], { type: MEDIA_TYPE.plain }), [MEDIA_TYPE.html]: new Blob([html], { type: MEDIA_TYPE.html }) });
					await clipboard.write([item]);
					return true;
				} catch {
					// A page that refuses a write of HTML copies its text below.
				}
			}
			if (clipboard !== undefined) {
				try {
					await clipboard.writeText(text);
					return true;
				} catch {
					// A page outside a secure context refuses the API, and copies through the text area below.
				}
			}
			const area = page.document.createElement("textarea");
			area.value = text;
			area.style.position = "fixed";
			area.style.opacity = "0";
			page.document.body.appendChild(area);
			area.select();
			try {
				return page.document.execCommand("copy");
			} finally {
				area.remove();
			}
		},
	};
}
