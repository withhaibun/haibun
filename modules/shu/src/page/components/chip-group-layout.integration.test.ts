/**
 * A chip group's one layout, read in a real browser. jsdom computes no layout from a component's own styles, so what the row is drawn with, the
 * two columns, the width of the name column, where the content column begins, where a row's trailing control ends, what opening a chip adds to
 * the row, and whether a chip keeps its width when the selection moves, are measured here, where the styles the component adopts are applied.
 */
import { beforeAll, expect, test, vi } from "vitest";
import { builtEntry, openTestPage, type TTestPage } from "../../test/test-page.js";
import { SHU_TOKENS } from "./styles.js";
import { fileURLToPath } from "node:url";

/** The name column every row is drawn with, in `em` of the row's own type, and the smallest height a chip may stand at. */
const NAME_EM = 12;
const TARGET = 24;

type TBox = { x: number; y: number; w: number; h: number };
/** One row of the page as the browser lays it out. */
type TRow = {
	fontPx: number;
	namePx: number;
	contentPx: number;
	host: TBox;
	content: TBox;
	trailingRight: number | null;
	chipHeight: number;
	stated: boolean;
	chips: { id: string; box: TBox; state: number }[];
	band: TBox | null;
};

let mounted: TTestPage;

beforeAll(async () => {
	const bundle = await builtEntry(fileURLToPath(new URL("./shu-chip-group.ts", import.meta.url)));
	mounted = await openTestPage(
		(url, response) => {
			if (url === "/chip-group.js") {
				response.writeHead(200, { "content-type": "text/javascript" }).end(bundle);
				return true;
			}
			if (url !== "/") return false;
			response.writeHead(200, { "content-type": "text/html" }).end(`<style>${SHU_TOKENS}</style><body><script type="module" src="/chip-group.js"></script></body>`);
			return true;
		},
		{ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1 },
	);
	await mounted.page.goto(mounted.url);
	await mounted.page.waitForFunction(() => customElements.get("shu-chip-group") !== undefined);
	return () => mounted.close();
}, 60_000);

/** Adds two rows of the same chips, the first named wide and holding a trailing control, the second named narrow, under the given keys. */
const mountRows = (wideKey: string, narrowKey: string): Promise<unknown> =>
	mounted.page.evaluate(
		({ wide, narrow }: { wide: string; narrow: string }) => {
			const build = (key: string, name: string, trailing: boolean): void => {
				const el = document.createElement("shu-chip-group") as HTMLElement & {
					name: string;
					countShows: string;
					chips: unknown[];
					open: string | null;
					onOpen: (id: string) => void;
					renderPanel: () => string;
				};
				el.name = name;
				el.countShows = "drawn-of-total";
				el.chips = ["Email", "Maple", "Note"].map((label) => ({ id: label, label, checked: true, controls: { narrowedBy: [] } }));
				el.onOpen = (id: string) => {
					el.open = id;
				};
				el.renderPanel = () => "the chip's own controls";
				if (trailing) {
					const button = document.createElement("button");
					button.slot = "trailing";
					button.textContent = "show every record";
					el.append(button);
				}
				document.body.append(el);
				(window as unknown as Record<string, unknown>)[key] = el;
			};
			build(wide, "classes · shown/total", true);
			build(narrow, "sample", false);
		},
		{ wide: wideKey, narrow: narrowKey },
	);

/** Reads the row the browser holds under `key`, as the browser lays it out. */
const readRow = (key: string): Promise<TRow> =>
	mounted.page.evaluate((name: string) => {
		const box = (el: Element): TBox => {
			const r = el.getBoundingClientRect();
			return { x: r.x, y: r.y, w: r.width, h: r.height };
		};
		const el = (window as unknown as Record<string, HTMLElement>)[name];
		if (el === undefined) throw new Error(`the page holds no row ${name}`);
		const shadow = el.shadowRoot;
		if (shadow === null) throw new Error(`${name} holds no shadow root to measure`);
		const style = getComputedStyle(shadow.host);
		const [namePx = 0, contentPx = 0] = style.gridTemplateColumns.split(" ").map((px) => Math.round(parseFloat(px)));
		const trailing = el.querySelector('[slot="trailing"]');
		const chip = shadow.querySelector(".chip");
		const content = shadow.querySelector(".content");
		if (chip === null || content === null) throw new Error(`${name} draws no chip and no content column`);
		return {
			fontPx: parseFloat(style.fontSize),
			namePx,
			contentPx,
			host: box(shadow.host),
			content: box(content),
			trailingRight: trailing === null ? null : Math.round(trailing.getBoundingClientRect().right),
			chipHeight: box(chip).h,
			stated: shadow.host.hasAttribute("data-stated"),
			chips: [...shadow.querySelectorAll(".chip")].map((one) => {
				const state = one.querySelector(".state");
				if (state === null) throw new Error(`the chip ${one.getAttribute("data-chip")} holds no state slot`);
				return { id: String(one.getAttribute("data-chip")), box: box(one), state: Math.round(box(state).w) };
			}),
			band: shadow.querySelector(".folder-body") === null ? null : box(shadow.querySelector(".folder-body") as Element),
		} as TRow;
	}, key);

/** Sets which chip of the row is the page's selected one and which holds its panel open, and waits for the row to draw again. */
const setStates = (key: string, states: { selected?: string; open?: string | null }): Promise<unknown> =>
	mounted.page.evaluate(
		({ key, selected, open }: { key: string; selected?: string; open?: string | null }) => {
			const el = (window as unknown as Record<string, HTMLElement & { chips: { id: string; selected?: boolean }[]; open: string | null; updateComplete: Promise<unknown> }>)[key];
			if (el === undefined) throw new Error(`the page holds no row ${key}`);
			el.chips = el.chips.map((chip) => ({ ...chip, selected: chip.id === selected }));
			el.open = open ?? null;
			return el.updateComplete;
		},
		{ key, ...states },
	);

/** The read of one chip of a row, by its id. */
const chipOf = (row: TRow, id: string): { id: string; box: TBox; state: number } => {
	const found = row.chips.find((one) => one.id === id);
	if (found === undefined) throw new Error(`the row draws no chip ${id}`);
	return found;
};

const close = (a: number, b: number): boolean => Math.abs(a - b) <= 1;

test("draws a wide and a narrow row on the same two columns, and ends the row's trailing control at the content column's right edge", async () => {
	await mountRows("wide", "narrow");
	await setStates("wide", {});
	await setStates("narrow", {});
	const wide = await readRow("wide");
	const narrow = await readRow("narrow");
	for (const [name, row] of [
		["wide", wide],
		["narrow", narrow],
	] as [string, TRow][]) {
		expect(row.namePx, `${name}'s name column is ${NAME_EM}em of its own type`).toBe(Math.round(NAME_EM * row.fontPx));
		expect(close(row.contentPx, row.host.w - (row.content.x - row.host.x)), `${name}'s content column holds everything the name column and the column gap leave`).toBe(true);
		expect(row.chipHeight, `${name}'s chip stands at the pointer target height`).toBeGreaterThanOrEqual(TARGET);
	}
	expect(narrow.namePx, "a narrow name column takes the width a wide one takes, so the content columns begin at one place").toBe(wide.namePx);
	expect(close(wide.content.x, narrow.content.x), "both content columns begin at the same x").toBe(true);
	expect(wide.content.x - wide.host.x - wide.namePx, "one column gap stands between the two columns of every row").toBe(narrow.content.x - narrow.host.x - narrow.namePx);
	const trailingRight = wide.trailingRight;
	if (trailingRight === null) throw new Error("the wide row holds no trailing control to measure");
	expect(close(trailingRight, wide.host.x + wide.host.w), "the row's trailing control stands at the content column's right edge").toBe(true);
});

test("keeps every chip on the line it was drawn on while one chip opens its panel, and draws the panel as a band under the content column", async () => {
	await mountRows("openRow", "quietRow");
	await setStates("openRow", {});
	const before = await readRow("openRow");
	await setStates("openRow", { open: "Email" });
	const after = await readRow("openRow");
	expect(after.band, "the open chip's panel is drawn").not.toBeNull();
	expect(
		after.chips.map(({ id, box }) => (close(box.y, chipOf(before, id).box.y) ? null : id)).filter((id) => id !== null),
		"the panel stands on a line of its own, so no chip is pushed off the line it was drawn on",
	).toEqual([]);
	const band = after.band;
	if (band === null) throw new Error("the open chip draws no panel band");
	expect(close(band.x, after.content.x), "the band stands under the content column alone").toBe(true);
	expect(close(band.w, after.content.w), "and it holds the column's width").toBe(true);
	expect(band.y, "the band stands below the row's chips").toBeGreaterThanOrEqual(Math.max(...after.chips.map(({ box }) => box.y + box.h)));
});

test("reserves the state word across the row once one chip states a word, so a chip that states no word keeps its width", async () => {
	await mountRows("moving", "still");
	await setStates("moving", {});
	const unstated = await readRow("moving");
	expect(unstated.stated, "a row whose chips state no word reserves none").toBe(false);
	expect(
		unstated.chips.every(({ state }) => state === 0),
		"no chip holds a state slot while the row states no word",
	).toBe(true);
	await setStates("moving", { selected: "Email" });
	const first = await readRow("moving");
	expect(first.stated, "a row whose chips state a word reserves the word for every chip of the row").toBe(true);
	const reserved = first.chips.filter(({ id }) => id !== "Email").map(({ state }) => state);
	expect(new Set(reserved).size, "every chip that states no word holds the same reserved slot").toBe(1);
	expect(reserved[0] ?? 0, "and the reservation is room, not nothing").toBeGreaterThan(0);
	expect(chipOf(first, "Email").state, "the chip that states the word holds at least that slot").toBeGreaterThanOrEqual(reserved[0] ?? 0);
	await setStates("moving", { selected: "Maple" });
	const moved = await readRow("moving");
	expect(chipOf(moved, "Maple").state, "the word's slot travels to the chip that states it, at the width it had").toBe(chipOf(first, "Email").state);
	expect(close(chipOf(moved, "Note").box.w, chipOf(first, "Note").box.w), "a chip that states no word keeps its width when the selection moves").toBe(true);
});

test("spaces the fields a chip's panel draws further apart than a name from its control", async () => {
	await mountRows("fields", "other");
	const gaps = await mounted.page.evaluate(async () => {
		const el = (window as unknown as Record<string, HTMLElement & { open: string; renderPanel: () => unknown; updateComplete: Promise<unknown> }>).fields;
		if (el === undefined) throw new Error("the page holds no row fields");
		const panel = document.createElement("span");
		el.renderPanel = () => panel;
		el.open = "Email";
		await el.updateComplete;
		const content = el.shadowRoot?.querySelector(".folder-body");
		if (content === null || content === undefined) throw new Error("the open chip draws no panel");
		panel.className = "field-row";
		panel.innerHTML = "<span>a</span><span>b</span>";
		const [first, second] = [...panel.children].map((field) => field.getBoundingClientRect());
		if (first === undefined || second === undefined) throw new Error("the panel holds no two fields");
		return { between: second.x - first.right, within: parseFloat(getComputedStyle(el).getPropertyValue("--shu-space-1")) || 2 };
	});
	expect(gaps.between).toBeGreaterThan(gaps.within * 4);
});

test("previews the chip the pointer moves onto until either leaves, and not a chip that the layout moves under a pointer that rests", async () => {
	const { page } = mounted;
	await mountRows("pointed", "unpointed");
	await setStates("pointed", {});
	await page.evaluate(() => {
		const held = window as unknown as { pointed: { onPreview: (id: string | null) => void }; previewed: (string | null)[] };
		held.previewed = [];
		held.pointed.onPreview = (id) => held.previewed.push(id);
		// A page that draws frames, as one with a graph does, enters whatever comes under a pointer that rests.
		const draw = (): number => requestAnimationFrame(draw);
		draw();
	});
	const previewed = (): Promise<(string | null)[]> => page.evaluate(() => (window as unknown as { previewed: (string | null)[] }).previewed);
	const underPointer = (id: string): Promise<unknown> =>
		page.waitForFunction((id) => (window as unknown as { pointed: HTMLElement }).pointed.shadowRoot?.querySelector(".chip:hover")?.getAttribute("data-chip") === id, id);
	const row = await readRow("pointed");
	const [from, to] = [chipOf(row, "Email").box, chipOf(row, "Maple").box];
	await page.mouse.move(from.x + 2, from.y + 2);
	expect(await previewed()).toEqual(["Email"]);
	await page.evaluate((px) => ((window as unknown as { pointed: HTMLElement }).pointed.style.marginLeft = `${px}px`), from.x - to.x);
	await underPointer("Maple");
	expect(await previewed(), "the row moved, and the pointer didn't").toEqual(["Email", null]);
	await page.mouse.move(from.x + 3, from.y + 2);
	expect(await previewed(), "the pointer moved onto the chip").toEqual(["Email", null, "Maple"]);
	await page.evaluate(() => {
		const { pointed } = window as unknown as { pointed: { chips: { id: string }[] } };
		pointed.chips = pointed.chips.filter(({ id }) => id !== "Maple");
	});
	await vi.waitFor(async () => expect(await previewed(), "the chip left the row").toEqual(["Email", null, "Maple", null]));
});
