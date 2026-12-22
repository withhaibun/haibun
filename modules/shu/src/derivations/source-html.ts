/**
 * A source file as plain HTML, which the server writes into the page it serves at the file's address: each line under the id its address's
 * fragment names, so a browser shows the line a link names before, or without, the page's scripts.
 */
import { esc } from "@haibun/core/lib/domains/document-content.js";
import type { TSourceFile } from "@haibun/core/lib/domains/source-link.js";
import { SERVED_RECORD_ID } from "../domains/elements.js";

/** Returns the source file with its lines. */
export function sourceHtml({ package: pkg, path, text }: TSourceFile): string {
	const lines = text.split("\n").map((line, at) => `<span id="L${at + 1}">${esc(line)}</span>`);
	return `<article id="${SERVED_RECORD_ID}">
<h1>${esc(path)}</h1>
<p>A source file of the package ${esc(pkg)}.</p>
<pre>${lines.join("\n")}</pre>
</article>`;
}
