/**
 * What a question takes from the draft as it is sent, what returns to the draft where it isn't, and the records and the turn it states.
 */
import { anIndividual, type TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TEntry } from "../../domains/current-subject.js";
import { BRANCHES_FROM, CARRIES_NOTHING, type TQuestionCarries } from "../domains/question-draft.js";

/** Returns what a question of `session` takes from the draft, and what stays: the runs of another session, which wait for its next question. */
export function takenFrom(draft: TQuestionCarries, session: string | null): { taken: TQuestionCarries; stays: TQuestionCarries } {
	const runsHere = (here: boolean) => draft.runs.filter((run) => (run.session === session) === here);
	return { taken: { ...draft, runs: runsHere(true) }, stays: { ...CARRIES_NOTHING, runs: runsHere(false) } };
}

/** Returns the draft with what a question that wasn't sent took from it, before what the reader added since. A branch the reader opened
 *  since stays. */
export const putBack = (draft: TQuestionCarries, taken: TQuestionCarries): TQuestionCarries => ({
	branch: draft.branch ?? taken.branch,
	files: [...taken.files, ...draft.files],
	runs: [...taken.runs, ...draft.runs],
});

/** Returns the records a question names and the turn it replies to, given what it took from the draft and the parts the page's active
 *  records give it. An edited question names the records it was about in place of the active record's, and a discussion adds its own to
 *  them, with the assertion set its branch runs under, by which the branch's turns name the set. A file the reader added and a step the
 *  reader ran are records, so a question names each as it names any record. */
export function questionStates(
	{ branch, files, runs }: TQuestionCarries,
	{ carries, repliesTo }: { carries: TEntry | null; repliesTo: TEntry | null },
): { patterns: TContextPattern[]; inReplyTo: string | undefined } {
	const added = [...files.map((file) => file.record), ...runs.map(({ pattern }) => pattern)];
	if (branch?.from === BRANCHES_FROM.question) return { patterns: [...branch.patterns, ...added], inReplyTo: branch.inReplyTo };
	const assumed = branch?.assuming === undefined ? [] : [anIndividual(branch.assuming.persistedAs, branch.assuming.id)];
	return { patterns: [...(carries?.bundle.patterns ?? []), ...(branch?.patterns ?? []), ...assumed, ...added], inReplyTo: branch?.inReplyTo ?? repliesTo?.turn };
}
