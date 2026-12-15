/** What a view renders of a read it shows while the read is under way and where it was refused: a read's refusal carries its
 *  own remedy, so a read again names the failed call the reader re-calls. */
import { html, nothing, type TemplateResult } from "lit";
import type { TPageRefusal } from "../domains/refusal.js";
import "./shu-refusal.js";
import "./shu-spinner.js";
import { waitingTpl } from "./empty-state.js";

/** A read's refusal, whose remedy the refusal renders as its control. */
export const refusalTpl = (refusal: TPageRefusal): TemplateResult => html`<shu-refusal .refusal=${refusal}></shu-refusal>`;

/** The renders of a read a view shows other than what it completes with: a spinner before the read, a spinner that states
 *  `reading` during it, and its refusal, with its remedy as its control. */
export const loadRenders = (reading: TemplateResult) => ({
	pending: (): TemplateResult => waitingTpl(nothing),
	running: (): TemplateResult => waitingTpl(html`${reading}…`),
	failed: (refusal: TPageRefusal): TemplateResult => refusalTpl(refusal),
});
