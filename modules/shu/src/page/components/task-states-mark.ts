/**
 * The lit template of a record's task states (core `task-state.ts`): the mark of the state that leads, in its colour from the status palette,
 * then every state in words, so a reader who doesn't distinguish the colours reads the states.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import { taskStateMark } from "../derivations/status-mark.js";
import { unresolvedRefusal } from "../derivations/task-states.js";
import "./shu-refusal.js";
import { recordRef } from "./shu-ref.js";

/** The states `states` as a mark and its words, or nothing where the record holds none. */
export function taskStatesTpl(states: TTaskStates["states"]): TemplateResult | typeof nothing {
	const mark = taskStateMark(states);
	return mark === undefined ? nothing : html`<span class="task-states"><span style=${`color: ${mark.style.color}`}>${mark.style.icon}</span> ${mark.words}</span>`;
}

/** A prerequisite the store doesn't hold as a record, as the refusal that names it with the remedy that opens its type's records. */
export const unresolvedTpl = (prerequisite: TIndividualAddress): TemplateResult => html`<shu-refusal .refusal=${unresolvedRefusal(prerequisite)}></shu-refusal>`;

/** The record `task` as a link to its view, followed by its task states and each prerequisite it states that the store doesn't hold. */
export const taskRecordTpl = (task: TTaskStates): TemplateResult =>
	html`${recordRef({ persistedAs: task.persistedAs, id: task.id })} ${taskStatesTpl(task.states)}${task.unresolved.map(unresolvedTpl)}`;
