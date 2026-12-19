/**
 * The lit template of a record's task states (core `task-state.ts`): the mark of the state that leads, in its colour from the status palette,
 * then every state in words, so a reader who doesn't distinguish the colours reads the states.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import type { TTaskStatesOfRead } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import { taskStateMark } from "../derivations/status-mark.js";
import { taskStatesShown, unresolvedRefusal } from "../derivations/task-states.js";
import "./shu-refusal.js";
import { recordRef } from "./shu-ref.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { valueAt } from "@haibun/core/lib/domains/item-at.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { labelledAs } from "./accessible-attributes.js";
import { layoutLinksTpl } from "./layout-links.js";

/** The states `states` as a mark and its words, or nothing where the record holds none. */
export function taskStatesTpl(states: TTaskStates["states"]): TemplateResult | typeof nothing {
	const mark = taskStateMark(states);
	return mark === undefined ? nothing : html`<span class="task-states"><span style=${`color: ${mark.style.color}`}>${mark.style.icon}</span> ${mark.words}</span>`;
}

/** A prerequisite the store doesn't hold as a record, as the refusal that states its cause with the remedy that opens its type's records. */
export const unresolvedTpl = (cause: TUnheldCause): TemplateResult => html`<shu-refusal .refusal=${unresolvedRefusal(cause)}></shu-refusal>`;

/** The task states of `task`, a link to each prerequisite it waits for, and each prerequisite it states that the store doesn't hold. */
export const taskStatesDetailTpl = ({ states, waitsFor, unresolved }: TTaskStates): TemplateResult =>
	html`${taskStatesTpl(states)}${waitsFor.length === 0 ? nothing : html` <span class="task-waits-for">waits for ${waitsFor.map((prerequisite) => recordRef(prerequisite))}</span>`}${unresolved.map(unresolvedTpl)}`;

/** The record `task` as a link to its view, followed by its task states, what it waits for, and what the store doesn't hold. */
export const taskRecordTpl = (task: TTaskStates): TemplateResult => html`${recordRef({ persistedAs: task.persistedAs, id: task.id })} ${taskStatesDetailTpl(task)}`;

/** A record's task states as its read states them: its states and what it waits for, the refusal of the read, or nothing where the read
 *  didn't read them, as a held copy doesn't. */
export function taskStatesOfReadTpl(read: TTaskStatesOfRead): TemplateResult | typeof nothing {
	if ("unread" in read) return nothing;
	const { refusal } = taskStatesShown(read);
	if (refusal !== undefined) return html`<shu-refusal .refusal=${refusal}></shu-refusal>`;
	const [task] = "tasks" in read ? read.tasks : [];
	return task === undefined || task.states.length === 0 ? nothing : taskStatesDetailTpl(task);
}

/** What a unification states of the records that conform to its tests: each record once with its task states, and each test's records
 *  by address. */
export type TConformanceStated = { readonly tasks: readonly TTaskStates[]; readonly conformedBy: Readonly<Record<string, readonly TIndividualAddress[]>> };

const recordKey = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });

/** The records that conform to the test case `test`, of the term named `name`, each with its task states as `stated`, a unification,
 *  states them once, then a link to each layout of the graph that draws their types, or nothing where no record conforms to it. One
 *  template lists them for a term of any kind: a waypoint, a watched statement or a feature of a suite's run. */
/** The name a list of the records that conform to a test is labelled with. */
export const conformingRecordsLabel = (name: string): string => `the records that conform to ${name}`;

export function conformedByTpl(stated: TConformanceStated | null, test: string, name: string): TemplateResult | typeof nothing {
	const conforming = stated?.conformedBy[test] ?? [];
	if (stated === null || conforming.length === 0) return nothing;
	const tasks = new Map(stated.tasks.map((task) => [recordKey(task), task]));
	return html`<ul class="conformed" data-concern=${SHU_CONCERNS["conformed-by"]} data-concern-key=${test} ${labelledAs(conformingRecordsLabel(name))}>
			${conforming.map((record) => html`<li>${taskRecordTpl(valueAt(tasks, recordKey(record), "a record the unification states among its tasks"))}</li>`)}
		</ul>
		${layoutLinksTpl(conforming.map(({ persistedAs }) => persistedAs))}`;
}
