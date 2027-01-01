/**
 * The documents shu serves: the page a server serves, which loads its bundle, and the standalone report that carries its
 * bundle and hydration as a payload.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import { POLICY_HEADER, REFERRER_POLICY, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import { SHU_CONCERNS } from "../domains/concern-targets.js";
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { CODE_UNLOADED_SAID, DOCUMENTS_ID, HYDRATION_ID, MAIN_ID, OPENING_ID, OPENING_SAID, PAGE_KEY_DB } from "../domains/elements.js";
import { FONT_STACK } from "../domains/typography.js";
import type { TServedContent } from "../domains/served-content.js";
import { READING_STYLE } from "./reading-style.js";
import type { TServedHydration } from "../domains/hydration.js";
import { PAGE_BUNDLE_JS_RELATIVE } from "../domains/serving.js";
import { nonceSource, scriptSources } from "./content-security-policy.js";
import { scriptJson } from "./script-json.js";

/** The document around the page's scripts: the app's mount point, into which the bundle renders, with the content that a reader reads until then. `heldTo` is the markup that holds the document to what it may reach, where no response's headers do. */
function spaDocument({ title, html }: TServedContent, scriptsHtml: string, heldTo = ""): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">${heldTo}
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title === undefined ? "" : `${esc(title)} · `}Haibun</title>
  <style>
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; overflow: hidden; }
    /* The reader's own fonts, through the page's type tokens: an app over confidential records doesn't call a font service,
       and a page served here renders the same without a network at all. */
    body { font-family: var(--shu-font-reading, ${FONT_STACK.reading}); }
    #${OPENING_ID} { padding: 1rem; }
    code, pre, table, td, th { font-family: var(--shu-font-family); }
    main > article, main > p { ${READING_STYLE} }
    article dt { font-weight: bold; } article dd { margin: 0 0 0.5rem; overflow-wrap: anywhere; } article pre { overflow-x: auto; }
  </style>
</head>
<body>
  <div data-concern="${SHU_CONCERNS["page-root"]}" style="height:100%;">
    <span data-concern="${SHU_CONCERNS.header}" style="position:absolute;width:1px;height:1px;overflow:hidden;">&nbsp;</span>
    <main id="${MAIN_ID}" data-concern="${SHU_CONCERNS.main}" style="height:100%;overflow:auto;">
${html}
    </main>
  </div>
${scriptsHtml}
</body>
</html>`;
}

/** When a served page loads its bundle: as it opens, or, at the address of what it states itself, only in a browser that keeps the page's key (`PAGE_KEY_DB`), as one that opened the app does. */
export type TLoads = "opened" | "keyed";

/** The script of a served page, which loads the page's bundle. `root` is the path from the page's address to the root the server's assets stand under. */
// C-DECISION: the script adds an element that loads the bundle. A policy that allows the script by its hash allows the scripts it adds (`'strict-dynamic'`), and not a module that it imports.
// C-DECISION: the script states that the page opens, since nothing of the page's code can until it has arrived, and since a browser that runs no script opens no page.
// C-DECISION: a page that opens the app states that it opens in place of its links, which are for a browser that runs no script. A page that states a record keeps the record until the app replaces it.
// C-DECISION: a page at the address of a record states the record, so a browser without a key reads it there and requests nothing else of the instance, and links the app. A browser that keeps a key may
// read more than the page states, and a cache holds one page for both.
export function pageLoader(root: string, loads: TLoads): string {
	const states = `const opens = Object.assign(document.createElement("div"), { id: "${OPENING_ID}", textContent: "${OPENING_SAID}" }); document.getElementById("${MAIN_ID}").${loads === "opened" ? "replaceChildren" : "prepend"}(opens)`;
	const requests = `document.head.append(Object.assign(document.createElement("script"), { type: "module", src: "${root}${PAGE_BUNDLE_JS_RELATIVE}", onerror: () => { opens.textContent = "${CODE_UNLOADED_SAID}"; } }))`;
	const load = `(() => { ${states}; ${requests}; })()`;
	return loads === "opened" ? `${load};` : `globalThis.indexedDB?.databases().then((kept) => kept.some(({ name }) => name === "${PAGE_KEY_DB}") && ${load});`;
}

/** The page a server serves: its hydration element, and the script that loads its bundle. `root` is the path from the page's address to the root the server's assets stand under. Each response of an
 *  address has one text, whoever asks. */
export function buildSpaHtml(
	hydration: TServedHydration,
	{ root = "", content = { html: "" }, loads = "opened" }: { root?: string; content?: TServedContent; loads?: TLoads } = {},
): string {
	const scripts = `  <script type="${MEDIA_TYPE.json}" id="${HYDRATION_ID}">${scriptJson(JSON.stringify(hydration))}</script>\n\n  <script>${pageLoader(root, loads)}</script>`;
	return spaDocument(content, scripts);
}

/**
 * The standalone report: a `{bundle, hydration, documents}` payload and a loader that adds the hydration element the bundle reads, the
 * element holding each shared document under its address, and then the bundle, which starts the page (`entries/shu-app.ts`). The bundle is
 * an ES module, as the served page's is, and reads the report's own URL as `import.meta.url`. A gzipped payload is in base64, which keeps
 * a shared file small and doesn't need `<` escaped; its caller gzips it off the event loop. A plain payload is JSON with `<` escaped, so a
 * reader audits its redacted text in the file, as the check of obscured secrets does. The payload's element states the file name of the
 * bundle it holds, `inlined`, so a browser that opens the report reads it as loaded. The report states its own policies, since a file has no
 * response to state them: the scripts that run are the loader and the bundle, by `nonce`, and it reaches no other origin.
 */
export function buildReportHtml(payload: { gzipped: string } | { plain: string }, inlined: string, nonce: string): string {
	const policies = [scriptSources(nonceSource(nonce)), reachPolicy([])].map((policy) => `\n  <meta http-equiv="${POLICY_HEADER}" content="${policy}">`).join("");
	const heldTo = `${policies}\n  <meta name="referrer" content="${REFERRER_POLICY}">`;
	const holds = `${INLINED_BUNDLES_ATTRIBUTE}="${inlined}"`;
	const inject = `const h = document.createElement("script"); h.type = "${MEDIA_TYPE.json}"; h.id = "${HYDRATION_ID}"; h.textContent = hydration; document.body.appendChild(h);
    if (documents !== undefined) { const d = document.createElement("script"); d.type = "${MEDIA_TYPE.jsonld}"; d.id = "${DOCUMENTS_ID}"; d.textContent = JSON.stringify(documents); document.body.appendChild(d); }
    const el = document.createElement("script"); el.type = "module"; el.nonce = "${nonce}"; el.textContent = bundle; document.body.appendChild(el);`;
	const loader =
		"gzipped" in payload
			? `  <script type="${MEDIA_TYPE.bytes}" id="shu-payload" ${holds}>${payload.gzipped}</script>
  <script nonce="${nonce}">
  (async () => {
    const raw = Uint8Array.from(atob(document.getElementById("shu-payload").textContent), (c) => c.charCodeAt(0));
    const { bundle, hydration, documents } = JSON.parse(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
    ${inject}
  })();
  </script>`
			: `  <script type="${MEDIA_TYPE.json}" id="shu-payload" ${holds}>${scriptJson(payload.plain)}</script>
  <script nonce="${nonce}">
  (() => {
    const { bundle, hydration, documents } = JSON.parse(document.getElementById("shu-payload").textContent);
    ${inject}
  })();
  </script>`;
	return spaDocument({ html: "" }, loader, heldTo);
}
