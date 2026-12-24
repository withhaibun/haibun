/**
 * The colours of the marks every view draws, and the mark of each status a record states. A timeline's row and a graph's
 * node read them, so both mark one outcome alike. The module holds only these, so a bundle that marks a node by its
 * outcome doesn't load the marks of events.
 */
import {
	ICON_STEP_COMPLETED,
	ICON_STEP_FAILED,
	ICON_STEP_INTERRUPTED,
	ICON_STEP_RUNNING,
	ICON_STEP_STOPPED,
	ICON_STEP_UNTESTED,
	RECORDED_STATUS,
} from "@haibun/core/lib/domains/protocol.js";
import { TASK_STATE, type TTaskState } from "@haibun/core/lib/records/domains/task-state.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

export type TEventMarkerStyle = { color: string; icon: string };

/** The mark palette. Each colour is named by what a mark shows rather than by its hue. Every surface that marks an event
 *  reads its colours here. `undecided` marks an outcome that isn't a fault or a success: a nested call's failure, a failed call
 *  actuality handed out, a stopped or interrupted step, an untested feature or an event that doesn't match a case. */
export const MARK_COLOUR = {
	feature: "#c084fc",
	scenario: "#60a5fa",
	pending: "#eab308",
	fault: "#ef4444",
	ok: "#22c55e",
	artifact: "#10b981",
	info: "#3b82f6",
	undecided: "#94a3b8",
} as const;

/** The mark of each status a record states as it runs or ends, by the status. A step its caller stopped, or whose process
 *  ended before it did, and a feature that is untested aren't a fault or a pass. A word that isn't a recorded status, or an absent status, doesn't have a mark. */
export const STATUS_MARKS: ReadonlyMap<string | undefined, TEventMarkerStyle> = new Map([
	[RECORDED_STATUS.running, { color: MARK_COLOUR.pending, icon: ICON_STEP_RUNNING }],
	[RECORDED_STATUS.failed, { color: MARK_COLOUR.fault, icon: ICON_STEP_FAILED }],
	[RECORDED_STATUS.completed, { color: MARK_COLOUR.ok, icon: ICON_STEP_COMPLETED }],
	[RECORDED_STATUS.stopped, { color: MARK_COLOUR.undecided, icon: ICON_STEP_STOPPED }],
	[RECORDED_STATUS.interrupted, { color: MARK_COLOUR.undecided, icon: ICON_STEP_INTERRUPTED }],
	[RECORDED_STATUS.untested, { color: MARK_COLOUR.undecided, icon: ICON_STEP_UNTESTED }],
]);

/** The mark of each state of a task (core `task-state.ts`), from the same palette: a verified task as a success, a refuted or blocked one as a fault, an
 *  unblocked one as ready, a stale one as pending, and an open or superseded one as undecided. Each mark has a symbol beside its word, so
 *  colour isn't its only signal. */
export const TASK_STATE_MARKS: Readonly<Record<TTaskState, TEventMarkerStyle>> = {
	[TASK_STATE.verified]: { color: MARK_COLOUR.ok, icon: "✓" },
	[TASK_STATE.refuted]: { color: MARK_COLOUR.fault, icon: "⨯" },
	[TASK_STATE.blocked]: { color: MARK_COLOUR.fault, icon: "⊘" },
	[TASK_STATE.unblocked]: { color: MARK_COLOUR.info, icon: "▶" },
	[TASK_STATE.ready]: { color: MARK_COLOUR.info, icon: "●" },
	[TASK_STATE.stale]: { color: MARK_COLOUR.pending, icon: "△" },
	[TASK_STATE.superseded]: { color: MARK_COLOUR.undecided, icon: "↷" },
	[TASK_STATE.open]: { color: MARK_COLOUR.undecided, icon: "○" },
};

/** The word of each schema.org ActionStatusType a record states (core `queue.ts`), which a reader reads beside its mark. */
type TActionStatusWord = keyof typeof ACTION_STATUS;

/** The mark of each schema.org ActionStatusType, by its word, for a record that holds no task state: a potential one as an open task, an
 *  active one as pending, a completed one as a success that a waypoint's verdict doesn't verify, and a failed one as a fault. Each has a
 *  symbol, so colour isn't its only signal. */
export const ACTION_STATUS_MARKS: Readonly<Record<TActionStatusWord, TEventMarkerStyle>> = {
	potential: TASK_STATE_MARKS[TASK_STATE.open],
	active: { color: MARK_COLOUR.pending, icon: "◐" },
	completed: { color: MARK_COLOUR.ok, icon: "●" },
	failed: { color: MARK_COLOUR.fault, icon: "⊗" },
};

/** The word of the schema.org ActionStatusType `status` names, or undefined for any other value. */
export const actionStatusWord = (status: unknown): TActionStatusWord | undefined =>
	(Object.keys(ACTION_STATUS) as TActionStatusWord[]).find((word) => ACTION_STATUS[word] === status);

/** The mark of a record the store doesn't hold, which another record names: the warning colour with a symbol, so colour isn't its only signal. */
export const REFERENCE_MARK_STYLE: TEventMarkerStyle = { color: MARK_COLOUR.pending, icon: "◌" };

/** The symbol of each mark a graph's label leads with: of a task's state, of an ActionStatusType, and of a reference. */
export const LABEL_MARK_ICONS: readonly string[] = [...Object.values(TASK_STATE_MARKS), ...Object.values(ACTION_STATUS_MARKS), REFERENCE_MARK_STYLE].map(({ icon }) => icon);

/** The order in which a task's states take its mark: the first state of this order the task holds. A task whose work can start or waits is
 *  marked so before its test's failure, which is expected until the work is done. */
const TASK_STATE_PRECEDENCE: readonly TTaskState[] = [
	TASK_STATE.superseded,
	TASK_STATE.stale,
	TASK_STATE.blocked,
	TASK_STATE.verified,
	TASK_STATE.ready,
	TASK_STATE.unblocked,
	TASK_STATE.refuted,
	TASK_STATE.open,
];

/** The mark of a task that holds `states`, and the words that name each state it holds, or undefined where it holds none. */
export function taskStateMark(states: readonly TTaskState[]): { style: TEventMarkerStyle; words: string } | undefined {
	const leading = TASK_STATE_PRECEDENCE.find((state) => states.includes(state));
	return leading === undefined ? undefined : { style: TASK_STATE_MARKS[leading], words: states.join(", ") };
}
