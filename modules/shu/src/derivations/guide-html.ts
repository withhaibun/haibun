/** The guide as a page of its own, which runs no script and loads nothing, so a person who has no access yet can read it. */
import { createHash } from "node:crypto";
import { HEADING_ANCHOR_ATTRIBUTE, markdownOf } from "@haibun/core/lib/domains/markdown-parser.js";
import { GUIDE_TITLE } from "../domains/guide.js";
import { guideText, type TDeedAddresses } from "./guide-text.js";

const STYLE =
	":root { color-scheme: light dark; } body { max-width: 42rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.6 system-ui, sans-serif; } h3 { margin-bottom: 0; } h3 + p { margin-top: 0; } h3:target { background: Mark; color: MarkText; }";
/** What the guide's page may load: its own style, and nothing else. */
export const GUIDE_POLICY = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

/** Returns the guide's page. A heading's anchor is its element's id there, which the page's address names without a script. */
export function guideHtml(deeds: TDeedAddresses): string {
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${GUIDE_TITLE}</title><style>${STYLE}</style></head>
<body><main><h1>${GUIDE_TITLE}</h1>
${markdownOf("answer").render(guideText(deeds)).replaceAll(` ${HEADING_ANCHOR_ATTRIBUTE}="`, ' id="')}</main></body></html>
`;
}
