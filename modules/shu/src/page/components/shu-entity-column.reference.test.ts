// @vitest-environment jsdom
/**
 * A link to a record the store holds only as a reference is drawn as an absent target in a record's view, and a link to a record the store
 * holds isn't. The view of such a record offers the call its read's refusal names as the form that creates the record, with what the link
 * states of it filled in, and shows the record once the call returns.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { buildConcernCatalog, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal.js";
import { typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { RECORD_READ } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { callRefused, type TRemedy } from "@haibun/core/lib/rpc-wire.js";
import { rpcAnswer } from "@haibun/core/lib/test/rpc-answer.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { mounted, persistedTypeDefinition, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { UNHELD_LINK } from "./link-styles.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import type { ShuStepCaller } from "./shu-step-caller.js";

const ACTION = "Action";
const REQUIRES = LinkRelations.REQUIRES.rel;
const [BAKE, OVEN, FLOUR] = ["bake", "heat-oven", "mill-flour"];
const CREATE = stepNames("StoreStepper", "createTyped");
const STEPS = stepsShown(
	[
		{ ...stepNames("GraphStepper", RECORD_READ), pattern: "get {label} {id}" },
		{
			...CREATE,
			pattern: "create {label: persisted-type} {data: record-data}",
			paramDomains: { label: "persisted-type", data: "record-data" },
			recordData: { data: "label" },
			inputSchema: { type: "object", properties: { label: { type: "string" }, data: { type: "object" } }, required: ["label", "data"] },
		},
	],
	{},
	buildConcernCatalog(mapDefinitionsToDomains([persistedTypeDefinition(ACTION, { edges: { [REQUIRES]: { rel: REQUIRES, range: ACTION, reference: true } } })], resolveOrigin), []),
);
/** A record as a store states it, and a reference as a store states it, by its type and its id alone. */
const referenced = (id: string) => ({ "@id": recordIri(ACTION, id), "@type": ACTION });
const held = (id: string) => ({ ...referenced(id), id, name: id });
const read = (id: string, targets: object[]) => ({
	vertex: held(id),
	edges: targets.map((target) => ({ type: REQUIRES, direction: "out", target })),
	incomingCount: counted(0),
	stale: { invalidation: null },
	corrected: { correction: null },
	modelDerived: { verdict: VERDICT.refuted },
	taskStates: { tasks: [] },
});
const UNHELD = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: ACTION, id: OVEN }, namedBy: [{ record: { persistedAs: ACTION, id: BAKE }, rel: REQUIRES }] };
const refusedWith = (remedy: TRemedy) => () => rpcAnswer(callRefused(RECORD_READ, UNHELD, remedy), 422);

describe("a record held only as a reference, in a record's view", () => {
	let page: TShuTestHandle;
	/** What the site returns for a read of the oven's record. */
	let oven: () => ReturnType<typeof rpcAnswer>;
	beforeEach(() => {
		oven = refusedWith({ do: REMEDY.call, step: CREATE.method, params: { label: ACTION, data: { id: OVEN } } });
		page = setupShuTest({
			site: (method, params) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return rpcAnswer(STEPS, 200);
				if (!method.endsWith(`-${RECORD_READ}`)) return rpcAnswer({ verdict: VERDICT.proved }, 200);
				return params.id === OVEN ? oven() : rpcAnswer(read(BAKE, [referenced(OVEN), held(FLOUR)]), 200);
			},
		});
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
	});
	afterEach(() => {
		endPage();
		page.teardown();
	});
	const opened = async (id: string): Promise<HTMLElement | DocumentFragment> => {
		const column = await mounted(new ShuEntityColumn());
		await column.open(id, ACTION);
		await column.updateComplete;
		return column.renderRoot;
	};

	it("draws a link to it as an absent target the reader still follows, and a link to a record the store holds as any link", async () => {
		const links = [...(await opened(BAKE)).querySelectorAll<HTMLAnchorElement>(concernSelector(pageConcern("edge", REQUIRES)))];
		const absent = links.map((link) => [link.href.includes(OVEN), link.classList.contains(UNHELD_LINK)]);
		expect(absent).toEqual([
			[true, true],
			[false, false],
		]);
	});

	it("offers the form that creates it, with its type stated and its id filled in, and shows the record once it is created", async () => {
		const view = await opened(OVEN);
		const form = view.querySelector<ShuStepCaller>(SHU_TAG.STEP_CALLER);
		if (form === null) throw new Error("the view doesn't offer the form that creates the record");
		expect(form.step).toBe(CREATE.method);
		await vi.waitFor(() => expect(form.renderRoot.querySelector<HTMLInputElement>('[name="data.id"]')?.value).toBe(OVEN));
		expect(form.renderRoot.querySelector('[name="label"]'), "the type is the link's, so the reader doesn't choose it").toBeNull();
		oven = () => rpcAnswer(read(OVEN, []), 200);
		form.dispatchEvent(new CustomEvent(SHU_EVENT.STEP_SUCCESS, { bubbles: true, composed: true, detail: {} }));
		await vi.waitFor(() => expect(view.querySelector(concernSelector(pageConcern("reference-statement")))).toBeNull());
		await vi.waitFor(() => expect(view.textContent).toContain(OVEN));
		expect(view.querySelector(SHU_TAG.STEP_CALLER)).toBeNull();
	});

	it("states it without a form to a reader whom the read doesn't offer the call", async () => {
		oven = refusedWith(typeCollectionRemedy(ACTION));
		const view = await opened(OVEN);
		expect(view.querySelector(concernSelector(pageConcern("reference-statement")))).not.toBeNull();
		expect(view.querySelector(SHU_TAG.STEP_CALLER)).toBeNull();
	});
});
