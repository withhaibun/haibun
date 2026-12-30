import type { ReactiveControllerHost } from "lit";
import type { TSubjectEvent, TSubjectState } from "../machines/current-subject.js";
import { subjectMachine } from "../root.js";
import { activeEntry, currentSubject, entryWithout } from "../derivations/current-subject.js";
import type { TRecord } from "../domains/current-subject.js";
import { SignalController } from "./signal-controller.js";

/** The current-subject machine's state, which a view follows, and the dispatch of a reader's act on it. */
export const currentSubjectState = subjectMachine.state;
export const dispatchSubjectEvent = (event: TSubjectEvent): TSubjectState => subjectMachine.dispatch(event);

/** Drops `record`, which the instance doesn't hold, from every scope, so the next act of the page doesn't name it: a scope whose entry is the record, or a
 *  turn the record names, is cleared, and another entry's bundle no longer names it. */
export function dropFromSubject(record: TRecord): void {
	for (const [scope, { entry }] of Object.entries(currentSubjectState.get().scopes)) {
		const without = entryWithout(entry, record);
		if (without === null) dispatchSubjectEvent({ type: "clear", scope });
		else if (without !== entry) dispatchSubjectEvent({ type: "update", scope, entry: without });
	}
}

/**
 * SubjectController: the per-view handle to the active record. A view that dims, highlights or follows the active
 * record HOLDS one (`#subject = new SubjectController(this, record => …)`) and receives the record each time what it reads
 * changes. See ./index.ts for the pattern; data-access.test.ts enforces it.
 */
export class SubjectController extends SignalController<TSubjectState> {
	/** `reads` is what the view shows of the state, the active entry unless the view reads more. */
	constructor(host: ReactiveControllerHost, onChange: (record: TRecord | null, state: TSubjectState) => void, reads: (state: TSubjectState) => unknown = activeEntry) {
		super(host, currentSubjectState, (state) => onChange(currentSubject(state), state), reads);
	}

	/** The active record now. */
	get record(): TRecord | null {
		return currentSubject(this.state);
	}
}
