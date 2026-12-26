/**
 * The faults a page draws, read after each line of a feature: the elements of the targets a module declares as faults. A fault is
 * identified by its element, which a view may draw again with other words, and by its component and its cause: its component is the
 * target of the nearest element that states one above the fault, or above the host of the shadow root that holds it, and its cause
 * is the text it shows, so the elements of one cause in one view are one fault. A line reads a fault where a target it located is the
 * fault's element, the host of the shadow root that holds it, or another element of that shadow root; a line that waits for a target
 * to be gone reads the fault of that target that left during the line. A fault is judged when it leaves the page or at the feature's
 * last line, whichever is first, and fails that line where no line read it. A fault drawn and withdrawn within one line isn't read,
 * since the page is read at a line's end.
 */
import type { ElementHandle, Frame, Page } from "playwright";
import { CONCERN_ATTRIBUTE, concernSelector, keyedTargetOf, writtenTargetOf, type TWrittenTarget } from "@haibun/core/lib/domains/domain-definition.js";
import type { TFeatureStep, TResolvedFeature } from "@haibun/core/lib/steps/domains/stepper.js";
import { placeInFeature } from "@haibun/core/lib/domains/protocol.js";
import { lastLinePlace } from "@haibun/core/lib/actuality/derivations/line-places.js";
import type { TPageTargets } from "../derivations/page-target.js";
import { readText } from "./composed-text.js";
import type { TLocatedTarget } from "./locate.js";

/** A fault no line read, as its failure states it: its cause, its component, the line after which the page first drew it, and the
 *  target a line reads to expect it. */
export type TUnreadFault = { cause: string; component: string; after: string; target: string };

/** The failure of a line after which a fault that no line read left the page, or of the feature's last line where it stays. */
export const unreadFaultSaid = ({ cause, component, after, target }: TUnreadFault): string =>
	`the page drew "${cause}" in ${component} after "${after}", and no line reads it. Read it with ${target}, or repair what draws it`;

/** The component a fault is drawn in where no element above it states a target. */
export const NO_COMPONENT = "the page";

/** A fault's element as one read of the page finds it: its cause, its component, its concern and key, the targets near it that read it
 *  once it is gone, whether a target the line located reads it, and the open fault whose element it is, or -1. */
type TReadElement = { cause: string; component: string; concern: string; key?: string; near: TWrittenTarget[]; read: boolean; held: number };
/** A fault on the page since the line `after`: its elements, the target a line writes to read it, and whether a line read it. */
type TOpenFault = Omit<TReadElement, "key" | "held"> & { id: string; after: string; target: string; elements: ElementHandle[] };

/** Returns the concerns `targets` declares as faults. */
export const faultConcerns = (targets: TPageTargets): string[] => Object.values(targets).flatMap(({ concern, fault }) => (fault ? [concern] : []));

const identityOf = ({ component, concern, cause }: Pick<TReadElement, "component" | "concern" | "cause">): string => JSON.stringify([component, concern, cause]);

/** Whether a line that located `located` reads a fault whose near targets are `near` once it is gone: a target of the same concern
 *  that states no key, or the same key. */
const readsGone = (located: readonly TLocatedTarget[], near: readonly TWrittenTarget[]): boolean =>
	located.some(({ target }) => {
		const written = writtenTargetOf(target);
		return written !== undefined && near.some(({ concern, key }) => concern === written.concern && (written.key === undefined || written.key === key));
	});

/** Reads each element of a fault `page` draws: one locator reads every fault target, through open shadow roots. `held` holds the
 *  elements of each open fault, by which an element drawn again with other words stays its fault. */
async function readElements(page: Page, faults: ElementHandle[], located: readonly TLocatedTarget[], held: ElementHandle[][]): Promise<TReadElement[]> {
	const onPage = located.filter(({ locator }) => locator.page() === page);
	const reached: ElementHandle[] = (await Promise.all(onPage.map(({ locator }) => locator.elementHandles()))).flat();
	try {
		const caused = await Promise.all(faults.map(async (fault) => ({ fault, cause: (await readText(fault)).replace(/\s+/g, " ").trim() })));
		return await page.evaluate(
			({ caused, reached, held, attribute, none }) => {
				const writtenOf = (element: Element) => ({ concern: element.getAttribute(attribute.concern) ?? "", key: element.getAttribute(attribute.key) ?? undefined });
				const componentOf = (from: Element): string => {
					let at: Node | null = from.parentNode;
					while (at !== null) {
						const above = at instanceof ShadowRoot ? at.host : at;
						if (above instanceof Element && above.hasAttribute(attribute.concern)) return above.getAttribute(attribute.concern) ?? none;
						at = above.parentNode;
					}
					return none;
				};
				return (caused as { fault: Element; cause: string }[]).map(({ fault, cause }) => {
					const root = fault.getRootNode();
					const shadow = root instanceof ShadowRoot ? root : undefined;
					const near = [fault, ...(shadow === undefined ? [] : [shadow.host, ...shadow.querySelectorAll(`[${attribute.concern}]`)])].filter((element) =>
						element.hasAttribute(attribute.concern),
					);
					return {
						cause,
						component: componentOf(shadow === undefined ? fault : shadow.host),
						...writtenOf(fault),
						near: near.map(writtenOf),
						read: (reached as Element[]).some((element) => element === fault || (shadow !== undefined && (element === shadow.host || element.getRootNode() === shadow))),
						held: (held as Element[][]).findIndex((elements) => elements.includes(fault)),
					};
				});
			},
			{ caused, reached, held, attribute: CONCERN_ATTRIBUTE, none: NO_COMPONENT },
		);
	} finally {
		await Promise.all(reached.map((handle) => handle.dispose()));
	}
}

/** A document a page shows: the page, and the time the document's own clock starts, which a reload starts again. */
type TShownDocument = { page: Page; startedAt: number };

/** One read of a page: the fault elements it draws, the document that shows them where it draws one, and what each states. */
type TPageRead = { elements: ElementHandle[]; shown: TShownDocument | undefined; read: TReadElement[] };

/** Returns what `read` reads of `page`. Where the page moves to another document during the read, whose elements the read then can't reach, it reads the document that replaces it. */
async function ofOneDocument<T>(page: Page, read: () => Promise<T>): Promise<T> {
	const shown: Frame[] = [];
	const note = (frame: Frame): void => void shown.push(frame);
	page.on("framenavigated", note);
	try {
		return await read();
	} catch (e) {
		// The wait runs in the page and starts again in a document that replaces it, so the replacement is reported once it returns.
		await page.waitForFunction(() => document.readyState !== "loading");
		if (!shown.includes(page.mainFrame())) throw e;
	} finally {
		page.off("framenavigated", note);
	}
	return ofOneDocument(page, read);
}

/** The title of the document `page` shows. */
// C-DECISION: Playwright's own `title` returns the address of the document that a page is moving to where the one it shows can't be read, and nothing judged that address.
export const titleOf = (page: Page): Promise<string> => ofOneDocument(page, () => page.evaluate(() => document.title));

/** The faults of a feature's pages, from the feature's start to its end. */
export class PageFaults {
	#open: TOpenFault[] = [];
	/** The document that holds the elements of the open faults. */
	#shown: TShownDocument | undefined;
	/** The place of the feature's last line in the feature, while a feature runs. */
	#lastLine: string | undefined;

	/** Starts reading the faults of `feature`, whose last line judges each fault still drawn. */
	async startFeature(feature: TResolvedFeature): Promise<void> {
		await this.#forget(this.#open);
		this.#lastLine = lastLinePlace(feature)?.join(".");
	}

	/** Stops reading faults: a call after the features end isn't a feature's line. */
	async endFeature(): Promise<void> {
		await this.#forget(this.#open);
		this.#lastLine = undefined;
	}

	/** Whether a feature runs, whose lines are read. */
	get reading(): boolean {
		return this.#lastLine !== undefined;
	}

	/** Reads `page` after `line`, which located `located`, and returns each fault no line read that the line judges: each that left
	 *  the page during it, and at the feature's last line each still drawn. */
	// C-DECISION: a reload or a move to another tab leaves the elements the open faults hold in a document this read can't pass them to. Such a fault stays
	// open by what it states, so the one the new document draws with the same component and cause is that fault, as one drawn again is.
	async afterLine(page: Page, concerns: readonly string[], located: readonly TLocatedTarget[], line: TFeatureStep): Promise<TUnreadFault[]> {
		const { elements, shown, read } = await ofOneDocument(page, () => this.#read(page, concerns, located));
		const drawn = new Map<string, TOpenFault>();
		read.forEach(({ held, key, ...element }, at) => {
			const handle = elements[at];
			if (handle === undefined) throw new Error(`the page's fault elements hold no element at ${at}, which its read states`);
			const prior = held < 0 ? this.#open.find((fault) => fault.id === identityOf(element)) : this.#open[held];
			const id = prior === undefined ? identityOf(element) : prior.id;
			const into = drawn.get(id);
			const target = key === undefined ? element.concern : keyedTargetOf(element.concern, key);
			drawn.set(id, {
				...element,
				id,
				target: into?.target ?? target,
				after: prior?.after ?? line.in,
				read: element.read || (into?.read ?? false) || (prior?.read ?? false),
				near: [...(into?.near ?? []), ...element.near],
				elements: [...(into?.elements ?? []), handle],
			});
		});
		const last = placeInFeature(line.seqPath).join(".") === this.#lastLine;
		const judged = [...this.#open.filter((fault) => !drawn.has(fault.id)), ...(last ? drawn.values() : [])];
		const unread = judged.flatMap((fault) => (fault.read || (!drawn.has(fault.id) && readsGone(located, fault.near)) ? [] : [fault]));
		await this.#forget(this.#open);
		this.#open = last ? [] : [...drawn.values()];
		this.#shown = shown;
		if (last) await this.#forget([...drawn.values()]);
		return unread.map(({ cause, component, after, target }) => ({ cause, component, after, target }));
	}

	/** Reads the elements of `concerns` on `page`, with the document that shows them. */
	async #read(page: Page, concerns: readonly string[], located: readonly TLocatedTarget[]): Promise<TPageRead> {
		const elements = concerns.length === 0 ? [] : await page.locator(concerns.map((concern) => concernSelector({ concern })).join(", ")).elementHandles();
		if (elements.length === 0) return { elements, shown: undefined, read: [] };
		const shown = { page, startedAt: await page.evaluate(() => performance.timeOrigin) };
		const same = this.#shown?.page === page && this.#shown.startedAt === shown.startedAt;
		return { elements, shown, read: await readElements(page, elements, located, same ? this.#open.map((fault) => fault.elements) : []) };
	}

	/** Lets go of the page's elements that `faults` hold. */
	async #forget(faults: readonly TOpenFault[]): Promise<void> {
		await Promise.all(faults.flatMap((fault) => fault.elements).map((handle) => handle.dispose()));
	}
}
