/**
 * The graph's head in a real browser, at the width of a column: its controls stay where they are while what the graph states
 * of itself changes. The counts and the latest step change as records arrive. A browser dispatches a click to the element
 * that holds both the press and the release, so a control that moves between them doesn't receive the click.
 */
import { beforeAll, expect, test } from "vitest";
import { Access, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import type { TCluster } from "@haibun/core/lib/quad-types.js";
import type { TGraphPresenter } from "../../ports.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { SETTINGS_GROUP, SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import type { ShuColumnPane } from "../../components/shu-column-pane.js";
import { SETTINGS_GROUP_NAMES } from "./view-head.js";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";

const VIEW = "shu-polymorphic-graph-view";
/** A column's width, where the head's controls and what the graph states of itself share the head. */
const COLUMN = { width: 425, height: 700 };
/** A column narrower than a row of the settings' controls. */
const NARROW = 260;
const FEW = quadsNamed(["e-1", "e-2"]);
const MANY_IDS = Array.from({ length: 40 }, (_, at) => `e-${at}`);
const MANY = quadsNamed(MANY_IDS);
/** A step whose line is longer than the head is wide, as a feature's lines are. */
const STEP = "s-1";
const STEP_LINE = `save the scene of graph "shu-column-pane[column-type='${VIEW}']" as "connections by kind"`;
const STEPS: TQuadFed[] = [{ subject: STEP, namedGraph: SEQ_PATH_LABEL, predicate: "stepText", object: STEP_LINE, timestamp: 1, accessLevel: Access.confidential }];
const cluster = (type: string, subjects: string[], omittedCount: number, displayLabels: Record<string, string>): TCluster => ({
	type,
	totalCount: subjects.length + omittedCount,
	sampledCount: subjects.length,
	omittedCount,
	sampledSubjects: subjects,
	displayLabels,
});

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage({ external: true, box: COLUMN });
	return () => mounted.close();
}, 90_000);

/** Gives the graph its quads and clusters as its host does, and waits until the graph rests and states `stated` of itself. */
async function show(quads: TQuadFed[], clusters: TCluster[], stated: string): Promise<void> {
	await mounted.page.evaluate(
		({ view, fed, by }) => (document.querySelector(view) as unknown as TGraphPresenter & { setQuads(q: unknown[], c: unknown[]): void }).setQuads(fed, by),
		{ view: VIEW, fed: quads, by: clusters },
	);
	await mounted.atRest();
	await mounted.page.waitForFunction(({ view, text }) => document.querySelector(`${view} #polymorphic-counts`)?.textContent.includes(text), { view: VIEW, text: stated });
}

/** Where each control of the head is, by its page target, and where the graph below the head starts. */
const placed = (): Promise<Record<string, string>> =>
	mounted.page.evaluate((view) => {
		const at = (el: Element): string => {
			const r = el.getBoundingClientRect();
			return `${r.x},${r.y} ${r.width}x${r.height}`;
		};
		const controls = [...document.querySelectorAll<HTMLElement>(`${view} .view-controls [data-concern]`)].map((el) => [
			`${el.dataset.concern} ${el.dataset.concernKey ?? ""}`,
			at(el),
		]);
		const graph = document.querySelector(`${view} .graph-area`);
		if (graph === null) throw new Error(`${view} doesn't render its graph area`);
		return Object.fromEntries([...controls, ["graph", at(graph)]]);
	}, VIEW);

test("keeps every control of the head and the graph below it in place while the counts and the latest step change", { timeout: 90_000 }, async () => {
	await show(FEW, [cluster("Email", ["e-1", "e-2"], 0, {})], "2 nodes");
	const before = await placed();
	const omitted = 12_345;
	const clusters = [cluster("Email", MANY_IDS, omitted, {}), cluster(SEQ_PATH_LABEL, [STEP], 0, { [STEP]: STEP_LINE })];
	await show([...MANY, ...STEPS], clusters, `${omitted} records omitted`);
	expect(await mounted.page.locator(`${VIEW} #polymorphic-step`).textContent(), "the graph states its latest step").toBe(STEP_LINE);
	expect(await placed()).toEqual(before);
	expect(mounted.errors()).toEqual([]);
});

test("opens the filter, whose limit shows them, from what the graph states it omits", { timeout: 90_000 }, async () => {
	await show(MANY, [cluster("Email", MANY_IDS, 12_345, {})], "12345 records omitted");
	const limit = mounted.page.locator(`${VIEW} ${concernSelector({ concern: SHU_CONCERNS["graph-filter-limit"] })}`);
	expect(await limit.isVisible(), "the filter is closed").toBe(false);
	await mounted.page.locator(`${VIEW} ${concernSelector({ concern: SHU_CONCERNS["polymorphic-omitted"] })}`).click();
	await limit.waitFor({ state: "visible" });
	await limit.press("End");
	expect(await limit.getAttribute("aria-valuetext"), "the limit reaches the class's count").toBe(String(MANY_IDS.length + 12_345));
	await mounted.page.locator(`${VIEW} ${concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: SETTINGS_GROUP.filters })}`).click();
});

test("states no record of a type the reader hid as omitted, since a higher limit wouldn't show it", { timeout: 90_000 }, async () => {
	const visibility = (visible: boolean) =>
		mounted.page.evaluate(
			({ view, type, on }) =>
				(document.querySelector(`${view} shu-graph-filter`) as unknown as { setTypeVisibility(types: readonly string[], visible: boolean): void }).setTypeVisibility([type], on),
			{ view: VIEW, type: "Note", on: visible },
		);
	const notes: TQuadFed[] = [{ subject: "n-1", namedGraph: "Note", predicate: "name", object: "n-1", timestamp: 0, accessLevel: Access.confidential }];
	await show([...FEW, ...notes], [cluster("Email", ["e-1", "e-2"], 3, {}), cluster("Note", ["n-1"], 40, {})], "43 records omitted");
	await visibility(false);
	await mounted.page.waitForFunction((view) => document.querySelector(`${view} #polymorphic-counts`)?.textContent.startsWith("3 records omitted"), VIEW, { timeout: 10_000 });
	await visibility(true);
});

test("shows a short latest step whole on the status line, where the counts give way to it", { timeout: 90_000 }, async () => {
	const line = "take a screenshot";
	const clusters = [cluster("Email", MANY_IDS, 12_345, {}), cluster(SEQ_PATH_LABEL, [STEP], 0, { [STEP]: line })];
	const steps: TQuadFed[] = [{ subject: STEP, namedGraph: SEQ_PATH_LABEL, predicate: "stepText", object: line, timestamp: 2, accessLevel: Access.confidential }];
	await show([...MANY, ...steps], clusters, "12345 records omitted");
	const chip = await mounted.page.evaluate((view) => {
		const el = document.querySelector<HTMLElement>(`${view} #polymorphic-step`);
		if (el === null) throw new Error(`${view} doesn't render its latest step`);
		return { text: el.textContent, whole: el.scrollWidth <= el.clientWidth };
	}, VIEW);
	expect(chip).toEqual({ text: line, whole: true });
});

test("states a refusal whole across the head", { timeout: 90_000 }, async () => {
	// The sample holds the latest step without its label, which the view refuses to state, naming the step by an id wider than the head.
	const step = `1766600000000-${"1.".repeat(40)}1`;
	const steps: TQuadFed[] = [{ subject: step, namedGraph: SEQ_PATH_LABEL, predicate: "stepText", object: STEP_LINE, timestamp: 3, accessLevel: Access.confidential }];
	await show([...FEW, ...steps], [cluster("Email", ["e-1", "e-2"], 0, {}), cluster(SEQ_PATH_LABEL, [step], 0, {})], "3 nodes");
	const refusal = await mounted.page.evaluate((view) => {
		const widthOf = (selector: string): number => document.querySelector(`${view} ${selector}`)?.getBoundingClientRect().width ?? 0;
		const el = document.querySelector(`${view} shu-refusal`);
		return { across: widthOf("shu-refusal") === widthOf(".view-status"), whole: el !== null && el.scrollWidth <= el.clientWidth };
	}, VIEW);
	expect(refusal).toEqual({ across: true, whole: true });
});

test("names each control of the head by its operation and states whether each settings group is open", async () => {
	const named = await mounted.page.evaluate(
		(view) =>
			[...document.querySelectorAll<HTMLButtonElement>(`${view} .view-head button`)].map((b) => ({
				concern: b.dataset.concern,
				name: b.getAttribute("aria-label"),
				expanded: b.getAttribute("aria-expanded"),
			})),
		VIEW,
	);
	expect(
		named.filter(({ name }) => name === null || name.length < 4),
		"a control named by its glyph alone",
	).toEqual([]);
	expect(named.filter(({ expanded }) => expanded !== null).length, "the settings groups that state they are open or closed").toBe(3);
});

test("gives every button of a graph and of the pane beside it an accessible name", { timeout: 90_000 }, async () => {
	const { page, close } = await mountPolymorphicPage({ column: true });
	try {
		await page.evaluate(({ type, pane }) => document.dispatchEvent(new CustomEvent(type, { detail: { pane } })), {
			type: SHU_EVENT.PANE_OPEN,
			pane: { paneType: "entity", persistedAs: "Email", id: "e-1" },
		});
		await page.locator(`${SHU_TAG.COLUMN_PANE} .record-details, ${SHU_TAG.COLUMN_PANE} .entity-content`).first().waitFor();
		await page.evaluate((tag) => (document.querySelector(tag) as ShuColumnPane).applyTapAction("inspect"), SHU_TAG.COLUMN_PANE);
		await page.locator(`${SHU_TAG.COLUMN_PANE} ${concernSelector({ concern: SHU_CONCERNS["pane-declaration"] })}`).waitFor();
		const buttons = await page.locator("button:visible").all();
		// The snapshot is what assistive technology reads: a button inside a part hidden from it reads as nothing.
		const read = await Promise.all(buttons.map(async (button) => ({ read: await button.ariaSnapshot(), button: await button.evaluate((el) => el.outerHTML.slice(0, 200)) })));
		expect(read.length, "the graph's controls and the pane's").toBeGreaterThan(12);
		expect(read.filter((each) => !/^- '?button "[^"]/.test(each.read))).toEqual([]);
	} finally {
		await close();
	}
});

test("keeps each control of the head within a view narrower than one row of them", async () => {
	const outside = await mounted.page.evaluate((view) => {
		const host = document.querySelector<HTMLElement>(view);
		if (host === null) throw new Error(`the page doesn't hold ${view}`);
		host.style.width = "260px";
		const { right } = host.getBoundingClientRect();
		const past = [...host.querySelectorAll<HTMLElement>(".view-head button")].filter((control) => control.getBoundingClientRect().right > right).map((control) => control.title);
		host.style.width = "";
		return past;
	}, VIEW);
	expect(outside).toEqual([]);
});

test("keeps every control of each settings group within a narrow column", { timeout: 90_000 }, async () => {
	await show([...MANY, ...STEPS], [cluster("Email", MANY_IDS, 12_345, {}), cluster(SEQ_PATH_LABEL, [STEP], 0, { [STEP]: STEP_LINE })], "12345 records omitted");
	const groups = SETTINGS_GROUP_NAMES.map((group) => ({ group, selector: concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: group }) }));
	for (const { group, selector } of groups) {
		const opener = mounted.page.locator(`${VIEW} ${selector}`);
		await opener.click();
		for (const width of [NARROW, 390]) {
			const { shown, past } = await mounted.page.evaluate(
				({ view, width }) => {
					const host = document.querySelector<HTMLElement>(view);
					if (host === null) throw new Error(`the page doesn't hold ${view}`);
					host.style.width = `${width}px`;
					const { right } = host.getBoundingClientRect();
					const within = (root: ParentNode): HTMLElement[] =>
						[...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => [el, ...(el.shadowRoot === null ? [] : within(el.shadowRoot))]);
					const controls = [...host.querySelectorAll(".settings-area, shu-graph-filter")]
						.flatMap((row) => [...within(row), ...(row.shadowRoot === null ? [] : within(row.shadowRoot))])
						.filter((el) => el.matches("input, select, button, a, .name") && el.getClientRects().length > 0);
					const past = controls
						.filter((el) => el.getBoundingClientRect().right > right)
						.map((el) => `${el.tagName} ${el.dataset.concern ?? el.textContent.trim()} ${el.getBoundingClientRect().right - right}`);
					host.style.width = "";
					return { shown: controls.length, past };
				},
				{ view: VIEW, width },
			);
			expect(shown, `the controls of ${group}`).toBeGreaterThan(1);
			expect(past, `${group} at ${width} pixels`).toEqual([]);
		}
		await opener.click();
	}
});
