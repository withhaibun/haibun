/**
 * <shu-product-view>: Unified product renderer.
 * Resolves the product's type to a single component (resolveUi) and mounts it; each component takes the
 * product via openProducts(), or self-fetches (the _component views: graph/monitor/sequence). One path,
 * without shape-sniffing.
 *
 * The mounted component renders in LIGHT DOM (slot-projected), never in this element's shadow root: a WebXR/A-Frame
 * presenter resolves its own camera and UI anchors through document.querySelector, which cannot see into a shadow
 * root: mounted there, its scene boots but its graph component dies on the camera lookup. Light DOM keeps the
 * mounted subtree document-reachable wherever the product view is embedded.
 */
import { SHU_TAG, SHU_ATTR } from "../../domains/elements.js";
import { defineElement, isDefined, loadComponent, partRead } from "../controllers/element-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { loadTpl } from "./load-renders.js";
import { SCOPE_NOTICE, scopeNoticeTpl } from "./shu-scope-notice.js";
import { instantSaid } from "../controllers/clock-controller.js";
import { html, css, nothing, type TemplateResult, unsafeCSS } from "lit";
import { SHOW_CONTROLS_FIELD, ShuElement, ShowControlsSchema, type TAnyShuElement, type TLinkedData } from "./shu-element.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TGraphShown } from "./graph-shown.js";
import { SHU_VIEWPORT_CSS, shuBaseStyles } from "./styles.js";
import { catalog } from "../controllers/catalog-controller.js";
import type { TShownRecords } from "../controllers/record-controller.js";

export class ShuProductView extends ShuElement<typeof ShowControlsSchema> {
	static attributeFields = SHOW_CONTROLS_FIELD;
	/** Delegates to the mounted child view: the wrapper summarizes for its whole subtree. */
	summarizeForContext(): TLinkedData | null {
		const child = this.firstElementChild as (Element & Partial<{ summarizeForContext(): TLinkedData | null }>) | null;
		return child?.summarizeForContext?.() ?? null;
	}

	/** The component mounted for the product, whose records and graph are this view's. */
	override get hostedView(): TAnyShuElement | undefined {
		const child = this.firstElementChild;
		return child instanceof ShuElement ? child : undefined;
	}

	override presents(): readonly TRecordName[] {
		return this.hostedView?.presents() ?? [];
	}

	override shownRecords(): TShownRecords {
		return this.hostedView?.shownRecords() ?? super.shownRecords();
	}

	override graphShown(): TGraphShown | undefined {
		return this.hostedView?.graphShown();
	}

	static styles = [
		shuBaseStyles,
		css`
		:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} }
		::slotted(*) { flex: 1 1 auto; min-height: 0; }
	`,
	];

	/** The component the product is shown by, where the page loads it first. */
	#component = "";
	/** The load of that component, which the view states until the component mounts. */
	readonly #load = new LoadController(this, (signal) => partRead("the code of this view", () => loadComponent(this.#component))(signal));

	/** The moment of actuality the product is shown at, where it is one, in epoch milliseconds. */
	#moment: number | undefined = undefined;

	constructor() {
		super(ShowControlsSchema, { showControls: false });
	}

	/** Mount the component resolveUi picks for this product and hand it the product. A _component view ignores the
	 * product and self-fetches. A site-declared component (ui:{component,js}) is fetched through the shared loader
	 * first, so an embedded product view mounts identically to a column pane, never depending on some pane having
	 * loaded the bundle already. */
	openProducts(products: Record<string, unknown>, snapshotTime?: number): void {
		this.replaceChildren();
		this.#moment = snapshotTime;
		this.requestUpdate();
		const tag = catalog().resolveUi(products).component;
		if (!isDefined(tag)) {
			this.#component = tag;
			// The view states a load that fails, so its caller has nothing more to do.
			void this.#load.run().then(() => this.#load.completed && this.#component === tag && this.mountProduct(tag, products, snapshotTime));
			return;
		}
		this.mountProduct(tag, products, snapshotTime);
	}

	private mountProduct(tag: string, products: Record<string, unknown>, snapshotTime?: number): void {
		const el = document.createElement(tag);
		if (snapshotTime !== undefined) el.setAttribute(SHU_ATTR.SNAPSHOT_TIME, String(snapshotTime));
		el.toggleAttribute(SHU_ATTR.SHOW_CONTROLS, this.showControls);
		el.style.minHeight = "300px";
		el.style.height = "100%";
		el.style.display = "block";
		this.appendChild(el);
		requestAnimationFrame(() => (el as { openProducts?: (p: Record<string, unknown>, t?: number) => void }).openProducts?.(products, snapshotTime));
	}

	override refresh(): void {
		const child = this.firstElementChild as (HTMLElement & { refresh?: () => void }) | null;
		if (!child) return;
		child.toggleAttribute(SHU_ATTR.SHOW_CONTROLS, this.showControls);
		child.refresh?.();
	}

	render(): TemplateResult {
		if (this.firstElementChild === null && !this.#load.pending) return loadTpl(this.#load, html`Loading this view`, () => html`<slot></slot>`);
		const moment = this.#moment;
		const notice = moment === undefined ? nothing : scopeNoticeTpl(SCOPE_NOTICE.moment, html`This view shows actuality as of ${instantSaid(moment)}.`);
		return html`${notice}<slot></slot>`;
	}
}

defineElement(SHU_TAG.PRODUCT_VIEW, ShuProductView);
