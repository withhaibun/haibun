/**
 * <shu-scope-notice>: a notice that what is shown isn't of the time the page shows: a record outside the page's window, a window of accesses that begins before
 * the instance recorded any, a replay as of an earlier step, a view opened at a moment, or goals resolved over the facts of a window. It states which in its content, and offers what changes it.
 */
import { css, html, type TemplateResult } from "lit";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { roleOf } from "./accessible-attributes.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";

/** What a notice of time is of. */
export const SCOPE_NOTICE = { outside: "outside", window: "window", horizon: "horizon", asOf: "as-of", moment: "moment" } as const;
export type TScopeNotice = (typeof SCOPE_NOTICE)[keyof typeof SCOPE_NOTICE];

/** What a control of a notice does: it shows what is recorded now, widens the window to a record's time, or opens the setting of the window. */
export const NOTICE_CONTROL = { now: "Back to now", include: "Include this record's time", change: "Change the time window" } as const;
export type TNoticeControl = { does: keyof typeof NOTICE_CONTROL; press: () => void };

export class ShuScopeNotice extends ShuElement<typeof EmptyStateSchema> {
	static override properties = { controls: { attribute: false } };
	declare controls: readonly TNoticeControl[];

	/** A notice doesn't contribute to a conversation's context, since the view it stands in does. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static override styles = [
		shuBaseStyles,
		css`
			:host { display: block; flex: none; }
			.banner { flex-wrap: wrap; overflow-wrap: anywhere; }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
		this.controls = [];
	}

	override render(): TemplateResult {
		const control = ({ does, press }: TNoticeControl) =>
			html`<button type="button" data-concern=${SHU_CONCERNS["scope-notice-control"]} data-concern-key=${does} @click=${press}>${NOTICE_CONTROL[does]}</button>`;
		return html`<div class="banner warn" ${roleOf("status")}><span><slot></slot></span>${this.controls.map(control)}</div>`;
	}
}

defineElement(SHU_TAG.SCOPE_NOTICE, ShuScopeNotice);

/** The notice `of` time that states `said`, with a control for each of `controls`. */
export const scopeNoticeTpl = (of: TScopeNotice, said: TemplateResult, controls: readonly TNoticeControl[] = []): TemplateResult =>
	html`<shu-scope-notice data-concern=${SHU_CONCERNS["scope-notice"]} data-concern-key=${of} .controls=${controls}>${said}</shu-scope-notice>`;
