/** A file the browser is given by a drag from outside it, as a person's computer gives one, reaches the view under the pointer. */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, expect, test } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SHU_ATTR } from "../../domains/elements.js";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { DROP_STATE } from "./file-drop-controller.js";

const PAGE = `<script type="module" src="/page.js"></script><body style="margin: 0"><file-drop-test-view></file-drop-test-view></body>`;
const AT = { x: 100, y: 100 };

let mounted: TTestPage;
let dir: string;

beforeAll(async () => {
	const entry = await builtEntry(fileURLToPath(new URL("../../test/file-drop-page-entry.ts", import.meta.url)));
	mounted = await openTestPage(
		(url, response) => {
			const [type, body] = url === "/page.js" ? [MEDIA_TYPE.javascript, entry] : [MEDIA_TYPE.html, PAGE];
			response.writeHead(200, { "content-type": type }).end(body);
			return true;
		},
		{ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 },
	);
	await mounted.page.goto(mounted.url);
	await mounted.page.waitForFunction(() => customElements.get("file-drop-test-view") !== undefined);
	dir = await mkdtemp(join(tmpdir(), "drop-"));
	return async () => {
		await mounted.close();
		await rm(dir, { recursive: true, force: true });
	};
}, 30_000);

test("marks the view while a file is dragged over it, and takes the dropped file", async () => {
	const path = join(dir, "door.txt");
	await writeFile(path, "a door");
	const session = await mounted.page.context().newCDPSession(mounted.page);
	const data = { items: [], files: [path], dragOperationsMask: 1 };
	const drag = (type: "dragEnter" | "dragOver" | "drop") => session.send("Input.dispatchDragEvent", { type, ...AT, data });
	const view = mounted.page.locator("file-drop-test-view");
	await drag("dragEnter");
	await drag("dragOver");
	await expect.poll(() => view.getAttribute(SHU_ATTR.DROP)).toBe(DROP_STATE.over);
	await drag("drop");
	await expect.poll(() => view.locator("p").innerText()).toBe("door.txt: a door");
	expect(await view.getAttribute(SHU_ATTR.DROP)).toBeNull();
	expect(new URL(mounted.page.url()).pathname, "the browser didn't open the file in place of the page").toBe("/");
	expect(mounted.pageErrors).toEqual([]);
});
