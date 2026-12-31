/** The guide as a page of its own, which runs no script and loads nothing, so a person who has no access yet can read it. Each phrase it explains is defined at the address its links name. */
import { createHash } from "node:crypto";
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { GUIDE, GUIDE_TITLE, PHRASE, type TGuideSection, type TPhrase } from "../domains/guide.js";

const STYLE =
	":root { color-scheme: light dark; } body { max-width: 42rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.6 system-ui, sans-serif; } p { padding: 0.25rem 0.5rem; } p:target { background: Mark; color: MarkText; } dfn { font-style: normal; font-weight: 600; } small { opacity: 0.75; }";
/** What the guide's page may load: its own style, and nothing else. */
export const GUIDE_POLICY = `default-src 'none'; style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

/** Returns the link to a standard term, by its compact IRI. Throws for a prefix no vocabulary binds. */
function termHtml(term: string): string {
	const [prefix = "", name = ""] = term.split(":");
	const namespace = (NAMESPACE as Readonly<Record<string, string>>)[prefix];
	if (namespace === undefined) throw new Error(`the guide names ${term}, and no vocabulary is bound to ${prefix}`);
	return ` <small>(<a href="${esc(`${namespace}${name}`)}">${esc(term)}</a>)</small>`;
}
const phraseHtml = ({ key, more }: TGuideSection["phrases"][number]): string => {
	const { said, means, term }: TPhrase = PHRASE[key];
	return `<p id="${key}"><dfn>${esc(said)}</dfn>${term === undefined ? "" : termHtml(term)}<br>${esc(more === undefined ? means : `${means} ${more}`)}</p>`;
};

/** Returns the guide's page. */
export function guideHtml(): string {
	const sections = GUIDE.map(({ heading, phrases }) => `<section>\n<h2>${esc(heading)}</h2>\n${phrases.map(phraseHtml).join("\n")}\n</section>`);
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${GUIDE_TITLE}</title><style>${STYLE}</style></head>
<body><main><h1>${GUIDE_TITLE}</h1>
${sections.join("\n")}
</main></body></html>
`;
}
