/**
 * What the question a reader is writing carries besides its text: where it replies, the files the reader added to it and the
 * steps the reader ran for it. The page holds it as it holds the text, so a pane that closes and opens again sends both.
 */
import type { TContextIndividual, TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TDiscussion, TQuestionFork } from "../../../domains/schemas.js";

/** A file the reader added to a question: its name, the record actuality keeps it as, and the page's own copy of it where
 *  it is an image. */
export type TAddedFile = { readonly name: string; readonly record: TContextIndividual; readonly shown?: string };

/** The record of a step the reader ran, with the session of its turn, whose next question names it, so the model reads what the step did. */
type TRunCarried = { readonly session: string | null; readonly pattern: TContextPattern };

/** What a question starts a branch from: an earlier question edited, whose records it is about, or a discussion of a badge's
 *  records, with the assertion set its branch runs under once the reader assumed otherwise. */
export const BRANCHES_FROM = { question: "question", discussion: "discussion" } as const;
export type TEditedQuestion = Pick<TQuestionFork, "patterns" | "inReplyTo"> & { readonly from: typeof BRANCHES_FROM.question };
export type TDiscussing = TDiscussion & { readonly from: typeof BRANCHES_FROM.discussion; readonly assuming?: TIndividualAddress };

export type TQuestionCarries = {
	/** Null where the question continues the conversation. A question starts one branch, so an edit replaces a discussion and a
	 *  discussion an edit. */
	readonly branch: TEditedQuestion | TDiscussing | null;
	readonly files: readonly TAddedFile[];
	readonly runs: readonly TRunCarried[];
};
export const CARRIES_NOTHING: TQuestionCarries = { branch: null, files: [], runs: [] };
