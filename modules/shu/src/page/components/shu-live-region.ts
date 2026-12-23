/**
 * <shu-live-region>: the page's live region of one politeness (review A5), which speaks each announcement of that politeness. It
 * states its role and politeness through its element internals, in place of attributes a view writes by hand.
 */
import { css, html, type TemplateResult } from "lit";
import { keyed } from "lit/directives/keyed.js";
import * as z from "zod";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { defineElement } from "../controllers/element-controller.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { AnnouncementSchema, LIVE_ROLE, POLITENESS, PolitenessSchema } from "../../domains/announcement.js";

/** What the region holds: its politeness, the text it speaks, and how many announcements it has received. */
const LiveRegionSchema = z.object({ politeness: PolitenessSchema, text: z.string(), announced: z.number().int() });

export class ShuLiveRegion extends ShuElement<typeof LiveRegionSchema> {
	static attributeFields = { politeness: "politeness" };
	readonly #internals = this.attachInternals();

	/** Seen by an assistive reader alone, as a live region is. */
	static styles = css`
		:host { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
	`;

	constructor() {
		super(LiveRegionSchema, { politeness: POLITENESS.polite, text: "", announced: 0 });
	}

	/** A live region speaks what the page announces; it doesn't present data of its own. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	protected onConnected(): void {
		const { politeness } = this.state;
		this.#internals.role = LIVE_ROLE[politeness];
		this.#internals.ariaLive = politeness;
		this.autoListen(document, SHU_EVENT.ANNOUNCE, ((e: CustomEvent<unknown>) => {
			const announcement = AnnouncementSchema.parse(e.detail);
			if (announcement.politeness === this.state.politeness) this.setState({ text: announcement.text, announced: this.state.announced + 1 });
		}) as EventListener);
	}

	/** Each announcement is an element of its own, since a reader speaks a change of the document, and the same text again, such as the refusal of a
	 *  second call, isn't one. */
	render(): TemplateResult {
		return html`${keyed(this.state.announced, html`<span>${this.state.text}</span>`)}`;
	}
}

defineElement(SHU_TAG.LIVE_REGION, ShuLiveRegion);
