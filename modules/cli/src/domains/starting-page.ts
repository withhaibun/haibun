/**
 * The page a person gets at the address of a stopped space, which the request starts: it states that the space is starting, asks for
 * the address again after each wait until a response other than 503 arrives, and then loads the address. The port is free for some
 * seconds between the listener's close and the instance's bind, so the page's script asks again where a request fails there, which
 * a `Refresh` header doesn't.
 */
import { createHash } from "node:crypto";
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";

/** The title of the page of the space `name`. */
export const spaceStartingTitle = (name: string): string => `The space ${name} is starting`;

/** The script of the page, which asks for its address each `seconds`, reading nothing of a response but its status. */
const askingEvery = (seconds: number): string =>
	`(() => { const again = () => setTimeout(ask, ${seconds * 1000}); const ask = () => fetch(location.href, { cache: "no-store" }).then((r) => (r.status === 503 ? again() : location.reload()), again); again(); })();`;

/** The headers and body of the page of the space `name`, which asks again each `seconds`. Its policy admits its own script by hash
 *  alone, and it names no other resource. */
export function spaceStartingPage(name: string, seconds: number): { headers: Record<string, string>; body: string } {
	const script = askingEvery(seconds);
	const title = esc(spaceStartingTitle(name));
	const body = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head>
<body><h1>${title}</h1><p role="status">This page opens the space once it serves.</p><script>${script}</script></body>
</html>
`;
	const policy = `default-src 'none'; script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'; connect-src 'self'; base-uri 'none'; form-action 'none'`;
	return { headers: { "Content-Type": `${MEDIA_TYPE.html}; charset=utf-8`, "Content-Security-Policy": policy, "Cache-Control": "no-store" }, body };
}
