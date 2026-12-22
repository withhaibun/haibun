/**
 * The documents shu serves: the page a server serves, which loads its bundle, the standalone report that carries its
 * bundle and hydration as a payload, and the component scripts a report inlines.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import { SHU_CONCERNS } from "../domains/concern-targets.js";
import { DOCUMENTS_ID, HYDRATION_ID } from "../domains/elements.js";
import type { TServedHydration } from "../domains/hydration.js";
import { PAGE_BUNDLE_JS_RELATIVE } from "../domains/serving.js";
import { scriptJson } from "./script-json.js";

/** The document around the page's scripts: the app's mount point, into which the bundle renders, with `content`, markup the server escaped,
 *  which a reader reads until then. */
function spaDocument(content: string, scriptsHtml: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Haibun</title>
  <style>
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; overflow: hidden; }
    /* The reader's own fonts, through the page's type tokens: an app over private records doesn't call a font service,
       and a page served here renders the same without a network at all. */
    body { font-family: var(--shu-font-reading); }
    code, pre, table, td, th { font-family: var(--shu-font-family); }
  </style>
</head>
<body>
  <div data-concern="${SHU_CONCERNS["page-root"]}" style="height:100%;">
    <span data-concern="${SHU_CONCERNS.header}" style="position:absolute;width:1px;height:1px;overflow:hidden;">&nbsp;</span>
    <main id="shu-main" data-concern="${SHU_CONCERNS.main}" style="height:100%;overflow:auto;">
${content}
    </main>
  </div>
${scriptsHtml}
</body>
</html>`;
}

/** The page a server serves: its hydration element, and its bundle loaded as a module under the response's script nonce. `root` is the path
 *  from the page's address to the root the server's assets stand under, and `content` is markup the server escaped. */
export function buildSpaHtml(hydration: TServedHydration, nonce: string, { root = "", content = "" }: { root?: string; content?: string } = {}): string {
	const scripts = `  <script type="${MEDIA_TYPE.json}" id="${HYDRATION_ID}">${scriptJson(JSON.stringify(hydration))}</script>\n\n  <script type="module" nonce="${nonce}" src="${root}${PAGE_BUNDLE_JS_RELATIVE}"></script>`;
	return spaDocument(content, scripts);
}

/**
 * The standalone report: a `{bundle, hydration, scripts, documents}` payload and a loader that adds the hydration element the
 * bundle reads, the element holding each shared document under its address, the components' scripts, and then the bundle, which
 * starts the page (`entries/shu-app.ts`). Each script is an ES module,
 * as the served page's bundle is, run in the order the loader adds them (`async = false`), and reads the report's own URL as
 * `import.meta.url`. A gzipped payload is
 * in base64, which keeps a shared file small and doesn't need `<` escaped; its caller gzips it off the event loop. A plain
 * payload is JSON with `<` escaped, so a reader audits its redacted text in the file, as the check of obscured secrets does. The
 * payload's element states the file names of the bundles it holds, `inlined`, so a browser that opens the report reads each as loaded.
 */
export function buildReportHtml(payload: { gzipped: string } | { plain: string }, inlined: readonly string[]): string {
	const holds = `${INLINED_BUNDLES_ATTRIBUTE}="${inlined.join(" ")}"`;
	const inject = `const h = document.createElement("script"); h.type = "${MEDIA_TYPE.json}"; h.id = "${HYDRATION_ID}"; h.textContent = hydration; document.body.appendChild(h);
    if (documents !== undefined) { const d = document.createElement("script"); d.type = "${MEDIA_TYPE.jsonld}"; d.id = "${DOCUMENTS_ID}"; d.textContent = JSON.stringify(documents); document.body.appendChild(d); }
    for (const s of [...scripts, bundle]) { const el = document.createElement("script"); el.type = "module"; el.async = false; el.textContent = s; document.body.appendChild(el); }`;
	const loader =
		"gzipped" in payload
			? `  <script type="${MEDIA_TYPE.bytes}" id="shu-payload" ${holds}>${payload.gzipped}</script>
  <script>
  (async () => {
    const raw = Uint8Array.from(atob(document.getElementById("shu-payload").textContent), (c) => c.charCodeAt(0));
    const { bundle, hydration, scripts, documents } = JSON.parse(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
    ${inject}
  })();
  </script>`
			: `  <script type="${MEDIA_TYPE.json}" id="shu-payload" ${holds}>${scriptJson(payload.plain)}</script>
  <script>
  (() => {
    const { bundle, hydration, scripts, documents } = JSON.parse(document.getElementById("shu-payload").textContent);
    ${inject}
  })();
  </script>`;
	return spaDocument("", loader);
}

/**
 * The component scripts a report inlines: each domain's `ui.jsContent`, for the components of the views the report shows. A
 * component's bundle is carried only where its view is shown, and a bundle that defines several components, which their domains
 * name by one `ui.js`, is carried once, since a second run of it defines its elements again. Each is by the file name its `ui.js` states.
 */
export function inlinedViewScripts(domains: Record<string, unknown>, shownComponents: Set<string>): Map<string, string> {
	const shown = Object.values(domains)
		.map((d) => (d as { ui?: { component?: string; js?: string; jsContent?: string } } | undefined)?.ui)
		.filter(
			(u): u is { component: string; js: string; jsContent: string } =>
				typeof u?.jsContent === "string" && u.jsContent.length > 0 && typeof u.js === "string" && typeof u.component === "string" && shownComponents.has(u.component),
		);
	return new Map(shown.map((u) => [u.js, u.jsContent]));
}

/** The text of each component script a report inlines, as `inlinedViewScripts` reads them. */
export const inlineScriptsForView = (domains: Record<string, unknown>, shownComponents: Set<string>): string[] => [...inlinedViewScripts(domains, shownComponents).values()];
