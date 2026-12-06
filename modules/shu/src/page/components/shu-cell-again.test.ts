// @vitest-environment jsdom
/** A stale cell's control: a stale step cell's view shows it beside the stale badge, a question cell's control raises the event the actions bar
 *  sends its question again on, and a step cell's control shows the refusal of a dispatch the page can't write back. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { heldRecordIri } from "@haibun/core/lib/test/declared-types.js";
import { InvalidationSchema } from "@haibun/core/lib/records/domains/invalidation.js";
import { QUEUED_STATUS } from "@haibun/core/lib/records/domains/queue.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { clearStoredFields, makeEntityDispatch, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { CELL_KIND } from "../derivations/cell-again.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuCellAgain } from "./shu-cell-again.js";

const AT = "2026-12-06T00:00:00.000Z";
const CELL = { persistedAs: NOTE_LABEL, id: "n1" };
const STATED = { statement: { functor: "shown", args: [], options: [] }, line: "show the records" };
const STALE = {
	invalidation: InvalidationSchema.parse({
		id: "inv-1",
		actionStatus: QUEUED_STATUS.completed,
		attempts: 1,
		scheduledTime: AT,
		invalidatedType: NOTE_LABEL,
		invalidatedId: CELL.id,
		atTime: AT,
		depth: 1,
		generatedAtTime: AT,
		accessLevel: "private",
	}),
};
const control = (root: ParentNode | null | undefined, id: string) => root?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["cell-again"](id)));

describe("a stale cell's control", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
		const entity = () => ({
			vertex: { "@id": heldRecordIri(NOTE_LABEL, CELL.id), id: CELL.id, author: "did:key:z6Mk", generatedAtTime: AT, statement: STATED },
			edges: [],
			incomingCount: counted(0),
			stale: STALE,
			corrected: { correction: null },
		});
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity, concerns: catalogOf({ types: [NOTE_LABEL] }) }) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	it("shows a stale step cell's control beside its stale badge", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open(CELL.id, NOTE_LABEL);
		const cell = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector<ShuCellAgain>(SHU_TAG.CELL_AGAIN);
			if (!found) throw new Error("the cell's control isn't shown yet");
			return found;
		});
		expect(cell.cell).toEqual({ kind: CELL_KIND.step, cell: CELL, statement: STATED });
		await cell.updateComplete;
		expect(control(cell.shadowRoot, CELL.id)?.textContent).toBe("Evaluate again");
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
		const refusal = await vi.waitFor(() => {
			const found = cell.shadowRoot?.querySelector(SHU_TAG.REFUSAL);
			if (!found) throw new Error("the refusal isn't shown yet");
			return found;
		});
		expect(refusal.shadowRoot?.textContent).toContain("doesn't offer this page's key its edit call");
	});
});
