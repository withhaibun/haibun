/**
 * The lit template of a record's task states (core `task-state.ts`): the mark of the state that leads, in its colour from the status palette,
 * then every state in words, so a reader who doesn't distinguish the colours reads the states.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TInRead, TTaskStates } from "@haibun/core/lib/records/domains/task-state.js";
import type { TTaskStatesOfRead } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { taskStateMark } from "../derivations/status-mark.js";
import { inReadSaid, taskStatesShown } from "../derivations/task-states.js";
import { refusalTpl } from "./load-renders.js";
import { referenceTpl } from "./reference-statement.js";
import { recordRef } from "./shu-ref.js";

/** The states `states` as a mark and its words, then what the records the reader may read state beside them, or nothing where the record holds neither. */
export function taskStatesTpl(states: TTaskStates["states"], inRead: TInRead | undefined): TemplateResult {
	const mark = taskStateMark(states);
	const marked = mark === undefined ? nothing : html`<span class="task-states"><span style=${`color: ${mark.style.color}`}>${mark.style.symbol.glyph}</span> ${mark.words}</span>`;
	return html`${marked}${inRead === undefined ? nothing : html` <span class="task-in-read">${inReadSaid(inRead)}</span>`}`;
}

/** A link to each record of `records` after the words that state how the task relates to them, or nothing where there is none. */
const linkedTpl = (name: string, words: string, records: readonly TIndividualAddress[]): TemplateResult | typeof nothing =>
	records.length === 0 ? nothing : html` <span class=${name}>${words} ${records.map((record) => recordRef(record))}</span>`;

/** The task states of `task`, a link to each test it conforms to and to each prerequisite it waits for, and each prerequisite it states that the
 *  store doesn't hold. */
export const taskStatesDetailTpl = ({ states, inRead, tests, waitsFor, unresolved }: TTaskStates): TemplateResult =>
	html`${taskStatesTpl(states, inRead)}${linkedTpl("task-conforms-to", "conforms to", tests)}${linkedTpl("task-waits-for", "waits for", waitsFor)}${unresolved.map(referenceTpl)}`;

/** A record's task states as its read states them: its states, the tests it conforms to and what it waits for, the refusal of the read, or nothing where the read
 *  didn't read them, as a held copy doesn't. */
export function taskStatesOfReadTpl(read: TTaskStatesOfRead): TemplateResult | typeof nothing {
	if ("unread" in read) return nothing;
	const { refusal } = taskStatesShown(read);
	if (refusal !== undefined) return refusalTpl(refusal);
	const [task] = "tasks" in read ? read.tasks : [];
	return task === undefined || (task.states.length === 0 && task.inRead === undefined && task.tests.length === 0) ? nothing : taskStatesDetailTpl(task);
}
