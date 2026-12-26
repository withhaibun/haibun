import { symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Page, Route } from "playwright";
import { describe, expect, it } from "vitest";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { unreachedPathRefusal } from "@haibun/core/lib/steps/domains/host-files.js";
import { callerAt, RUN_AUTHORITY, runAuthorizedWith, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { lacksActionSaid } from "@haibun/core/lib/domains/refusal.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { CAVEATED_ACTION } from "@haibun/core/lib/domains/caveats.js";
import { caveatRefusal, getDefaultWorld, getTestWorldWithOptions, inPrivateTurn, LOOPBACK_CAVEAT, reachingFiles, turnRefusalFrom, underCaveat } from "@haibun/core/lib/test/lib.js";
import { READ_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "../domains/actions.js";
import { ownDocumentReceiver, PageOpening, UNHELD_FILE_PAGE, unopenedSchemeRefusal } from "./page-opening.js";

/** The browser is one this instance launched. */
const launched = () => false;
const PAGE = "http://localhost:8223/app#?col=index";

describe("an address a page opens", () => {
	const openedBy = (held: string[], address: string) => () =>
		runInCall(callerAt({ held, principal: undefined }), () => new PageOpening(getDefaultWorld(), launched).require(new URL(address)));
	it("is refused to every caller where its scheme wraps another or opens a page of the browser's own, and requires the read of the host's files for an extension's page", () => {
		for (const address of ["view-source:file:///etc/hostname", "chrome://version"])
			for (const held of [WEB_PLAYWRIGHT_ACTIONS.act, EVERY_ACTION])
				expect(openedBy([held], address), `${address} for ${held}`).toThrow(unopenedSchemeRefusal(new URL(address).protocol));
		const extension = "chrome-extension://abcdefghijklmnop/page.html";
		expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act], extension)).toThrow(lacksActionSaid(READ_FILES_ACTION));
		expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act, READ_FILES_ACTION], extension)).not.toThrow();
		for (const address of [PAGE, "about:blank", "data:text/html,<p>a page</p>"]) expect(openedBy([WEB_PLAYWRIGHT_ACTIONS.act], address), address).not.toThrow();
	});
	it.each([
		["shows its page where the browser asks about it", true],
		["is refused where the browser opens it without asking", false],
	])("a file %s", async (_said, asks) => {
		const dir = testTempDir("page-asked-");
		const file = pathToFileURL(join(dir, "report.html"));
		writeFileSync(file, "a report");
		let judge: ((route: Route) => Promise<void>) | undefined;
		const context = { route: (_of: unknown, asked: typeof judge) => Promise.resolve(void (judge = asked)), pages: () => [], on: () => undefined };
		const page = { context: () => context, url: () => file.href, frames: () => [{ url: () => file.href }] } as unknown as Page;
		const route = { request: () => ({ url: () => file.href }), fallback: () => Promise.resolve() } as unknown as Route;
		const opening = new PageOpening(getTestWorldWithOptions({ options: reachingFiles({ read: [dir] }), moduleOptions: {} }), launched);
		const opened = runAuthorizedWith(RUN_AUTHORITY, () => opening.through(page, file, async () => (asks ? await judge?.(route) : undefined)));
		if (asks) await expect(opened).resolves.toBeUndefined();
		else await expect(opened).rejects.toThrow(UNHELD_FILE_PAGE);
	});
	it("is a file of the host only for a line that acts with all of the instance's own authority, by the path it is at, in a directory whose files a step may read", async () => {
		const dir = testTempDir("page-file-");
		const [saved, linked] = ["saved.html", "linked.html"].map((name) => join(dir, name)) as [string, string];
		writeFileSync(saved, "<p>a saved report</p>");
		symlinkSync(saved, linked);
		const world = getTestWorldWithOptions({ options: reachingFiles({ read: [dir] }), moduleOptions: {} });
		const opening = async (path: string) => new PageOpening(world, launched).require(pathToFileURL(path));
		const asLine = (held: string[], path: string) => runAuthorizedWith(held, () => opening(path));
		await expect(asLine(RUN_AUTHORITY, saved)).resolves.toBeUndefined();
		await expect(asLine([WEB_PLAYWRIGHT_ACTIONS.act, READ_FILES_ACTION], saved), "a line that holds fewer actions, as one that acts for a caller does").rejects.toThrow(
			unopenedSchemeRefusal("file:"),
		);
		const outside = callerAt({ held: RUN_AUTHORITY, principal: undefined });
		await expect(
			runInCall(outside, () => opening(saved)),
			"a call from outside, though its caller holds every action",
		).rejects.toThrow(unopenedSchemeRefusal("file:"));
		for (const path of ["/etc/hostname", linked, join(dir, ".env")]) await expect(asLine(RUN_AUTHORITY, path), path).rejects.toThrow(unreachedPathRefusal("read", path));
	});
	it("is held to a host caveat of its call where it is a web address, and not where the address holds its own document", async () => {
		const opening = (address: string) =>
			underCaveat(LOOPBACK_CAVEAT, [WEB_PLAYWRIGHT_ACTIONS.act], async () => new PageOpening(getDefaultWorld(), launched).require(new URL(address)));
		await expect(opening(PAGE)).rejects.toMatchObject(caveatRefusal(CAVEATED_ACTION.egress, LOOPBACK_CAVEAT, "localhost:8223"));
		for (const address of ["http://127.0.0.1:8223/app", "about:blank", "data:text/html,<p>a page</p>"]) await expect(opening(address), address).resolves.toBeUndefined();
	});
	it("is refused in a model's turn that reads above public, except at this instance's own origins and a page the browser already holds", async () => {
		const opening = (address: string) =>
			inPrivateTurn(async () => new PageOpening(getDefaultWorld(), launched).require(new URL(address)), ["https://records.example", "http://localhost:8223"]);
		for (const address of [PAGE, "https://records.example/shu?label=Email", "about:blank"]) await expect(opening(address), address).resolves.toBeUndefined();
		await expect(opening("http://localhost:8224/?private-words")).rejects.toMatchObject({ ...turnRefusalFrom("localhost") });
		await expect(opening("data:text/html,<img src=https://elsewhere.example/?private-words>")).rejects.toMatchObject({ ...turnRefusalFrom(ownDocumentReceiver("data:")) });
	});
});
