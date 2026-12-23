/**
 * What a page passes to a recording in a browser: a change of a field with its value, a password's field without its value, and nothing
 * once the recording ended.
 */
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TInteraction } from "../domains/interaction.js";
import { pageRecorder } from "./page-recorder.js";

const PASSWORD = "correct horse battery";
const FORM = `data:text/html,${encodeURIComponent('<input aria-label="Name"><input aria-label="Password" type="password"><input aria-label="Shown password" autocomplete="current-password"><button onclick="document.querySelector(`[aria-label=Password]`).type=`text`">Show</button>')}`;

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

	it("keeps a password's value in the page where the page shows it as text, and passes a value before the key that ends its entry", async () => {
		const { received, end } = await capture();
		await page.getByRole("button", { name: "Show" }).click();
		await enter("Password", PASSWORD);
		await page.getByLabel("Name", { exact: true }).pressSequentially("Ada");
		await page.keyboard.press("Tab");
		await expect.poll(() => received.map(({ type }) => type)).toEqual(["click", "secret input", "input", "keypress"]);
		expect(JSON.stringify(received)).not.toContain(PASSWORD);
		end();
		await page.reload();
	});

	it("keeps a password's value in the page where the page puts a text field of its name in its place, and records a checkbox by its click", async () => {
		const swapped = '<input aria-label="Secret" name="secret" type="password"><button>Show</button><input aria-label="Remember" type="checkbox">';
		await page.goto(`data:text/html,${encodeURIComponent(swapped)}`);
		const { received, end } = await capture();
		await page.getByRole("button", { name: "Show" }).click();
		await page.evaluate(() => {
			document.querySelector('[name="secret"]')?.replaceWith(Object.assign(document.createElement("input"), { name: "secret", ariaLabel: "Secret" }));
		});
		await enter("Secret", PASSWORD);
		await page.getByLabel("Remember").press("Space");
		await expect.poll(() => received.map(({ type }) => type)).toEqual(["click", "secret input", "click"]);
		expect(JSON.stringify(received)).not.toContain(PASSWORD);
		end();
		await page.goto(FORM);
	});

	it("captures a page whose first recording failed to start", async () => {
		const other = await browser.newPage();
		await other.goto(FORM);
		let refuses = true;
		const failing = new Proxy(other, {
			get: (target, name) => {
				if (name === "addInitScript" && refuses) return () => Promise.reject(new Error("the page didn't take the script"));
				const held: unknown = Reflect.get(target, name);
				return typeof held === "function" ? (held as (...args: unknown[]) => unknown).bind(target) : held;
			},
		});
		await expect(pageRecorder.instrument(failing, () => undefined)).rejects.toThrow("didn't take the script");
		refuses = false;
		const received: TInteraction[] = [];
		await pageRecorder.instrument(failing, (interaction) => void received.push(interaction));
		await other.getByRole("button", { name: "Show" }).click();
		await expect.poll(() => received.map(({ type }) => type)).toEqual(["click"]);
		await other.close();
	});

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
