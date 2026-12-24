import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

import { failWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { noPageSaid } from "./pipelines/navigation.js";

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
});

const moduleOptions = { [getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem", [getStepperOptionName(WebPlaywright, "HEADLESS")]: "true" };

const NEXT = "/next?page=2";
const [FIRST_TEXT, NEXT_TEXT] = ["the first page", "the next page"];
const run = (content: string) =>
	failWithDefaults([{ path: "/features/goto.feature", content }], [WebPlaywright, VariablesStepper, StorageMem, LogicStepper], { options: TEST_BASE_OPTIONS, moduleOptions });

/** A server of two pages that link nothing, and the line that opens its first. */
async function twoPages() {
	const server = createServer((request, response) => response.end(`<p>${request.url === NEXT ? NEXT_TEXT : FIRST_TEXT}</p>`));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return { server, first: `go to the "http://127.0.0.1:${port}/" webpage` };
}
const TARGET_BODY = `set web page target as page-locator to "body"`;
const shows = (text: string): string => `variable web page target.text contains "${text}"`;

describe("the step that opens a webpage", () => {
	it("resolves a relative link against the page it was read from, and refuses one a page doesn't give an address", { timeout: 20_000 }, async () => {
		const { server, first } = await twoPages();
		const [relative, seen] = [`go to the "${NEXT}" webpage`, shows(NEXT_TEXT)];
		try {
			const blank = (await run(relative)).featureResults[0]?.stepResults.find((step) => step.in === relative);
			expect(blank?.ok, "a relative link from a blank page doesn't resolve").toBe(false);
			expect(JSON.stringify(blank), "and the failure names the link").toContain(JSON.stringify(`"${NEXT}" isn't an address`).slice(1, -1));
			const steps = (await run([first, relative, TARGET_BODY, seen].join("\n"))).featureResults[0]?.stepResults ?? [];
			expect(steps.find((step) => step.in === relative)?.ok, "from a page, it resolves against that page").toBe(true);
			expect(steps.find((step) => step.in === seen)?.ok, "and the page it names is the one shown").toBe(true);
		} finally {
			server.close();
		}
	});
});

describe("the steps that move through the tab's history", () => {
	it("go back to the page before and forward to the page after, and through a move within the page", { timeout: 20_000 }, async () => {
		const { server, first } = await twoPages();
		try {
			const lines = [first, `go to the "${NEXT}" webpage`, TARGET_BODY, "go back", shows(FIRST_TEXT), "go forward", shows(NEXT_TEXT), 'go to the "#part" webpage', "go back"];
			const steps = (await run(lines.join("\n"))).featureResults[0]?.stepResults ?? [];
			expect(steps.map((step) => [step.in, step.ok])).toEqual(lines.map((line) => [line, true]));
		} finally {
			server.close();
		}
	});

	it("fail where the history holds no page that way, and name the direction", { timeout: 20_000 }, async () => {
		const { server, first } = await twoPages();
		try {
			const step = (await run([first, "go forward"].join("\n"))).featureResults[0]?.stepResults.find(({ in: line }) => line === "go forward");
			expect(step?.ok).toBe(false);
			expect(JSON.stringify(step)).toContain(noPageSaid("forward"));
		} finally {
			server.close();
		}
	});
});
