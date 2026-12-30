/**
 * What a question takes from the draft as it is sent, and what returns to the draft where it isn't, beside what the reader wrote since.
 */
import { describe, expect, it } from "vitest";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { BRANCHES_FROM, CARRIES_NOTHING, type TDiscussing, type TEditedQuestion, type TQuestionCarries } from "../domains/question-draft.js";
import { putBack, questionStates, takenFrom, withoutRecord } from "./question-draft.js";

const aFile = (name: string) => ({ name, record: anIndividual("KeptFile", name) });
const aRun = (session: string) => ({ session, pattern: anIndividual("SeqPath", `run-${session}`) });
const EDITED: TEditedQuestion = { from: BRANCHES_FROM.question, patterns: [anIndividual("Email", "edited")], inReplyTo: "turn-1" };
const DISCUSSED: TDiscussing = { from: BRANCHES_FROM.discussion, patterns: [anIndividual("Email", "discussed")] };
const DRAFT: TQuestionCarries = { branch: EDITED, files: [aFile("lease.txt")], runs: [aRun("here"), aRun("elsewhere")] };
/** The page's active record and the bar's turn. */
const ACTIVE: Parameters<typeof questionStates>[1] = {
	carries: { record: { id: "active", label: "Email" }, bundle: { patterns: [anIndividual("Email", "active")], accessLevel: "private" } },
	repliesTo: { record: { id: "said", label: "Note" }, turn: "bar-turn", bundle: { patterns: [], accessLevel: "private" } },
};

describe("a draft without a record the instance doesn't hold", () => {
	it("doesn't name the record among its branch's records, its files or its runs, and doesn't reply to the turn the record names", () => {
		expect(withoutRecord(DRAFT, { label: "Email", id: "edited" }).branch?.patterns).toEqual([]);
		expect(withoutRecord(DRAFT, { label: "KeptFile", id: "lease.txt" }).files).toEqual([]);
		expect(withoutRecord(DRAFT, { label: "SeqPath", id: "run-here" }).runs).toEqual([aRun("elsewhere")]);
		expect(withoutRecord(DRAFT, { label: "Note", id: "turn-1" }).branch).toEqual({ ...EDITED, inReplyTo: undefined });
		expect(withoutRecord(DRAFT, undefined), "a refusal that names no record leaves the draft").toBe(DRAFT);
	});
});

describe("a question sent", () => {
	it("takes the branch, the files and its session's runs, and leaves another session's runs for that session's next question", () => {
		const { taken, stays } = takenFrom(DRAFT, "here");
		expect(taken).toEqual({ ...DRAFT, runs: [aRun("here")] });
		expect(stays).toEqual({ ...CARRIES_NOTHING, runs: [aRun("elsewhere")] });
	});

	it("that isn't recorded returns what it took, before what the reader added since, and a branch opened since stays", () => {
		const { taken, stays } = takenFrom(DRAFT, "here");
		expect(putBack(stays, taken)).toEqual(DRAFT);
		expect(putBack({ branch: DISCUSSED, files: [aFile("later.txt")], runs: [] }, taken)).toEqual({
			branch: DISCUSSED,
			files: [aFile("lease.txt"), aFile("later.txt")],
			runs: [aRun("here")],
		});
	});
});

describe("the records a question names and the turn it replies to", () => {
	it("are an edited question's own, with the files and the runs", () => {
		expect(questionStates(DRAFT, ACTIVE)).toEqual({ patterns: [...EDITED.patterns, aFile("lease.txt").record, ...DRAFT.runs.map(({ pattern }) => pattern)], inReplyTo: "turn-1" });
	});

	it("are the active record's and a discussion's, which replies to the bar's turn where its badge is outside a turn", () => {
		expect(questionStates({ ...CARRIES_NOTHING, branch: DISCUSSED }, ACTIVE)).toEqual({
			patterns: [...(ACTIVE.carries?.bundle.patterns ?? []), ...DISCUSSED.patterns],
			inReplyTo: "bar-turn",
		});
	});

	it("are the active record's and the bar's turn where the question starts no branch", () => {
		expect(questionStates(CARRIES_NOTHING, ACTIVE)).toEqual({ patterns: ACTIVE.carries?.bundle.patterns, inReplyTo: "bar-turn" });
		expect(questionStates(CARRIES_NOTHING, { carries: null, repliesTo: null })).toEqual({ patterns: [], inReplyTo: undefined });
	});
});
