// @vitest-environment jsdom
/** A record's pane shows the badge of a record a model took part in, which names the model and opens its influence; shows `unknown`, with its cause, where the reader can't read whether one did; and shows none where no model did. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { INFLUENCE_LABEL, TAGGING_LABEL } from "@haibun/core/lib/domains/resources.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { DERIVATION_UNREAD, type TModelDerivation } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { clearStoredFields, makeEntityDispatch, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { ASKING } from "../ask/components/chat-pane.test-fake.js";
import { modelDerivedBadge } from "../derivations/state-badge.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuColumnPane } from "./shu-column-pane.js";

const TAGGING = { persistedAs: TAGGING_LABEL, id: "t1" };

describe("whether a model took part in a record, in the record's pane", () => {
	let handle: TShuTestHandle;
	let modelDerived: TModelDerivation;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const entity = () => ({
			vertex: { "@id": recordIri(TAGGING_LABEL, TAGGING.id), id: TAGGING.id, generatedAtTime: "2026-12-07T00:00:00.000Z" },
			edges: [],
			incomingCount: counted(0),
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived,
			taskStates: { tasks: [] },
		});
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity, concerns: catalogOf({ types: [TAGGING_LABEL, INFLUENCE_LABEL] }), asks: ASKING }) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	/** The badge of the tagging's pane once the pane shows the record, or null. */
	const badge = async (): Promise<HTMLButtonElement | null> => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open(TAGGING.id, TAGGING_LABEL);
		await vi.waitFor(() => {
			if (el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["entity-stub"])}, ${targetSelector(SHU_TARGETS["entity-details"])}`) === null)
				throw new Error("the record isn't shown yet");
		});
		await el.updateComplete;
		return pane.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["record-model-derived"](TAGGING.id))) ?? null;
	};
	const text = (shown: HTMLButtonElement | null) => shown?.textContent.replace(/\s+/g, " ").trim();

	it("names the model, and opens its influence", async () => {
		modelDerived = { verdict: VERDICT.proved, influences: [{ id: "i-1", agent: "example:thinker" }] };
		const shown = await badge();
		expect(text(shown)).toBe(`${SYMBOLS[BADGE_STATE.modelDerived].glyph} ${BADGE_STATE.modelDerived}`);
		expect(shown?.getAttribute("aria-label")).toBe(`${BADGE_STATE.modelDerived}: example:thinker took part in what it states`);
		expect(modelDerivedBadge(modelDerived, TAGGING)?.badge.derivation).toEqual(individualRemedy({ persistedAs: INFLUENCE_LABEL, id: "i-1" }));
	});

	it("is unknown, with its cause, where the reader can't read whether a model took part in it", async () => {
		modelDerived = { verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.unreadable };
		const shown = await badge();
		expect(text(shown)).toBe(`${SYMBOLS[BADGE_STATE.unknown].glyph} ${BADGE_STATE.unknown}`);
		expect(shown?.getAttribute("aria-label")).toBe(`${BADGE_STATE.unknown}: ${modelDerivedBadge(modelDerived, TAGGING)?.sentence}`);
	});

	it("isn't shown where no model took part in it", async () => {
		modelDerived = { verdict: VERDICT.refuted };
		expect(await badge()).toBeNull();
	});
});
