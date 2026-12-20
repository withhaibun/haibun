/**
 * The next step of an empty or unavailable state of a view that reads actuality: the monitor, whose read writes actuality to
 * this device, and the refusal, with its remedy, where a view couldn't read it.
 */
import { html } from "lit";
import { type TEmptyState, type TLeadsOn } from "./empty-state.js";
import "./shu-refusal.js";
import { linkTpl } from "./ref-navigation.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { noteReadAgain } from "../domains/refusal.js";
import type { ActualitySource } from "../client-cache/ports.js";
import { SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";

/** The monitor, which reads actuality. */
export const actualityStepsNext = (): TLeadsOn =>
	html`Read actuality in ${linkTpl(paneHref({ paneType: "component", tag: SHU_TAG.MONITOR_COLUMN, label: SHU_VIEW_TITLE.monitor }), "the monitor")}.`;

/** Why a view couldn't read actuality, as the refusal with its remedy, or undefined where it was read. */
export const actualityUnavailable = (run: ActualitySource): TEmptyState | undefined =>
	run.refused === null
		? undefined
		: { message: "Actuality on this device couldn't be read.", next: html`<shu-refusal .refusal=${noteReadAgain(run.refused, () => void run.readAt())}></shu-refusal>` };
