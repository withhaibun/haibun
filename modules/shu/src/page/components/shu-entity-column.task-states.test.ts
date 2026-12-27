// @vitest-environment jsdom
/** A task's view states its task states in its Details, with a link to each record it waits for, as its read states them; a record its
 *  read states no task state for, and a held copy whose read didn't read them, show none. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { STALENESS_UNREAD, type TTaskStatesOfRead } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { TASK_STATE } from "@haibun/core/lib/records/domains/task-state.js";
import { SHU_TAG } from "../../domains/elements.js";
import { clearStoredFields, makeEntityDispatch, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { ASKING } from "../ask/components/chat-pane.test-fake.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";

const ACTION = "Action";
const TASK = { persistedAs: ACTION, id: "next" };
const FIRST = { persistedAs: ACTION, id: "first" };
const TEST = { persistedAs: EARL_LABEL.testCase, id: "config.json#/features/release.feature#Release" };

describe("a task's states in its view", () => {
	let handle: TShuTestHandle;
	let taskStates: TTaskStatesOfRead;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const entity = () => ({
			vertex: { "@id": recordIri(ACTION, TASK.id), id: TASK.id },
			edges: [],
			incomingCount: counted(0),
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates,
		});
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity, concerns: catalogOf({ types: [ACTION] }), asks: ASKING }) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	/** Opens the task's view, and returns its pane once it shows the record. */
	const opened = async (): Promise<ShuColumnPane> => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open(TASK.id, ACTION);
		await vi.waitFor(() => {
			if (el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["entity-stub"])}, ${targetSelector(SHU_TARGETS["entity-details"])}`) === null)
				throw new Error("the record isn't shown yet");
		});
		await el.updateComplete;
		return pane;
	};
	const statesOf = (pane: ShuColumnPane) => pane.shadowRoot?.querySelector(".task-states");

	it("states a blocked task's states and links the record it waits for", async () => {
		taskStates = { tasks: [{ ...TASK, states: [TASK_STATE.open, TASK_STATE.blocked], prerequisites: [FIRST], waitsFor: [FIRST], unresolved: [], tests: [] }] };
		const pane = await opened();
		const states = await vi.waitFor(() => {
			const found = statesOf(pane);
			if (!found) throw new Error("the task states aren't shown yet");
			return found;
		});
		expect(states.textContent).toContain(`${TASK_STATE.open}, ${TASK_STATE.blocked}`);
		const waitsFor = pane.shadowRoot?.querySelector(".task-waits-for");
		expect(waitsFor?.textContent).toContain(FIRST.id);
		expect(JSON.parse(waitsFor?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "null"), "the record it waits for is a link to it").toEqual(FIRST);
	});

	it("links each test a task conforms to, though the task holds no state, since its own edge names the document that declares the test", async () => {
		taskStates = { tasks: [{ ...TASK, states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [TEST] }] };
		const pane = await opened();
		const conformsTo = await vi.waitFor(() => {
			const found = pane.shadowRoot?.querySelector(".task-conforms-to");
			if (!found) throw new Error("the tests aren't shown yet");
			return found;
		});
		expect(JSON.parse(conformsTo.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "null"), "the test is a link to it").toEqual(TEST);
	});

	it("states nothing for a record that holds no task state, or a held copy that didn't read them", async () => {
		taskStates = { tasks: [{ ...TASK, states: [], prerequisites: [], waitsFor: [], unresolved: [], tests: [] }] };
		expect(statesOf(await opened())).toBeFalsy();
		taskStates = { unread: STALENESS_UNREAD.heldCopy };
		expect(statesOf(await opened())).toBeFalsy();
	});
});
