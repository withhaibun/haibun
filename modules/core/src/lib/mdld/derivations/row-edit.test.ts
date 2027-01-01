import { describe, expect, it } from "vitest";
import { Access, LinkRelations } from "../../domains/resources.js";
import { ACTION_STATUS } from "../../domains/action-status.js";
import { DECLARED_ROW_TERMS, type TLinkVocabulary } from "../domains/typed-links.js";
import { REFUSAL_CAUSE, RefusalError } from "../../domains/refusal-terms.js";
import {
	ROW_FIELD_IN_TEXT,
	ROW_FIELD_WITHOUT_LABEL,
	ROW_LABEL_STATES_ONE,
	ROW_STATES_OTHERWISE,
	ROW_STATUS_UNKNOWN,
	ROW_VALUE_NOT_PLAIN,
	RowEdit,
	rowFields,
	rowTargetWithoutAddress,
	type TRowValues,
} from "./row-edit.js";
import { labelsDeclaredIn, textStatements } from "./statements.js";

const WORKER = "did:key:worker";
const OTHER_WORKER = "did:key:other";
const FIELD_OF: Readonly<Record<string, string>> = {
	[DECLARED_ROW_TERMS.name]: "name",
	[DECLARED_ROW_TERMS.description]: "description",
	[DECLARED_ROW_TERMS.status]: "actionStatus",
	[DECLARED_ROW_TERMS.partOf]: "isPartOf",
	[LinkRelations.ESTIMATED_DURATION.rel]: "effort",
	[LinkRelations.SCHEDULED_TIME.rel]: "scheduledTime",
	[LinkRelations.CHECK.rel]: "check",
	[LinkRelations.BRANCH.rel]: "branch",
	[LinkRelations.AGENT.rel]: "agent",
	[LinkRelations.CONFORMS_TO.rel]: "conformsTo",
	[LinkRelations.REQUIRES.rel]: "requires",
};
const RANGE_OF: Readonly<Record<string, string>> = { agent: "Worker", conformsTo: "Document", requires: "Task" };
const TASK = { levels: [Access.confidential], id: "id", instrumentation: false, fieldOf: (term: string) => FIELD_OF[term], rangeOf: (field: string) => RANGE_OF[field] };
const vocab: TLinkVocabulary = {
	relRange: (rel) => Object.values(LinkRelations).find((entry) => entry.rel === rel)?.range,
	isType: (name) => ["Task", "Worker", "Document"].includes(name),
	types: () => ["Task", "Worker", "Document"],
	typeOf: (name) => (name === "Task" ? TASK : undefined),
	locatedAt: (id) => ({ persistedAs: id.startsWith("did:") ? "Worker" : "Document", id }),
};
const DOCUMENT = { path: "docs/plan/todo.md" };
const LABELS = [
	"[Agent:agent](https://schema.org/agent)",
	"[Effort:estimatedDuration](https://withhaibun.github.io/ns/estimatedDuration)",
	"[Scheduled:scheduledTime](https://schema.org/scheduledTime)",
	"[Check:check](https://withhaibun.github.io/ns/check)",
].join(", ");
const FIRST = `- [ ] <a id="Task:first"></a> **The first**. It has [a page](../page.md) to read. Agent: ${WORKER}. Effort: PT2H.`;
const SECOND =
	'- [ ] <a id="Task:second"></a> **The second** [in progress:actionStatus](https://schema.org/ActiveActionStatus). [Starts when:requires](#Task:first): the first ends';
const DOCUMENT_TEXT = [
	"# A plan",
	"",
	`The labels are ${LABELS}.`,
	"",
	'## <a id="Task:stage"></a> **The stage**',
	"",
	FIRST,
	`  ${SECOND}`,
	"",
	"A paragraph\tthat stays  as it is.",
	"",
].join("\n");

const edited = (id: string, values: TRowValues, text = DOCUMENT_TEXT): string => new RowEdit({ persistedAs: "Task", id }, vocab, DOCUMENT).edited(text, values);
const declared = (text: string, id: string) => textStatements(text, vocab, DOCUMENT).declared.find((row) => row.id === id);
const reached = (text: string, id: string, rel: string) =>
	textStatements(text, vocab, DOCUMENT)
		.facts.filter((fact) => fact.subject?.id === id && fact.rel === rel)
		.map(({ target }) => target.id);
const refusalOf = (edit: () => string) => {
	try {
		return edit();
	} catch (error) {
		if (error instanceof RefusalError) return error.refused;
		throw error;
	}
};
const invalid = (field: string, issue: string) => ({ cause: REFUSAL_CAUSE.invalid, field, issue });

describe("RowEdit (the edit of the row that declares a record)", () => {
	it("takes each field that rowFields lists for a document, and refuses each other", () => {
		const fields = [vocab.typeOf("Task")?.id ?? "", ...Object.values(FIELD_OF), "due"];
		const taken = rowFields("Task", fields, labelsDeclaredIn(DOCUMENT_TEXT, vocab), vocab);
		expect(taken).toEqual(["actionStatus", "effort", "scheduledTime", "check", "agent", "conformsTo", "requires"]);
		const unstatable = [ROW_FIELD_IN_TEXT, ROW_FIELD_WITHOUT_LABEL];
		const refused = fields.filter((field) =>
			unstatable.some((issue) => JSON.stringify(refusalOf(() => edited("first", { [field]: "x" }))) === JSON.stringify(invalid(field, issue))),
		);
		expect(refused).toEqual(fields.filter((field) => !taken.includes(field)));
	});

	it("writes a label the row doesn't state at the row's end, and leaves every other character of the document as it is", () => {
		const at = "2026-08-01T09:00:00.000Z";
		expect(edited("first", { scheduledTime: at })).toBe(DOCUMENT_TEXT.replace(FIRST, `${FIRST} Scheduled: ${at}.`));
		expect(edited("second", { scheduledTime: at })).toBe(DOCUMENT_TEXT.replace(SECOND, `${SECOND}. Scheduled: ${at}.`));
		expect(declared(edited("stage", { scheduledTime: at }), "stage")?.fields).toMatchObject({ scheduledTime: at });
	});
	it("replaces the value of a label the row states, a record's address or a text, and removes the label for an empty value", () => {
		expect(edited("first", { effort: "PT4H" })).toBe(DOCUMENT_TEXT.replace("PT2H", "PT4H"));
		const assigned = edited("first", { agent: [OTHER_WORKER] });
		expect(assigned).toBe(DOCUMENT_TEXT.replace(WORKER, OTHER_WORKER));
		expect(reached(assigned, "first", LinkRelations.AGENT.rel)).toEqual([OTHER_WORKER]);
		expect(reached(edited("first", { agent: [] }), "first", LinkRelations.AGENT.rel)).toEqual([]);
		expect(declared(edited("first", { effort: "" }), "first")?.fields).not.toHaveProperty("effort");
		expect(edited("first", { effort: "" }), "the last label is removed with the space before it").toBe(DOCUMENT_TEXT.replace(" Effort: PT2H.", ""));
	});
	it("states a status by the row's checkbox, in place of a link to another status, and by a link where the checkbox can't state it", () => {
		expect(edited("first", { actionStatus: ACTION_STATUS.completed })).toBe(DOCUMENT_TEXT.replace(FIRST, FIRST.replace("[ ]", "[x]")));
		const ticked = edited("second", { actionStatus: ACTION_STATUS.completed });
		expect(ticked).toBe(DOCUMENT_TEXT.replace(SECOND, SECOND.replace("[ ]", "[x]").replace(" [in progress:actionStatus](https://schema.org/ActiveActionStatus)", "")));
		expect(declared(edited("first", { actionStatus: ACTION_STATUS.active }), "first")?.fields).toMatchObject({ actionStatus: ACTION_STATUS.active });
		expect(declared(edited("stage", { actionStatus: ACTION_STATUS.completed }), "stage")?.fields).toMatchObject({ actionStatus: ACTION_STATUS.completed });
	});
	it("states an edge by a link that a markdown renderer follows, ahead of the row's labels, and leaves the words of a removed link", () => {
		const linked = edited("first", { conformsTo: ["tests/a_plan.feature.ts"] });
		expect(linked).toBe(DOCUMENT_TEXT.replace("Agent: did", "[a\\_plan.feature.ts:conformsTo](../../tests/a_plan.feature.ts). Agent: did"));
		expect(reached(linked, "first", LinkRelations.CONFORMS_TO.rel)).toEqual(["tests/a_plan.feature.ts"]);
		expect(edited("second", { requires: ["stage"] })).toBe(
			DOCUMENT_TEXT.replace(SECOND, `${SECOND.replace("[Starts when:requires](#Task:first)", "Starts when")} [stage:requires](#Task:stage).`),
		);
		expect(reached(edited("first", { conformsTo: [] }, linked), "first", LinkRelations.CONFORMS_TO.rel)).toEqual([]);
	});
	it("writes several fields at once, and nothing for a value the row states already, its name included", () => {
		const both = edited("first", { effort: "PT1H", actionStatus: ACTION_STATUS.completed });
		expect(declared(both, "first")?.fields).toMatchObject({ effort: "PT1H", actionStatus: ACTION_STATUS.completed });
		expect(edited("first", { id: "first", name: "The first", isPartOf: ["stage"], effort: "PT2H", agent: [WORKER] })).toBe(DOCUMENT_TEXT);
	});
	it("refuses a field the row can't state as a label, a checkbox or a link, by the field", () => {
		expect(refusalOf(() => edited("first", { name: "Another" }))).toEqual(invalid("name", ROW_FIELD_IN_TEXT));
		expect(refusalOf(() => edited("first", { isPartOf: ["second"] }))).toEqual(invalid("isPartOf", ROW_FIELD_IN_TEXT));
		expect(refusalOf(() => edited("first", { branch: "feat/a" }))).toEqual(invalid("branch", ROW_FIELD_WITHOUT_LABEL));
		expect(refusalOf(() => edited("first", { unknown: "a" }))).toEqual(invalid("unknown", ROW_FIELD_WITHOUT_LABEL));
		expect(refusalOf(() => edited("first", { actionStatus: "done" }))).toEqual(invalid("actionStatus", ROW_STATUS_UNKNOWN));
		expect(refusalOf(() => edited("first", { agent: [WORKER, OTHER_WORKER] }))).toEqual(invalid("agent", ROW_LABEL_STATES_ONE));
		expect(refusalOf(() => edited("first", { requires: ["elsewhere"] }))).toEqual(invalid("requires", rowTargetWithoutAddress("elsewhere")));
	});
	it.each([
		["a second line", 'one\n- [ ] <a id="Task:added"></a> **Added**'],
		["a carriage return", "one\rtwo"],
		["a line separator", "one\u2028two"],
		["a link", "[a page](https://example.org)"],
		["a bare web address", "see https://example.org/a"],
		["an autolink", "<https://example.org>"],
		["HTML", "<img src=x>"],
		["an anchor within code", '`<a id="Task:added"></a>`'],
		["emphasis", "**bold**"],
		["an open code span", "npm `run"],
		["a list", "- one"],
		["an entity", "&lt;a&gt;"],
	])("refuses a value that holds %s", (_, value) => {
		expect(refusalOf(() => edited("first", { check: value }))).toEqual(invalid("check", ROW_VALUE_NOT_PLAIN));
	});
	it("refuses a value that would state another field, or that the row would read as another value", () => {
		expect(refusalOf(() => edited("first", { check: "it runs. Effort: PT9H" }))).toEqual(invalid("check", ROW_STATES_OTHERWISE));
		expect(refusalOf(() => edited("first", { check: "it runs. Effort: PT2H" }))).toEqual(invalid("check", ROW_STATES_OTHERWISE));
		expect(refusalOf(() => edited("first", { conformsTo: ["/a.ts"] }))).toMatchObject({ cause: REFUSAL_CAUSE.invalid, field: "conformsTo" });
		expect(refusalOf(() => edited("first", { conformsTo: ["a) [b:requires](#Task:stage"] }))).toMatchObject({ cause: REFUSAL_CAUSE.invalid, field: "conformsTo" });
	});
	it("refuses a value that the reading of the row refuses, with the reading's reason", () => {
		expect(refusalOf(() => edited("first", { agent: ["docs/a.md"] }))).toMatchObject({ cause: REFUSAL_CAUSE.invalid, field: "agent" });
	});
});
