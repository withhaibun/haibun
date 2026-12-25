/** What a step does to the page: keys, text, fields, clicks, uploads, the window's size, the page's requests, its timeouts and its dialogs. */
import type { Dialog } from "playwright";
import type { TActionResult, TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { CLICK_MODE, REQUEST_STATE, type TClickMode, type TFindWay } from "../domains/web-playwright.js";
import { locatorOf, wayLocator } from "../derivations/locators.js";
import { pageTargetOf } from "../derivations/page-target.js";
import type { BrowserSession, TPageScope } from "./browser-session.js";
import { attempted, locateByDomain, locateWith } from "./locate.js";
import { PAGE_USE } from "./page-hold.js";

/** What a dialog the page opened holds, as the step that accepts it keeps it. */
type TDialogSays = { defaultValue: string; message: string; type: string };
const VISIBLE = "visible";

export const press = (session: BrowserSession, key: string): Promise<TActionResult> => attempted(`press "${key}"`, () => session.withPage((page) => page.keyboard.press(key)));

export const typeText = (session: BrowserSession, text: string): Promise<void> => session.withPage((page) => page.keyboard.type(text));

/** Enters `what` into a field: a select takes the option of that value, or else of that label, and any other field is filled. */
export const enterInto = (session: BrowserSession, what: string, field: TStepValue): Promise<TActionResult> =>
	attempted(`enter "${what}" into ${String(field.value)}`, () =>
		session.withScope(async (scope) => {
			const locator = locateByDomain(scope, field, session);
			if ((await locator.evaluate((element) => element.tagName.toLowerCase())) !== "select") return void (await locator.fill(what));
			await locator.selectOption({ value: what }).catch((byValue: unknown) =>
				locator.selectOption({ label: what }).catch((byLabel: unknown) => {
					throw new Error(`the select has no option whose value or label is "${what}": ${errorDetail(byValue)}; ${errorDetail(byLabel)}`);
				}),
			);
		}),
	);

export const selectOption = (session: BrowserSession, option: string, field: TStepValue): Promise<TActionResult> =>
	attempted(`select "${option}" for ${String(field.value)}`, () =>
		session.withScope(async (scope) => void (await locateByDomain(scope, field, session).selectOption({ label: option }))),
	);

/** Activates the target by pointer in the mode the step names: a single click, the double click a reader uses to select a word of the
 *  text the element shows, or, where accessibility is named, the element's HTML activation without moving focus. */
export const click = (session: BrowserSession, target: TStepValue, mode: TClickMode = CLICK_MODE.pointer): Promise<TActionResult> =>
	attempted(`click ${String(target.value)}${mode === CLICK_MODE.pointer ? "" : ` using ${mode}`}`, () =>
		session.withScope(async (scope) => {
			const located = locateByDomain(scope, target, session);
			if (mode === CLICK_MODE.double) {
				await located.waitFor({ state: VISIBLE });
				const at = await located.evaluate((element) => {
					const box = element.getBoundingClientRect();
					const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
					for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
						const match = /\S+/.exec(node.textContent ?? "");
						if (match === null) continue;
						const range = document.createRange();
						range.setStart(node, match.index);
						range.setEnd(node, match.index + match[0].length);
						const word = range.getBoundingClientRect();
						if (word.width > 0 && word.height > 0) return { x: word.left - box.left + word.width / 2, y: word.top - box.top + word.height / 2 };
					}
					return undefined;
				});
				return located.dblclick(at === undefined ? undefined : { position: at });
			}
			if (mode === CLICK_MODE.accessibility) {
				await located.waitFor({ state: VISIBLE });
				if (!(await located.isEnabled())) throw new Error("the element is disabled, so it can't be activated. Enable it first.");
				await located.evaluate((element) => {
					if (!(element instanceof HTMLElement)) throw new Error("accessibility activation requires an HTML element");
					element.click();
				});
				return;
			}
			await located.click();
		}),
	);

/** A point of an element, as the shares of its width and of its height from its top left corner. */
export type TPointIn = { across: number; down: number };

/** Returns the page's pixel at `at` in the first element a target locates, and the element. Throws where the element isn't shown. */
async function pointerAt(session: BrowserSession, scope: TPageScope, target: TStepValue, at: TPointIn) {
	const located = locateByDomain(scope, target, session).first();
	const box = await located.boundingBox();
	if (box === null) throw new Error(`${String(target.value)} isn't visible, so the pointer can't be moved to it`);
	return { mouse: located.page().mouse, x: box.x + box.width * at.across, y: box.y + box.height * at.down };
}

/** Turns the wheel by `deltaY` pixels with the pointer at `at` in the element a target locates, as a reader zooming toward that point does. */
export const wheelOver = (session: BrowserSession, target: TStepValue, deltaY: number, at: TPointIn): Promise<TActionResult> =>
	attempted(`wheel ${deltaY} over ${String(target.value)}`, () =>
		session.withScope(async (scope) => {
			const { mouse, x, y } = await pointerAt(session, scope, target, at);
			await mouse.move(x, y);
			await mouse.wheel(0, deltaY);
		}),
	);

/** The pointer moves a drag makes between its press and its release, so a page that follows the pointer reads a drag, not a jump. */
const DRAG_MOVES = 10;

/** Presses at `at` in the element a target locates, moves the pointer by `dx` and `dy` pixels, and releases, as a reader dragging does. */
export const dragOver = (session: BrowserSession, target: TStepValue, at: TPointIn, dx: number, dy: number): Promise<TActionResult> =>
	attempted(`drag ${String(target.value)} by ${dx},${dy}`, () =>
		session.withScope(async (scope) => {
			const { mouse, x, y } = await pointerAt(session, scope, target, at);
			await mouse.move(x, y);
			await mouse.down();
			await mouse.move(x + dx, y + dy, { steps: DRAG_MOVES });
			await mouse.up();
		}),
	);

/** Moves the pointer over the element a target locates, as a reader pointing at it does; the pointer leaves it for the next target. */
export const hoverOver = (session: BrowserSession, target: TStepValue): Promise<TActionResult> =>
	attempted(`hover over ${String(target.value)}`, () => session.withScope((scope) => locateByDomain(scope, target, session).first().hover()));

/** Waits for the first element a target locates: a page target the catalog declares until it is attached to the DOM,
 *  since a panel that shows the key states it before a reader takes it, and every other locator until it is visible. */
export const waitFor = (session: BrowserSession, target: TStepValue): Promise<TActionResult> =>
	attempted(`wait for ${String(target.value)}`, () =>
		session.withScope(async (scope) => {
			const row = locatorOf(target);
			const { targets } = session;
			const { finds } = pageTargetOf(row, String(target.value), row.exact, targets);
			const attached = "concern" in finds && targets[finds.concern] !== undefined;
			await locateByDomain(scope, target, session)
				.first()
				.waitFor({ state: attached ? "attached" : VISIBLE });
		}, PAGE_USE.read),
	);

/** Waits until the first element a target locates is gone: detached or hidden, so a page that took it away is proved at once. */
export const waitGone = (session: BrowserSession, target: TStepValue): Promise<TActionResult> =>
	attempted(`wait until ${String(target.value)} is gone`, () =>
		session.withScope((scope) => locateByDomain(scope, target, session).first().waitFor({ state: "hidden" }), PAGE_USE.read),
	);

/** Turns the mouse wheel over the element a target locates, up by the element's own height, as a reader reading back does. */
export const scrollUpAScreen = (session: BrowserSession, target: TStepValue): Promise<TActionResult> =>
	attempted(`scroll ${String(target.value)} up a screen`, () =>
		session.withScope(async (scope) => {
			const located = locateByDomain(scope, target, session).first();
			await located.hover();
			await located.page().mouse.wheel(0, -(await located.evaluate((element) => element.clientHeight)));
		}),
	);

/** Clicks what a way finds. A click by way matches part of the element's text, as Playwright does by default. */
export const clickBy = (session: BrowserSession, target: string, way: TFindWay): Promise<TActionResult> =>
	attempted(`click "${target}" by ${way}`, () => session.withScope((scope) => locateWith(scope, wayLocator(way), target, false, session).click()));

export const blur = (session: BrowserSession, what: TStepValue): Promise<void> =>
	session.withScope((scope) => locateByDomain(scope, what, session).evaluate((element) => (element as HTMLElement).blur()));

export const uploadFile = (session: BrowserSession, file: string, selector: TStepValue): Promise<void> =>
	session.withScope((scope) => locateByDomain(scope, selector, session).setInputFiles(file));

export const resizeWindow = (session: BrowserSession, width: number, height: number): Promise<void> => session.withPage((page) => page.setViewportSize({ width, height }));

/** Blocks, holds without a response, or allows the page's requests to a URL glob, on the page rather than its context, so
 *  other pages of the context keep their requests. A held request is taken and left, as a page reading a site that stopped
 *  responding sees it. */
export const routeRequests = (session: BrowserSession, pattern: string, state: string): Promise<void> =>
	session.withPage(async (page) => {
		if (state === REQUEST_STATE.blocked) await page.route(pattern, (route) => route.abort());
		else if (state === REQUEST_STATE.unanswered) await page.route(pattern, () => undefined);
		else await page.unroute(pattern);
	});

export const setTimeouts = (session: BrowserSession, timeout: number): Promise<void> =>
	session.withPage((page) => {
		page.setDefaultTimeout(timeout);
		page.setDefaultNavigationTimeout(timeout);
	}, PAGE_USE.read);

/** Accepts each dialog the page opens from now, and keeps what it held through `keep`. */
export const acceptDialogs = (session: BrowserSession, keep: (said: TDialogSays) => void): Promise<void> =>
	session.withPage((page) => {
		page.on("dialog", async (dialog: Dialog) => {
			const said = { defaultValue: dialog.defaultValue(), message: dialog.message(), type: dialog.type() };
			await dialog.accept();
			keep(said);
		});
	});

/** Runs `run` within the element `container` locates, or within the document it shows where it is an iframe. `run`'s own
 *  call chain holds the scope, so the statement doesn't hold the page while it runs, and a call outside it doesn't act inside it.
 *  A container that isn't on the page refuses the statement by its way and value, and a statement refused within a container
 *  whose own tree slots in content from outside it states so, since a step within the container doesn't reach that content. */
export async function withinContainer<T>(session: BrowserSession, container: TStepValue, run: () => Promise<T>): Promise<T> {
	const source = `${locatorOf(container).domain} ${String(container.value)}`;
	// A step nested in the statement re-runs this context: the same container already holds the scope, so it isn't looked for
	// again, which would search it inside the document the first look entered.
	if (session.container?.source === source) return await run();
	// A container is found as any page target is, and a container nested in another is found within it. One read states its tag
	// and whether its own tree slots in content from outside it; the read runs in the page, so it holds its check itself.
	const found = await session.withScope(async (scope) => {
		const located = locateByDomain(scope, container, session);
		const read = await located
			.evaluate((element) => ({ tag: element.tagName, slotted: [...element.querySelectorAll("slot")].some((slot) => slot.assignedNodes({ flatten: true }).length > 0) }))
			.catch((error: unknown) => {
				throw new Error(`the container ${source} isn't on the page: ${errorDetail(error)}`);
			});
		return { located, ...read };
	}, PAGE_USE.read);
	const scope = found.tag === "IFRAME" ? found.located.contentFrame().locator(":root") : found.located;
	const result = await session.withinScope({ scope, source }, run);
	if (!found.slotted || !isRefused(result)) return result;
	return { ...result, errorMessage: `${result.errorMessage}. ${slottedContentNote(source)}` };
}

/** Whether a result is a refused statement's, which states why. */
const isRefused = <T>(result: T): result is T & { ok: false; errorMessage: string } =>
	typeof result === "object" && result !== null && "ok" in result && result.ok === false && "errorMessage" in result && typeof result.errorMessage === "string";

/** What a refusal within the container `source` adds where the container slots in content from outside its own tree. */
export const slottedContentNote = (source: string): string =>
	`The container ${source} shows slotted content that belongs to another element, and a step scoped to the container can't find that content. Use the element that the content belongs to as the container`;
