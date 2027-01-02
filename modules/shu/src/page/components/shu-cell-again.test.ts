// @vitest-environment jsdom
/** A stale cell's control: a stale step cell's view shows it beside the stale badge, a question cell's control raises the event the actions bar
 *  sends its question again on, a step cell's control shows the refusal of a dispatch the page can't write back, and a step cell that
 *  states an assertion set is proved under the set. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { RECORD_CHANGE } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ASSUMING_PARAM, RPC_METHOD, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { SHOW_STEP_DEFINITIONS_METHOD, VALIDATE_STEP_METHOD } from "@haibun/core/lib/step-discovery.js";
import { pageConcern, SHU_TARGETS } from "../../domains/concern-targets.js";
import { clearStoredFields, makeEntityDispatch, setupShuTest, stepsShown, type TShuTestHandle, refusalsIn } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { CELL_KIND } from "../derivations/cell-again.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { ShuCellAgain } from "./shu-cell-again.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { withoutEditRefusal } from "../pipelines/cell-again.js";

const AT = "2026-12-06T00:00:00.000Z";
const CELL = { persistedAs: NOTE_LABEL, id: "n1" };
const STATED = { statement: { functor: "shown", args: [], options: [] }, line: "show the records" };
const STALE = {
	invalidation: InvalidationSchema.parse({
		id: "inv-1",
		actionStatus: ACTION_STATUS.completed,
		attempts: 1,
		scheduledTime: AT,
		invalidatedType: NOTE_LABEL,
		invalidatedId: CELL.id,
		atTime: AT,
		depth: 1,
		generatedAtTime: AT,
		accessLevel: Access.confidential,
	}),
};
const SOURCE = { persistedAs: NOTE_LABEL, id: "n2" };
/** The changes that made the cell stale: a source that changed, and a source that a tag added. */
const CHANGES = [
	{ record: SOURCE, change: RECORD_CHANGE.changed, atTime: AT },
	{ record: { persistedAs: "Tagging", id: "t1" }, about: { persistedAs: NOTE_LABEL, id: "n3" }, change: RECORD_CHANGE.added, atTime: AT },
];
const control = (root: ParentNode | null | undefined, id: string) => root?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["cell-again"](id)));

describe("a stale cell's control", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		const entity = () => ({
			vertex: { "@id": recordIri(NOTE_LABEL, CELL.id), id: CELL.id, author: "did:key:z6Mk", generatedAtTime: AT, accessLevel: Access.confidential, statement: STATED },
			edges: [],
			incomingCount: counted(0),
			stale: { ...STALE, changes: CHANGES },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		});
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity, concerns: catalogOf({ types: [NOTE_LABEL] }) }) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	it("shows a stale step cell's control beside its stale badge at the top of its view, above each change that made it stale", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		await el.open(CELL.id, NOTE_LABEL);
		const cell = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector<ShuCellAgain>(SHU_TAG.CELL_AGAIN);
			if (!found) throw new Error("the cell's control isn't shown yet");
			return found;
		});
		expect(cell.cell).toEqual({ kind: CELL_KIND.step, cell: CELL, statement: STATED, author: "did:key:z6Mk" });
		await cell.updateComplete;
		expect(control(cell.shadowRoot, CELL.id)?.textContent).toBe("Evaluate again");
		const listed = [...(el.shadowRoot?.querySelectorAll<HTMLElement>(concernSelector(pageConcern("record-change"))) ?? [])];
		expect(listed.map((item) => [item.dataset.concernKey, item.querySelector(SHU_TAG.REF)?.getAttribute("linktarget"), item.textContent?.trim().replace(/\s+/g, " ")])).toEqual([
			[SOURCE.id, JSON.stringify(SOURCE), expect.stringMatching(/^n2 changed, /)],
			["n3", JSON.stringify(CHANGES[1]?.about), expect.stringMatching(/^n3 added by a Tagging, /)],
		]);
	});

	it("raises the event that sends a question cell's question again to the model its turn named", async () => {
		const again = { session: "q0", question: "q1", targetType: "Kihan", target: "provider:model" };
		const cell = document.body.appendChild(new ShuCellAgain());
		cell.cell = { kind: CELL_KIND.question, ...again };
		await cell.updateComplete;
		const asked = new Promise<unknown>((resolve) => document.addEventListener(SHU_EVENT.QUESTION_AGAIN, (e) => resolve((e as CustomEvent).detail), { once: true }));
		const button = control(cell.shadowRoot, again.question);
		expect(button?.textContent).toBe("Ask again");
		button?.click();
		expect(await asked).toEqual(again);
	});

	it("shows the refusal of a step cell whose read doesn't offer the page's key its edit call", async () => {
		const cell = document.body.appendChild(new ShuCellAgain());
		cell.cell = { kind: CELL_KIND.step, cell: CELL, statement: STATED };
		await cell.updateComplete;
		control(cell.shadowRoot, CELL.id)?.click();
		await vi.waitFor(() => expect(refusalsIn(cell)).toMatchObject([{ error: withoutEditRefusal(CELL) }]));
	});

	it("proves a step cell that states an assertion set under the set, and states the proof, which writes no cell", async () => {
		handle.teardown();
		const set = { persistedAs: EARL_LABEL.assertionSet, id: "set-1" };
		const resolved = { valid: true, method: RPC_METHOD.INDIVIDUAL_IS_A, values: { address: `${CELL.persistedAs}:${CELL.id}`, expression: "Note" }, readings: {} };
		const called: Array<{ method: string; params: Record<string, unknown> }> = [];
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD)
					return stepsShown([{ method: VALIDATE_STEP_METHOD, stepperName: "Haibun", stepName: "validateStep", pattern: "validate step {text}" }]);
				called.push({ method, params });
				return method === VALIDATE_STEP_METHOD ? resolved : {};
			},
		});
		const cell = document.body.appendChild(new ShuCellAgain());
		cell.cell = { kind: CELL_KIND.step, cell: CELL, statement: STATED, assuming: set };
		await cell.updateComplete;
		control(cell.shadowRoot, CELL.id)?.click();
		const proved = await vi.waitFor(() => {
			const found = cell.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["cell-proved-assuming"](CELL.id)));
			if (!found) throw new Error("the proof isn't stated yet");
			return found;
		});
		expect(proved.getAttribute("role")).toBe("status");
		expect(proved.getAttribute("aria-label")).toBe(`Proved assuming ${set.persistedAs} ${set.id}`);
		expect(called).toEqual([
			{ method: VALIDATE_STEP_METHOD, params: { text: STATED.line } },
			{ method: RPC_METHOD.ASSUMING, params: { [ASSUMING_PARAM.set]: set, [ASSUMING_PARAM.statements]: { method: resolved.method, params: resolved.values } } },
		]);
		expect(refusalsIn(cell)).toEqual([]);
	});
});
