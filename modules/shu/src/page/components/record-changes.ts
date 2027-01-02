/**
 * What changed since a stale record was written: the list at the top of its view. Each link in
 * the view to a record it lists is marked (`link-changed-mark.ts`).
 */
import { css, html, nothing, type TemplateResult } from "lit";
import type { TRecordChange } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { awaySaid } from "../controllers/clock-controller.js";
import { titleOfRecord } from "../controllers/record-titles-controller.js";
import { changedRecord } from "../derivations/record-changes.js";
import { labelledAs } from "./accessible-attributes.js";
import { recordRef, typeRef } from "./shu-ref.js";

/** The look of the list, which the view that shows it adopts. */
export const RECORD_CHANGES_CSS = css`
	.record-changes { padding: var(--shu-space-2) var(--shu-space-3); margin: var(--shu-space-1) 0 var(--shu-space-2); background: var(--shu-bg-soft); border-radius: var(--shu-radius); }
	.record-changes ul { margin: var(--shu-space-1) 0 0; padding: 0; list-style: none; max-height: 10lh; overflow: auto; }
	.record-changes time { color: var(--shu-fg-muted); }
`;

/** One change: the record, what became of it, when, and the type of the annotation that made the change, where one did. */
function changeTpl(stated: TRecordChange): TemplateResult {
	const { record, about, change, atTime } = stated;
	const changed = changedRecord(stated);
	const through = about === undefined ? nothing : html` by a ${typeRef(record.persistedAs)}`;
	return html`<li data-concern=${SHU_CONCERNS["record-change"]} data-concern-key=${changed.id}>${recordRef(changed, titleOfRecord({ label: changed.persistedAs, id: changed.id }))} ${change}${through}, <time datetime=${atTime} title=${atTime}>${awaySaid(atTime)}</time></li>`;
}

/** The `state` of a stale record, its badge and the control that evaluates it again, above the `changes` that made it stale. */
export const recordChangesTpl = (state: TemplateResult, changes: readonly TRecordChange[]): TemplateResult =>
	html`<section class="record-changes" data-concern=${pageConcern("record-changes").concern} ${labelledAs("What changed since this was written")}>${state}${changes.length === 0 ? nothing : html`<ul>${changes.map(changeTpl)}</ul>`}</section>`;
