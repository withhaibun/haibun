import { beforeAll, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { INDEX_LABEL, INDEX_PANE_KEY, SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import type { ShuColumnPane } from "./shu-column-pane.js";
import { SHU_TOKENS } from "./styles.js";

/** A window taller than it is wide, where the index stands above the other columns while it is open. */
const PORTRAIT = { width: 1000, height: 1400 };

/** The strip as a page holds it, with the index and one record's column. */
const PAGE = `<style>${SHU_TOKENS} body { margin: 0; display: flex; height: 100vh; }</style><script type="module" src="/page.js"></script>
<shu-column-strip><shu-column-pane label="${INDEX_LABEL}" column-type="${INDEX_PANE_KEY}" data-column-key="${INDEX_PANE_KEY}"><p>records</p></shu-column-pane><shu-column-pane label="Email" column-type="entity" data-column-key="entity"><p>a record</p></shu-column-pane></shu-column-strip>`;

let mounted: TTestPage;

beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("../../test/column-strip-page-entry.ts", import.meta.url)));
	mounted = await openTestPage(
		(url, response) => {
			const [type, body] = url === "/page.js" ? [MEDIA_TYPE.javascript, entry] : ["text/html", PAGE];
			response.writeHead(200, { "content-type": type }).end(body);
			return true;
		},
		{ viewport: PORTRAIT, deviceScaleFactor: 1 },
	);
	await mounted.page.goto(mounted.url);
	await mounted.page.waitForFunction((tags) => tags.every((tag) => customElements.get(tag) !== undefined), [SHU_TAG.COLUMN_STRIP, SHU_TAG.COLUMN_PANE]);
	return () => mounted.close();
}, 30_000);

test("stands the index above the columns in a tall window while it is open, and beside them at their height once it collapses", async () => {
	const placed = (minimized: boolean) =>
		mounted.page.evaluate(
			async ({ tag, collapsed, minimized }) => {
				const [index, column] = [...document.querySelectorAll<ShuColumnPane>(tag)];
				if (index === undefined || column === undefined) throw new Error("the strip doesn't hold its two columns");
				index.setMinimized(minimized);
				await index.updateComplete;
				await Promise.all(index.getAnimations().map((animation) => animation.finished));
				const [first, second] = [index.getBoundingClientRect(), column.getBoundingClientRect()];
				return {
					collapsed: index.hasAttribute(collapsed),
					above: first.bottom <= second.top,
					beside: first.right <= second.left,
					sameHeight: Math.abs(first.height - second.height) < 1,
				};
			},
			{ tag: SHU_TAG.COLUMN_PANE, collapsed: SHU_ATTR.COLLAPSED, minimized },
		);
	expect(await placed(false)).toEqual({ collapsed: false, above: true, beside: false, sameHeight: false });
	expect(await placed(true)).toEqual({ collapsed: true, above: false, beside: true, sameHeight: true });
});
