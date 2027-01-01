import { beforeAll, expect, test } from "vitest";
import type { Page } from "playwright";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { GRAPH_CONTENT_H, SHU_BASE, SHU_BOUNDED_PARTS_CSS, SHU_GRAPH_AMONG_TEXT_CSS, SHU_PANE_HEIGHT_CSS, SHU_TOKENS, SHU_VIEWPORT_CSS } from "./styles.js";
import { fileURLToPath } from "node:url";

let mounted: TTestPage;
let fieldBundle: string;

const showControls = (page: Page): Promise<void> =>
	page.locator("main").evaluate((host, style) => {
		const root = host.attachShadow({ mode: "open" });
		root.innerHTML = `<style>${style}</style><p>Reading</p><code>identifier</code><button class="pane-icon">+</button><input><label id="checkbox-target"><input type="checkbox">Enabled</label><shu-field label="Enabled" trailing id="field-target"><input type="checkbox"></shu-field><select><option>Search</option></select><textarea></textarea>`;
	}, SHU_BASE);

beforeAll(async () => {
	fieldBundle = await builtEntry(fileURLToPath(new URL("./shu-field.ts", import.meta.url)));
	mounted = await openTestPage(
		(url, response) => {
			if (url === "/field.js") {
				response.writeHead(200, { "content-type": "text/javascript" }).end(fieldBundle);
				return true;
			}
			if (url !== "/") return false;
			response.writeHead(200, { "content-type": "text/html" }).end(`<style>${SHU_TOKENS}</style><script type="module" src="/field.js"></script><main></main>`);
			return true;
		},
		{ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 },
	);
	await mounted.page.goto(mounted.url);
	await mounted.page.waitForFunction(() => customElements.get("shu-field") !== undefined);
	await showControls(mounted.page);
	return () => mounted.close();
}, 30_000);

test("breaks a long identifier in a paragraph and in a definition list, so a narrow page doesn't scroll sideways", async () => {
	const width = await mounted.page.evaluate((style) => {
		const host = document.createElement("section");
		host.style.width = "300px";
		const identifier = "0123456789abcdef".repeat(8);
		host.attachShadow({ mode: "open" }).innerHTML = `<style>${style}</style><p><code>${identifier}</code></p><dl><dt>Digest</dt><dd><code>${identifier}</code></dd></dl>`;
		document.body.append(host);
		const width = host.scrollWidth;
		host.remove();
		return width;
	}, SHU_BASE);
	expect(width).toBeLessThanOrEqual(300);
});

test("inherits reading typography across a shadow root while retaining monospace identifiers and usable native controls", async () => {
	const sizes = await mounted.page.locator("main").evaluate((host) => {
		const root = host.shadowRoot;
		if (root === null) throw new Error("The reading surface doesn't hold its shadow root");
		const target = root.querySelector<HTMLElement>('[id="checkbox-target"]');
		if (target === null) throw new Error("The control test doesn't hold its checkbox target");
		const field = root.querySelector<HTMLElement>('[id="field-target"]');
		const fieldCheckbox = field?.querySelector<HTMLInputElement>('input[type="checkbox"]');
		const fieldName = field?.shadowRoot?.querySelector<HTMLElement>(".name");
		if (fieldCheckbox === null || fieldCheckbox === undefined || fieldName === null || fieldName === undefined)
			throw new Error("The control test doesn't hold the slotted checkbox and its field name");
		return {
			checkboxTargetHeight: target.getBoundingClientRect().height,
			fieldCheckbox: { width: fieldCheckbox.getBoundingClientRect().width, height: fieldCheckbox.getBoundingClientRect().height },
			fieldTargetHeight: fieldName.getBoundingClientRect().height,
			controls: [...root.querySelectorAll("p,code,button,input,select,textarea")].map((element) => {
				const { fontFamily } = getComputedStyle(element);
				const { width, height } = element.getBoundingClientRect();
				return { tag: element.tagName, type: element instanceof HTMLInputElement ? element.type : "", fontFamily, width, height };
			}),
		};
	});
	const reading = sizes.controls.find(({ tag }) => tag === "P");
	const code = sizes.controls.find(({ tag }) => tag === "CODE");
	expect(reading?.fontFamily).toContain("system-ui");
	expect(code?.fontFamily).toContain("monospace");
	for (const control of sizes.controls.filter(({ tag, type }) => !["P", "CODE"].includes(tag) && type !== "checkbox")) {
		expect(control.fontFamily, control.tag).toBe(reading?.fontFamily);
		expect(control.width, control.tag).toBeGreaterThanOrEqual(24);
		expect(control.height, control.tag).toBeGreaterThanOrEqual(24);
	}
	const checkbox = sizes.controls.find(({ type }) => type === "checkbox");
	expect(checkbox?.width, "the native checkbox stays compact").toBeLessThanOrEqual(20);
	expect(checkbox?.height, "and it doesn't expand to the target size").toBeLessThanOrEqual(20);
	expect(sizes.checkboxTargetHeight).toBeGreaterThanOrEqual(24);
	expect(sizes.fieldCheckbox.width, "the slotted checkbox stays compact").toBeLessThanOrEqual(20);
	expect(sizes.fieldCheckbox.height, "the slotted checkbox doesn't expand to the target size").toBeLessThanOrEqual(20);
	expect(sizes.fieldTargetHeight, "the field name remains a usable pointer target").toBeGreaterThanOrEqual(24);
});

test("draws a button by its class and its state alone: one fill for each that is pressed, open or its form's action, and a link or a text without a box that keeps its target", async () => {
	const looks = await mounted.page.evaluate((style) => {
		const host = document.createElement("section");
		host.attachShadow({ mode: "open" }).innerHTML = `<style>${style}</style>
			<button id="plain">a</button><button id="primary" class="primary">a</button><button id="pressed" aria-pressed="true">a</button><button id="open" class="pane-icon" aria-expanded="true">a</button>
			<button id="off" class="primary" disabled>a</button><button id="link" class="link">a</button><button id="held" class="link" aria-pressed="true">a</button><button id="title" class="text" aria-expanded="true">a</button>`;
		document.body.append(host);
		const shown = Object.fromEntries(
			[...(host.shadowRoot?.querySelectorAll("button") ?? [])].map((button) => {
				const { backgroundColor, borderTopWidth, fontWeight } = getComputedStyle(button);
				return [button.id, { fill: backgroundColor, border: borderTopWidth, bold: Number(fontWeight) >= 600, high: button.getBoundingClientRect().height }];
			}),
		);
		host.remove();
		return shown;
	}, SHU_BASE);
	const [plain, filled] = [looks.plain?.fill, looks.primary?.fill];
	expect(filled).not.toBe(plain);
	expect([looks.pressed?.fill, looks.open?.fill, looks.off?.fill]).toEqual([filled, filled, plain]);
	expect([looks.link?.border, looks.link?.bold, looks.held?.bold, looks.held?.fill === looks.link?.fill]).toEqual(["0px", false, true, true]);
	expect([looks.title?.border, looks.title?.fill === looks.link?.fill], "the title of an open pane reads as its text").toEqual(["0px", true]);
	expect(Object.values(looks).filter(({ high }) => high < 24)).toEqual([]);
});

test("keeps pointer targets at least 24 pixels when scaled down and provides 44-pixel targets for touch", async () => {
	await mounted.page.locator("html").evaluate((root) => root.style.setProperty("--shu-scale", "0.5"));
	const pointer = await mounted.page.getByRole("button").boundingBox();
	expect(pointer?.width).toBeGreaterThanOrEqual(24);
	expect(pointer?.height).toBeGreaterThanOrEqual(24);
	const browser = mounted.page.context().browser();
	if (browser === null) throw new Error("The control test doesn't hold its browser");
	const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
	try {
		const page = await context.newPage();
		await page.goto(mounted.url);
		await showControls(page);
		const [touch, checkbox, checkboxTarget, fieldCheckbox, fieldTarget] = await Promise.all([
			page.getByRole("button").boundingBox(),
			page.getByRole("checkbox").nth(0).boundingBox(),
			page.locator("#checkbox-target").boundingBox(),
			page.getByRole("checkbox").nth(1).boundingBox(),
			page.locator("#field-target").evaluate((host) => {
				const name = host.shadowRoot?.querySelector<HTMLElement>(".name");
				return name?.getBoundingClientRect().height;
			}),
		]);
		expect(touch?.width).toBeGreaterThanOrEqual(44);
		expect(touch?.height).toBeGreaterThanOrEqual(44);
		expect(checkbox?.width).toBeLessThanOrEqual(20);
		expect(checkbox?.height).toBeLessThanOrEqual(20);
		expect(checkboxTarget?.height).toBeGreaterThanOrEqual(44);
		expect(fieldCheckbox?.width).toBeLessThanOrEqual(20);
		expect(fieldCheckbox?.height).toBeLessThanOrEqual(20);
		expect(fieldTarget).toBeGreaterThanOrEqual(44);
	} finally {
		await context.close();
	}
});

test("disables native control animation and transitions when reduced motion changes", async () => {
	const browser = mounted.page.context().browser();
	if (browser === null) throw new Error("The control test doesn't hold its browser");
	const context = await browser.newContext({ reducedMotion: "no-preference" });
	try {
		const page = await context.newPage();
		await page.goto(mounted.url);
		await showControls(page);
		const button = page.getByRole("button");
		await button.evaluate((element) => {
			const root = element.getRootNode();
			if (!(root instanceof ShadowRoot)) throw new Error("The control doesn't hold its shadow root");
			const style = document.createElement("style");
			style.textContent = "@keyframes test-motion { to { opacity: 0.5; } }";
			root.appendChild(style);
			element.style.animation = "test-motion 1s linear infinite";
			element.style.transition = "opacity 1s";
			element.style.scrollBehavior = "smooth";
		});
		expect(await button.evaluate((element) => element.getAnimations().length)).toBeGreaterThan(0);
		await page.emulateMedia({ reducedMotion: "reduce" });
		expect(await button.evaluate((element) => element.getAnimations().length)).toBe(0);
		expect(await button.evaluate((element) => getComputedStyle(element).transitionProperty)).toBe("none");
		expect(await button.evaluate((element) => getComputedStyle(element).scrollBehavior)).toBe("auto");
	} finally {
		await context.close();
	}
});

test("doesn't draw a hidden element or a hidden view, whatever display its view's own rules give it", async () => {
	const drawn = await mounted.page.evaluate((style) => {
		const host = document.body.appendChild(document.createElement("section"));
		const root = host.attachShadow({ mode: "open" });
		root.innerHTML = `<style>${style}</style><p class="row" hidden>hidden</p><p class="row">shown</p>`;
		const rows = [...root.querySelectorAll(".row")].map((row) => row.checkVisibility());
		host.hidden = true;
		const read = { rows, host: host.checkVisibility() };
		host.remove();
		return read;
	}, `${SHU_BASE} :host { display: flex; } .row { display: flex; }`);
	expect(drawn).toEqual({ rows: [false, true], host: false });
});

test("gives a graph among text the height of its content where there is room, and in a pane as low as a phone's the height it can be read in, where the pane scrolls", async () => {
	const heights = (pane: number) =>
		mounted.page.evaluate(
			({ style, high }) => {
				const holder = document.body.appendChild(document.createElement("div"));
				holder.style.cssText = `height: ${high}px; overflow: auto`;
				const host = holder.appendChild(document.createElement("section"));
				const text = Array.from({ length: 10 }, (_, at) => `<div>line ${at}</div>`).join("");
				host.attachShadow({
					mode: "open",
				}).innerHTML = `<style>${style}</style><div class="text-part">${text}</div><div class="graph-part"></div><div class="text-part">${text}</div>`;
				const read = {
					parts: [...(host.shadowRoot?.querySelectorAll("[class]") ?? [])].map((part) => ({ high: part.clientHeight, clips: part.scrollHeight > part.clientHeight })),
					scrolls: holder.scrollHeight > holder.clientHeight,
				};
				holder.remove();
				return read;
			},
			{ style: `${SHU_BASE} :host { ${SHU_PANE_HEIGHT_CSS} ${GRAPH_CONTENT_H}: 400; } ${SHU_GRAPH_AMONG_TEXT_CSS}`, high: pane },
		);
	const [phone, screen] = [await heights(300), await heights(2000)];
	expect(phone.scrolls, "the low pane scrolls").toBe(true);
	expect(screen.scrolls, "the high pane doesn't").toBe(false);
	for (const { parts } of [phone, screen])
		expect(
			parts.map(({ clips }) => clips),
			"no part is cut",
		).toEqual([false, false, false]);
	expect(phone.parts[1]?.high, "the graph keeps its height").toBeGreaterThan(300);
	expect(screen.parts[1]?.high, "the graph is as high as its content and its controls, and no higher").toBe(192 + 400);
});

test("keeps each part of a view shorter than its content inside the view's box, with none over another", async () => {
	const { box, parts } = await mounted.page.evaluate((style) => {
		const host = document.body.appendChild(document.createElement("section"));
		const holder = document.body.insertBefore(document.createElement("div"), host);
		holder.style.height = "240px";
		holder.append(host);
		const long = Array.from({ length: 60 }, (_, at) => `<li>line ${at}</li>`).join("");
		host.attachShadow({
			mode: "open",
		}).innerHTML = `<style>${style}</style><div class="bounded-head">Head</div><ol class="bounded-body">${long}</ol><ol class="bounded-details">${long}</ol>`;
		const rectOf = (element: Element) => {
			const { top, bottom } = element.getBoundingClientRect();
			return { top, bottom, scrolls: element.scrollHeight > element.clientHeight };
		};
		const read = { box: rectOf(host), parts: [...(host.shadowRoot?.querySelectorAll("[class]") ?? [])].map(rectOf) };
		holder.remove();
		return read;
	}, `${SHU_BASE} ol { margin: 0; } :host { ${SHU_VIEWPORT_CSS} } ${SHU_BOUNDED_PARTS_CSS}`);
	expect(
		parts.map(({ scrolls }) => scrolls),
		"the body and the details scroll",
	).toEqual([false, true, true]);
	let end = box.top;
	for (const { top, bottom } of parts) {
		expect(top, "a part starts at the end of the part before it").toBeGreaterThanOrEqual(end - 1);
		expect(bottom - top, "a part is shown").toBeGreaterThan(10);
		end = bottom;
	}
	expect(end, "the last part ends inside the box").toBeLessThanOrEqual(box.bottom + 1);
});
