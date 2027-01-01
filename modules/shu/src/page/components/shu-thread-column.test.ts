// @vitest-environment jsdom
/**
 * A thread that doesn't hold a reply links the record it was read from, and items given without a record link their type,
 * so the column leads on where it doesn't have a reply to show.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { rowsDrawn, setupShuTest, stepsShown, type TShuTestHandle, stepNames } from "../../test/setup.js";
import { declareRegistry, declareSpec } from "../../test/catalog-fixture.js";
import { curieOf } from "@haibun/core/lib/records/domains/unit.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { ShuThreadColumn } from "./shu-thread-column.js";
import "./shu-ref-element.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { CONVERSATION_LABEL, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";
import { STALE_FIELD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { RECORD_REL } from "@haibun/core/lib/domains/hypermedia.js";
import { ASK_PARAM, CONVERSATION_DOMAIN, CONVERSATION_LINK, CONVERSATION_MODEL_CLASS } from "@haibun/core/lib/conversation/domains/conversation-names.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { CHAT_DOMAINS } from "../ask/components/chat-pane.test-fake.js";
import { CELL_KIND } from "../derivations/cell-again.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { ShuCellAgain } from "./shu-cell-again.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const RELATED = { ...stepNames("GraphStepper", "getRelated"), pattern: "getRelated", contract: { read: true as const }, readsRecordsAt: Access.unrestricted };
const SHOWN = stepsShown([RELATED]);
const [EMAIL, MESSAGE] = ["Email", "m-1"];

describe("a thread without replies", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest({
			dispatch: (method) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return SHOWN;
				if (method === RELATED.method) return { items: [], contextRoot: MESSAGE };
				throw new Error(`unexpected ${method}`);
			},
		});
		declareRegistry(SHOWN);
	});
	afterEach(() => {
		handle.teardown();
	});

	const unrepliedRef = (view: ShuThreadColumn) => {
		const ref = view.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["thread-unreplied"])} ${SHU_TAG.REF}`);
		return { kind: ref?.getAttribute("kind"), target: JSON.parse(ref?.getAttribute("linkTarget") ?? "{}") };
	};

	it("links the record it was read from", async () => {
		const view = document.body.appendChild(new ShuThreadColumn());
		await view.open(EMAIL, MESSAGE);
		await view.updateComplete;
		expect(unrepliedRef(view)).toEqual({ kind: REF_DENOTES.individual, target: { persistedAs: EMAIL, id: MESSAGE } });
	});

	it("presents the records of its items, each by its own type or the thread's", () => {
		const view = new ShuThreadColumn();
		view.openItems([{ "@id": recordIri(EMAIL, "e1"), "@type": EMAIL }, { "@id": recordIri(EMAIL, "e2") }], EMAIL);
		expect(view.presents()).toEqual([
			{ label: EMAIL, id: "e1" },
			{ label: EMAIL, id: "e2" },
		]);
	});

	it("links the type of items given without a record", async () => {
		const view = document.body.appendChild(new ShuThreadColumn());
		view.openItems([], EMAIL);
		await view.updateComplete;
		expect(unrepliedRef(view)).toEqual({ kind: REF_DENOTES.type, target: { domain: EMAIL } });
	});
});

describe("a thread's edited record", () => {
	const NOTE = "Note";
	const EDITED = "2026-11-22T09:00:00.000Z";
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? SHOWN : { items: [] }) });
		declareRegistry(SHOWN);
		declareSpec({ types: [NOTE], rels: { [NOTE]: { updated: LinkRelations.UPDATED.rel } } });
	});
	afterEach(() => {
		handle.teardown();
	});

	it("shows that a record was edited, and when, where its type stamps an edit, and leaves a record that holds its first text unmarked", async () => {
		const view = document.body.appendChild(new ShuThreadColumn());
		const note = (id: string, updated?: string) => ({ id, name: id, generatedAtTime: "2026-11-22T08:00:00.000Z", ...(updated === undefined ? {} : { updated }), "@type": NOTE });
		view.openItems([note("edited", EDITED), note("first")], NOTE);
		await rowsDrawn(view);
		const marks = [...(view.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["thread-edited"])) ?? [])].map((mark) => mark.textContent);
		expect(marks).toEqual([`edited ${EDITED}`]);
	});

	it("declares its cards as column items, each reached through the column's one tab stop", async () => {
		const view = document.body.appendChild(new ShuThreadColumn());
		view.openItems([{ id: "first", name: "first", "@type": NOTE }], NOTE);
		await rowsDrawn(view);
		expect(view.items().map((card) => [card.dataset.id, card.tabIndex])).toEqual([["first", -1]]);
	});
});

describe("the records a thread card names", () => {
	const PERSON = "Person";
	const [SENDER, SUBJECT, ADDRESS] = ["from", "subject", "sender@example.com"];
	const [RECIPIENT, RELATED_TO] = ["to", "relatedTo"];
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? SHOWN : { items: [] }) });
		declareRegistry(SHOWN);
		declareSpec({
			types: [EMAIL, PERSON],
			idFields: { [EMAIL]: "messageId", [PERSON]: "id" },
			rels: { [EMAIL]: { messageId: LinkRelations.IDENTIFIER.rel, [SENDER]: LinkRelations.ATTRIBUTED_TO.rel, [SUBJECT]: LinkRelations.NAME.rel }, [PERSON]: {} },
			edgeRanges: { [EMAIL]: { [SENDER]: [PERSON], [RECIPIENT]: [PERSON] } },
		});
	});
	afterEach(() => {
		handle.teardown();
	});

	it("links the sender, the field its type declares with the attribution rel, in a row the virtualizer draws", async () => {
		const thread = document.body.appendChild(new ShuThreadColumn());
		thread.openItems([{ "@id": recordIri(EMAIL, MESSAGE), "@type": EMAIL, messageId: MESSAGE, [SENDER]: ADDRESS, [SUBJECT]: "hello" }], EMAIL);
		await rowsDrawn(thread);
		const sender = thread.shadowRoot?.querySelector(`${SHU_TAG.VIRTUAL_COLUMN} ${targetSelector(SHU_TARGETS["thread-sender"])}`);
		expect(sender?.getAttribute("linkTarget")).toBe(JSON.stringify({ persistedAs: PERSON, id: ADDRESS }));
	});

	it("links the record each other field names, by its type's edge or by the reference it holds", async () => {
		const thread = document.body.appendChild(new ShuThreadColumn());
		thread.openItems(
			[{ "@id": recordIri(EMAIL, MESSAGE), "@type": EMAIL, messageId: MESSAGE, [RECIPIENT]: [ADDRESS], [RELATED_TO]: { "@id": curieOf({ label: EMAIL, id: "m-0" }) } }],
			EMAIL,
		);
		await rowsDrawn(thread);
		const linked = [...(thread.shadowRoot?.querySelectorAll(`.extra-field ${SHU_TAG.REF}`) ?? [])].map((ref) => ref.getAttribute("linkTarget"));
		expect(linked).toEqual([JSON.stringify({ persistedAs: PERSON, id: ADDRESS }), JSON.stringify({ persistedAs: EMAIL, id: "m-0" })]);
	});
});

describe("a thread's stale cells", () => {
	const MODEL = "Model";
	const ASK = { ...stepNames("ModelStepper", "ask"), pattern: "ask ModelStepper" };
	const AT = "2026-12-06T00:00:00.000Z";
	const staleOf = (id: string) => ({
		invalidation: InvalidationSchema.parse({
			id: `inv-${id}`,
			actionStatus: ACTION_STATUS.completed,
			attempts: 1,
			scheduledTime: AT,
			invalidatedType: NOTE_LABEL,
			invalidatedId: id,
			atTime: AT,
			depth: 1,
			generatedAtTime: AT,
			accessLevel: Access.confidential,
		}),
	});
	const STATED = { statement: { functor: "shown", args: [], options: [] }, line: "show the records" };
	const EDIT = { method: stepMethodName("GraphStepper", "updateVertex"), params: { label: NOTE_LABEL, id: "step" } };
	let handle: TShuTestHandle;
	beforeEach(() => {
		const catalog = catalogOf({
			types: [NOTE_LABEL, MODEL],
			rels: { [NOTE_LABEL]: { [LinkRelations.ADDRESSED_TO.rel]: LinkRelations.ADDRESSED_TO.rel } },
			edgeRanges: { [NOTE_LABEL]: { [LinkRelations.ADDRESSED_TO.rel]: [MODEL] } },
			subClassOf: { [MODEL]: [CONVERSATION_MODEL_CLASS] },
			links: { [MODEL]: { [CONVERSATION_LINK]: { method: ASK.method, param: ASK_PARAM.model, summary: "Ask a Model" } } },
		});
		const shown = stepsShown(
			[
				{
					...ASK,
					paramDomains: { [ASK_PARAM.model]: "text", [ASK_PARAM.question]: CONVERSATION_DOMAIN.QUESTION },
					contract: { read: false, products: CONVERSATION_DOMAIN.RESPONSE },
				},
			],
			CHAT_DOMAINS,
			catalog,
		);
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? shown : { items: [] }) });
		declareRegistry(shown);
	});
	afterEach(() => {
		handle.teardown();
	});

	it("shows each stale cell's badge with the control that evaluates it again, and takes the edit call a cell offers as no edge", async () => {
		const view = document.body.appendChild(new ShuThreadColumn());
		const note = (id: string, fields: Record<string, unknown>) => ({ id, name: id, generatedAtTime: AT, accessLevel: Access.confidential, "@type": NOTE_LABEL, ...fields });
		view.openProducts({
			items: [
				note("step", { statement: STATED, [STALE_FIELD]: staleOf("step"), _links: { [RECORD_REL.edit]: EDIT } }),
				note("question", {
					[LinkRelations.CONTEXT.rel]: referenceTo(CONVERSATION_LABEL, "talk"),
					[STALE_FIELD]: staleOf("question"),
					_edges: [{ type: LinkRelations.ADDRESSED_TO.rel, targetId: "provider:model" }],
				}),
				note("current", { statement: STATED, [STALE_FIELD]: { invalidation: null } }),
				{ id: "provider:model", name: "a model", "@type": MODEL },
			],
		});
		await rowsDrawn(view);
		const root = view.shadowRoot;
		const stale = [...(root?.querySelectorAll(`[data-concern="${SHU_CONCERNS["thread-staleness"]}"]`) ?? [])].map((badge) => badge.getAttribute("data-concern-key"));
		expect(stale, "the current cell shows no badge").toEqual(["step", "question"]);
		const controls = [...(root?.querySelectorAll<ShuCellAgain>(SHU_TAG.CELL_AGAIN) ?? [])];
		expect(controls.map(({ cell }) => cell)).toEqual([
			{ kind: CELL_KIND.step, cell: { persistedAs: NOTE_LABEL, id: "step" }, statement: STATED },
			{ kind: CELL_KIND.question, session: "talk", question: "question", targetType: MODEL, target: "provider:model" },
		]);
		expect(itemAt(controls, 0).edit?.({}), "the step cell's control writes it through the edit call its item offers, at its level").toEqual({
			...EDIT,
			params: { ...EDIT.params, data: { accessLevel: Access.confidential } },
		});
		expect(view.summarizeForContext()?.items, "an edit call isn't a reply").toEqual(expect.not.arrayContaining([expect.objectContaining({ inReplyTo: NOTE_LABEL })]));
	});
});
