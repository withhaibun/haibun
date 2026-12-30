/**
 * What the question a reader is writing carries besides its text: where it replies, the files the reader added to it and the
 * steps the reader ran for it. The page holds it as it holds the text, so a pane that closes and opens again sends both.
 */
import type { TContextIndividual, TContextPattern } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TDiscussion } from "../../../domains/schemas.js";

/** A file the reader added to a question: its name, the record actuality keeps it as, and the page's own copy of it where
 *  it is an image. */
export type TAddedFile = { readonly name: string; readonly record: TContextIndividual; readonly shown?: string };

/** The record of a step the reader ran, with the session of its turn, whose next question names it, so the model reads what the step did. */
type TRunCarried = { readonly session: string | null; readonly pattern: TContextPattern };

/** The branch a question starts: a discussion of a badge's records, with the assertion set its branch runs under once the reader assumed otherwise. */
export type TDiscussing = TDiscussion & { readonly assuming?: TIndividualAddress };

export type TQuestionCarries = {
	/** Null where the question continues the conversation. */
	readonly branch: TDiscussing | null;
	readonly files: readonly TAddedFile[];
	readonly runs: readonly TRunCarried[];
};
export const CARRIES_NOTHING: TQuestionCarries = { branch: null, files: [], runs: [] };
