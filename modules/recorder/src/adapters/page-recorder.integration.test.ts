/**
 * What a page passes to a recording in a browser: a change of a field with its value, a password's field without its value, and nothing
 * once the recording ended.
 */
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TInteraction } from "../domains/interaction.js";
import { pageRecorder } from "./page-recorder.js";

const PASSWORD = "correct horse battery";
const FORM = `data:text/html,${encodeURIComponent('<input aria-label="Name"><input aria-label="Password" type="password"><input aria-label="Shown password" autocomplete="current-password">')}`;

describe("a page's recorder", () => {
	let browser: Browser;
	let page: Page;
	beforeAll(async () => {
		browser = await chromium.launch();
		page = await browser.newPage();
		await page.goto(FORM);
	});
	afterAll(() => browser.close());

	/** Enters `value` in the field `label` names and leaves the field, which the page then reports as changed. */
	const enter = async (label: string, value: string): Promise<void> => {
		await page.getByLabel(label, { exact: true }).fill(value);
		await page.getByLabel(label, { exact: true }).blur();
	};
	/** Starts a capture of the page, and returns what it receives with the function that ends it. */
	const capture = async () => {
		const received: TInteraction[] = [];
		return { received, end: await pageRecorder.instrument(page, (interaction) => void received.push(interaction)) };
	};

	it("captures the open page, keeps a password's value in the page, and stops where the capture ends, so another can start", async () => {
		const first = await capture();
		await enter("Name", "Ada");
		await enter("Password", PASSWORD);
		await enter("Shown password", PASSWORD);
		await expect.poll(() => first.received.map(({ type }) => type)).toEqual(["input", "secret input", "secret input"]);
		expect(first.received[0]).toMatchObject({ value: "Ada", ariaLabel: "Name" });
		expect(JSON.stringify(first.received)).not.toContain(PASSWORD);
		first.end();

		const second = await capture();
		await enter("Name", "Grace");
		await expect.poll(() => second.received).toMatchObject([{ type: "input", value: "Grace" }]);
		expect(first.received, "an ended capture receives no more").toHaveLength(3);

		await page.goto(`${FORM}#reloaded`);
		await page.reload();
		await enter("Name", "Joan");
		await expect.poll(() => second.received.at(-1)).toMatchObject({ type: "input", value: "Joan" });
	});
});
