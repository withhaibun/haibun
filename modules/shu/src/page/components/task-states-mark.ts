/**
 * The lit template of a record's task states (core `task-state.ts`): the mark of the state that leads, in its colour from the status palette,
 * then every state in words, so a reader who doesn't distinguish the colours reads the states.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import { taskStateMark } from "../derivations/status-mark.js";
import { recordRef } from "./shu-ref.js";

/** The states `states` as a mark and its words, or nothing where the record holds none. */
export function taskStatesTpl(states: TTaskStates["states"]): TemplateResult | typeof nothing {
	const mark = taskStateMark(states);
	return mark === undefined ? nothing : html`<span class="task-states"><span style=${`color: ${mark.style.color}`}>${mark.style.icon}</span> ${mark.words}</span>`;
}

/** The record `task` as a link to its view, followed by its task states. */
export const taskRecordTpl = (task: TTaskStates): TemplateResult => html`${recordRef({ persistedAs: task.persistedAs, id: task.id })} ${taskStatesTpl(task.states)}`;
