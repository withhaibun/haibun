import { beforeAll, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SHU_TAG } from "../../domains/elements.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import type { ShuRefusal } from "./shu-refusal.js";
import { SHU_TOKENS } from "./styles.js";

const VIEWPORT = { width: 390, height: 844 };
/** An address without a place to break it, wider than the page, as a refusal quotes a capability's digest. */
const LONG_ADDRESS = `urn:example:${"0123456789abcdef".repeat(8)}`;

let mounted: TTestPage;

beforeAll(async () => {
	const bundle = await builtEntry(fileURLToPath(new URL("./shu-refusal.ts", import.meta.url)));
	mounted = await openTestPage(
		(url, response) => {
			const [type, body] =
				url === "/refusal.js"
					? [MEDIA_TYPE.javascript, bundle]
					: ["text/html", `<style>${SHU_TOKENS}</style><script type="module" src="/refusal.js"></script><main style="display: grid"></main>`];
			response.writeHead(200, { "content-type": type }).end(body);
			return true;
		},
		{ viewport: VIEWPORT, deviceScaleFactor: 1 },
	);
	await mounted.page.goto(mounted.url);
	await mounted.page.waitForFunction((tag) => customElements.get(tag) !== undefined, SHU_TAG.REFUSAL);
	return () => mounted.close();
}, 30_000);

test("wraps a long address a refusal quotes, so a narrow page that lays it out in a grid doesn't scroll sideways", async () => {
	const width = await mounted.page.evaluate(
		async ({ tag, error }) => {
			const view = document.createElement(tag) as ShuRefusal;
			view.refusal = { error, remedy: { do: "instruct", instruction: "ask a holder for the action again" } };
			document.querySelector("main")?.append(view);
			await view.updateComplete;
			return document.documentElement.scrollWidth;
		},
		{ tag: SHU_TAG.REFUSAL, error: `The call was refused: <${LONG_ADDRESS}> was revoked.` },
	);
	expect(width).toBeLessThanOrEqual(VIEWPORT.width);
});
