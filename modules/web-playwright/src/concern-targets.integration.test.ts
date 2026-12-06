/**
 * A page target a stepper declares, addressed by its concern: a plain target, a keyed target by its key or by a glob of it, a key that holds
 * quotes, a backslash, a colon, a slash and an at sign, and `wait for` a declared target, which waits until it is attached.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { chromium } from "playwright";

import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import { DEFAULT_DEST } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareTargets } from "@haibun/core/lib/domains/declared-at.js";
import { SHU_VOCABULARY } from "@haibun/core/lib/domains/vocabularies.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { DOMAIN_PAGE_CONCERN, locateRow, TARGET_MATCHING } from "./domains/web-playwright.js";
import { locateWith } from "./pipelines/locate.js";

const { targets, concerns, declarations } = declareTargets(SHU_VOCABULARY, {
	"chat-submit": { keyed: false, description: "The control that sends the question a reader wrote" },
	"graph-node": { keyed: true, description: "A node of the graph's reading, by the node's id" },
	"held-note": { keyed: false, description: "A note the page holds before it shows it" },
});

/** A stepper whose page states the targets `declarations` declares. */
class PageTargetsStepper extends AStepper {
	description = "Declares the page targets of the test page";
	cycles = { getConcerns: () => ({ targets: declarations }) };
	steps = declareSteps({});
}

/** A key that holds every character a CSS attribute selector escapes or reads as syntax. */
const ODD_KEY = 'say "hi"\\ to: https://x.test/a@b';
/** The bound of a page's waits: a visible wait for the held note fails within it. */
const TIMEOUT_MS = 500;
const steppers = [WebPlaywright, VariablesStepper, StorageMem, LogicStepper, Haibun, PageTargetsStepper];
const moduleOptions = {
	[getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem",
	[getStepperOptionName(WebPlaywright, "HEADLESS")]: "true",
	[getStepperOptionName(WebPlaywright, "TIMEOUT")]: String(TIMEOUT_MS),
};
const PAGE = [
	`<button data-concern="shu:chat-submit" onclick="this.textContent='sent'">send</button>`,
	`<ul><li data-concern="shu:graph-node" data-concern-key="a@test.com">Alice</li><li data-concern="shu:graph-node" data-concern-key="b@test.com">Bob</li></ul>`,
	`<p data-concern="shu:held-note" hidden>held</p>`,
].join("");

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
});

describe("a declared page target", () => {
	it("is addressed by its concern, a keyed target by its key or a glob of it, and `wait for` waits until it is attached", { timeout: 30_000 }, async () => {
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(PAGE));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const lines = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			`click ${targets["chat-submit"]}`,
			`set the submit as ${DOMAIN_PAGE_CONCERN} to "${targets["chat-submit"]}"`,
			'variable the submit.text is "sent"',
			`set alice as ${DOMAIN_PAGE_CONCERN} to "${targets["graph-node"]("a@test.com").replaceAll('"', '\\"')}"`,
			'variable alice.text is "Alice"',
			'variable alice.count is "1"',
			`click ${targets["graph-node"]("b@test.com")}`,
			`set the nodes as ${DOMAIN_PAGE_CONCERN} to "${concerns["graph-node"]}"`,
			'variable the nodes.count is "2"',
			`set the test nodes as ${DOMAIN_PAGE_CONCERN} to "${TARGET_MATCHING}${targets["graph-node"]("*@test.com").replaceAll('"', '\\"')}"`,
			'variable the test nodes.count is "2"',
			`click ${TARGET_MATCHING}${targets["graph-node"]("a*")}`,
			`wait for ${targets["held-note"]}`,
		];
		try {
			const res = await passWithDefaults([{ path: "/features/targets.feature", content: lines.join("\n") }], steppers, { options: { DEST: DEFAULT_DEST }, moduleOptions });
			expect(res.ok, JSON.stringify(res.featureResults?.[0]?.stepResults.filter((step) => !step.ok).map((step) => [step.in, step.errorMessage]))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("finds a keyed target whose key holds quotes, a backslash, a colon, a slash and an at sign", { timeout: 30_000 }, async () => {
		const browser = await chromium.launch({ headless: true });
		try {
			const page = await browser.newPage();
			await page.setContent(`<p data-concern="shu:graph-node" data-concern-key="a@test.com">plain</p><p data-concern="shu:graph-node">odd</p>`);
			// The odd key is set as a property, so the page holds it unescaped, as a page's script sets it.
			await page
				.locator("p")
				.nth(1)
				.evaluate((element, key) => element.setAttribute("data-concern-key", key), ODD_KEY);
			const located = locateWith(page, locateRow(DOMAIN_PAGE_CONCERN), targets["graph-node"](ODD_KEY), false, buildConcernCatalog({}, declarations).targets);
			expect(await located.count()).toBe(1);
			expect(await located.textContent()).toBe("odd");
		} finally {
			await browser.close();
		}
	});
});
