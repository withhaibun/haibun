/** The element that `in {container}, {what}` scopes a statement's finds to. */
import type { Locator, Page } from "playwright";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TPageScope } from "./browser-session.js";

/** The refusal of a statement whose container, `source`, the page doesn't hold. */
export const containerAbsent = (source: string): string => `the container ${source} isn't on the page`;

/** A container by the way and value of the target that named it, `source`. The first find within it finds it, inside the container that encloses it, `outer`, where one does. */
export class ContainerScope {
	/** Whether the element's own tree slots in content from outside it, which a find within it doesn't reach. It is read as the element is found. */
	slotted = false;
	#found: Locator | undefined;

	constructor(
		readonly source: string,
		readonly page: Page,
		private readonly outer: ContainerScope | undefined,
		private readonly locate: (scope: TPageScope) => Locator,
	) {}

	/** Returns the element, or the document it shows where it is an iframe. It `waits` for the element as an action or a read of one element waits for its own target. A read of
	 *  the elements that are there now doesn't wait, so a proof by such a read ends at once where the container is absent. Throws where the element isn't found. */
	async element(waits: boolean): Promise<Locator> {
		if (this.#found !== undefined) return this.#found;
		const located = this.locate(this.outer === undefined ? this.page : await this.outer.element(waits));
		if (!waits && (await located.count()) === 0) throw new Error(containerAbsent(this.source));
		// The read runs in the page, so it holds its check itself.
		const { tag, slotted } = await located
			.evaluate((element) => ({ tag: element.tagName, slotted: [...element.querySelectorAll("slot")].some((slot) => slot.assignedNodes({ flatten: true }).length > 0) }))
			.catch((error: unknown) => {
				throw new Error(`${containerAbsent(this.source)}: ${errorDetail(error)}`);
			});
		this.slotted = slotted;
		this.#found = tag === "IFRAME" ? located.contentFrame().locator(":root") : located;
		return this.#found;
	}
}
