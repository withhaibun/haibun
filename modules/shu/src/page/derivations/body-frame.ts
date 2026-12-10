/**
 * The frame that shows a foreign HTML document a record holds, such as an email's original message, as a `data:` address. The page
 * renders every other body itself (`markdown-render.ts`), so only a document whose scripts and styles aren't the page's is framed. The
 * frame's sandbox blocks its scripts, and its links open in the top frame, resolved against the page.
 */
import { BODY_READING_STYLE, escAttr } from "./markdown.js";
import { FONT_PX, FONT_STACK } from "../../domains/typography.js";

/** The type tokens the body's reading style reads, which the frame states since the page's tokens don't reach its document. */
const FRAME_TOKENS = `:root{--shu-font-reading:${FONT_STACK.reading};--shu-font-lg:${FONT_PX.lg}px;}`;

/** Encodes a UTF-8 text as base64, a byte at a time, so a long document doesn't exceed the call stack. */
function utf8ToBase64(text: string): string {
	let binary = "";
	for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
	return btoa(binary);
}

/** Returns the document of an HTML body, with links resolved against the page at `pageUrl` and sent to the top frame. */
export function buildBodyIframeDoc(html: string, pageUrl: string | undefined): string {
	// In a data: document a `#` link resolves against the data: URL and doesn't navigate; the base roots links in the app,
	// and target=_top sends them to the top frame, which the frame's sandbox permits for a reader's navigation.
	const base = pageUrl === undefined ? "" : `<base href="${escAttr(pageUrl)}" target="_top">`;
	return `<!DOCTYPE html><html><head><meta charset="utf-8">${base}<style>${FRAME_TOKENS}body{${BODY_READING_STYLE}margin:8px;color:CanvasText;}</style></head><body>${html}</body></html>`;
}

/** Returns the `data:` address the frame of an HTML body loads. */
export const bodyFrameSource = (html: string, pageUrl: string | undefined): string => `data:text/html;base64,${utf8ToBase64(buildBodyIframeDoc(html, pageUrl))}`;
