import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer as createHttpServer, type Server } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";

import { failWithDefaults, freePort, getDefaultWorld, passWithDefaults, reachingFiles, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { ROLE_NAMED } from "./domains/web-playwright.js";
import { HTTP_REQUEST_LABEL } from "@haibun/core/lib/domains/resources.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright, { connectAfterPageRefusal } from "./web-playwright-stepper.js";
import { launchOnlyWithConnectRefusal } from "./pipelines/browser-options.js";
import { UNSERVED_PAGE, unopenedSchemeRefusal } from "./pipelines/page-opening.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { browserPorts } from "./root.js";
import { VISITED_PAGE_LABEL } from "./domains/web-playwright.js";

const PAGE = `<title>owned</title><p>beside the button</p><button onclick="this.textContent='pressed'">press me</button>`;
const moduleOptions = { [getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem", [getStepperOptionName(WebPlaywright, "HEADLESS")]: "true" };
const steppers = [WebPlaywright, VariablesStepper, StorageMem, LogicStepper];

/** The browser a person runs: its own profile and its one page, reachable at a debugging endpoint. */
let owners: BrowserContext;
let ownersPage: Page;
let profile: string;
let endpoint: string;
let site: Server;
let siteUrl: string;

beforeAll(async () => {
	site = createHttpServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(PAGE));
	await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
	siteUrl = `http://127.0.0.1:${(site.address() as { port: number }).port}/`;
	const port = await freePort();
	profile = mkdtempSync(join(tmpdir(), "haibun-connect-"));
	owners = await chromium.launchPersistentContext(profile, { headless: true, args: [`--remote-debugging-port=${port}`] });
	ownersPage = itemAt(owners.pages(), 0);
	endpoint = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
	await owners.close();
	rmSync(profile, { recursive: true, force: true });
	await new Promise((resolve) => site.close(resolve));
});

describe("connect to the browser endpoint {endpoint}", () => {
	it("acts on the one page the connected browser holds open, doesn't record its browsing, and leaves it open", { timeout: 30_000 }, async () => {
		const feature = `connect to the browser endpoint "${endpoint}"\ngo to the "${siteUrl}" webpage\nclick "press me"\ngiven web page target as page-locator:"body"\nvariable web page target.text contains "pressed"\ntake an accessibility snapshot\ngiven the button as page-locator:"button"\nin the button, take an accessibility snapshot\ngiven the pressed button as page-role:"button${ROLE_NAMED}pressed"\nvariable the pressed button.text is "pressed"\nvariable the pressed button.focused is "true"\ngiven the last element as page-locator:"last of body > *"\nvariable the last element.text is "pressed"\n`;
		const res = await passWithDefaults([{ path: "/features/connect.feature", content: feature }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
		expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.filter((step) => !step.ok).map((step) => [step.in, step.errorMessage]))).toBe(true);

		expect(ownersPage.isClosed(), "the owner's page is still open after the feature ends").toBe(false);
		expect(await ownersPage.textContent("button"), "the click landed on the owner's page").toBe("pressed");

		expect(await res.world.shared.getStore().query({ predicate: "name", namedGraph: VISITED_PAGE_LABEL }), "the owner's navigation is not actuality's visit").toEqual([]);
		expect(await res.world.shared.getStore().query({ predicate: "url", namedGraph: HTTP_REQUEST_LABEL }), "the owner's requests are not traced").toEqual([]);

		const snapshot = res.featureResults[0]?.stepResults.find((step) => step.in === "take an accessibility snapshot")?.products as {
			url: string;
			title: string;
			snapshot: string;
			_links: Record<string, { method: string }>;
		};
		expect(snapshot.url).toBe(siteUrl);
		expect(snapshot.title).toBe("owned");
		expect(snapshot.snapshot).toContain('button "pressed"');
		expect(snapshot.snapshot).toContain("beside the button");
		const scoped = res.featureResults[0]?.stepResults.find((step) => step.in === "in the button, take an accessibility snapshot")?.products as { snapshot: string };
		expect(scoped.snapshot, "a target's snapshot reads the element it locates").toContain('button "pressed"');
		expect(scoped.snapshot, "and leaves out the rest of the page").not.toContain("beside the button");
		const stepNames = Object.keys(new WebPlaywright().steps);
		const linked = Object.values(snapshot._links).map((link) => link.method);
		expect(linked).toContain("WebPlaywright-click");
		expect(
			linked.every((method) => stepNames.includes(method.replace(/^WebPlaywright-/, ""))),
			"every link names a step the stepper declares",
		).toBe(true);
	});

	it("opens no file of the host, and reads only a page that a web address served, since a page of a file can write its text in another document", { timeout: 60_000 }, async () => {
		const held = join(profile, "held.html");
		writeFileSync(held, "a file of the owner's");
		const file = pathToFileURL(held).href;
		const refused = async (line: string) => {
			const res = await failWithDefaults([{ path: "/features/file.feature", content: `connect to the browser endpoint "${endpoint}"\n${line}\n` }], steppers, {
				options: reachingFiles({ read: [profile] }),
				moduleOptions,
			});
			return JSON.stringify(res.featureResults[0]?.stepResults.find((step) => !step.ok));
		};
		expect(await refused(`go to the "${file}" webpage`)).toContain(unopenedSchemeRefusal("file:"));
		await ownersPage.goto(file);
		expect(await refused("take an accessibility snapshot"), "a file").toContain(UNSERVED_PAGE);
		await ownersPage.evaluate(() => void (location.href = URL.createObjectURL(new Blob([document.body.innerText], { type: "text/html" }))));
		await ownersPage.waitForURL("blob:**");
		expect(await refused("take an accessibility snapshot"), "a document that the page of the file wrote").toContain(UNSERVED_PAGE);
		await ownersPage.goto("about:blank");
		expect(await refused("take an accessibility snapshot"), "an empty tab").toContain(UNSERVED_PAGE);
		const opened = [
			{ path: "/features/empty-tab.feature", content: `connect to the browser endpoint "${endpoint}"\ngo to the "${siteUrl}" webpage\ntake an accessibility snapshot\n` },
		];
		expect((await passWithDefaults(opened, steppers, { options: TEST_BASE_OPTIONS, moduleOptions })).ok, "which a step opens an address in").toBe(true);
	});

	it("connects again when the connection ends outside actuality, rather than keeping the ended one", { timeout: 30_000 }, async () => {
		const unobserved = { request: () => undefined, response: () => undefined, navigated: () => undefined, document: () => undefined, unobserved: () => undefined };
		const options = { options: {}, browserType: "chromium" as const, launchOptions: { headless: true, devtools: false, args: [] }, origins: [], cdp: endpoint };
		const pages = browserPorts(
			getDefaultWorld(),
			() => options,
			() => unobserved,
			() => undefined,
		).openPages();
		const ended = (await pages.page(0, 0)).context().browser();
		await ended?.close();
		const next = (await pages.page(0, 0)).context().browser();
		expect(next).not.toBe(ended);
		expect(next?.isConnected()).toBe(true);
		expect(ownersPage.isClosed(), "ending a connection doesn't close the owner's page").toBe(false);
	});

	it("connects again in the next feature, after actuality disconnected at the end of the first", { timeout: 30_000 }, async () => {
		const feature = `connect to the browser endpoint "${endpoint}"\ngo to the "${siteUrl}" webpage\nclick "press me"\n`;
		const features = [
			{ path: "/features/first.feature", content: feature },
			{ path: "/features/second.feature", content: feature },
		];
		const res = await passWithDefaults(features, steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
		expect(res.ok).toBe(true);
		expect(res.featureResults.map((result) => result.ok)).toEqual([true, true]);
		expect(ownersPage.isClosed()).toBe(false);
	});

	it("refuses an option that configures a browser actuality launches", { timeout: 30_000 }, async () => {
		const options = { ...moduleOptions, [getStepperOptionName(WebPlaywright, WebPlaywright.PERSISTENT_DIRECTORY)]: profile };
		const res = await failWithDefaults([{ path: "/features/refused.feature", content: `connect to the browser endpoint "${endpoint}"\n` }], steppers, {
			options: TEST_BASE_OPTIONS,
			moduleOptions: options,
		});
		const failed = res.featureResults[0]?.stepResults.find((step) => !step.ok);
		expect(JSON.stringify(failed)).toContain(launchOnlyWithConnectRefusal(WebPlaywright.PERSISTENT_DIRECTORY));
	});

	it("refuses to connect once a step has opened a page of a launched browser", { timeout: 30_000 }, async () => {
		const res = await failWithDefaults([{ path: "/features/late.feature", content: `go to the "${siteUrl}" webpage\nconnect to the browser endpoint "${endpoint}"\n` }], steppers, {
			options: TEST_BASE_OPTIONS,
			moduleOptions,
		});
		const failed = res.featureResults[0]?.stepResults.find((step) => !step.ok);
		expect(failed?.in).toBe(`connect to the browser endpoint "${endpoint}"`);
		expect(JSON.stringify(failed)).toContain(connectAfterPageRefusal(endpoint));
	});
});
