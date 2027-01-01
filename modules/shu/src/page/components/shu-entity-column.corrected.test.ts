// @vitest-environment jsdom
/** A record whose read states a held correction shows the refuted badge, which names the correction and whose Discuss control states the
 *  assertion it rests on; a record whose read states none, or didn't read one, shows no refuted badge. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { counted } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, TAGGING_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EARL_LABEL, EARL_MODE, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { anIndividual } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { STALENESS_UNREAD, type TCorrectionRead } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { clearStoredFields, makeEntityDispatch, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { endPage } from "../adapters/page-held.js";
import { ASKING } from "../ask/components/chat-pane.test-fake.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const AT = "2026-12-07T00:00:00.000Z";
const TAGGING = { persistedAs: TAGGING_LABEL, id: "t1" };
/** The correction a person holds over the tagging's claim. */
const CORRECTION = {
	assertion: "a-1",
	assertedBy: "did:key:reader",
	mode: EARL_MODE.manual,
	outcome: EARL_OUTCOME.failed,
	info: "the passage names another trail",
	generatedAtTime: AT,
	accessLevel: Access.confidential,
};
const badgeOf = (el: ShuColumnPane) => el.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["record-correction"](TAGGING.id)));

describe("a record's refuted badge", () => {
	let handle: TShuTestHandle;
	let corrected: TCorrectionRead;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const entity = () => ({
			vertex: { "@id": recordIri(TAGGING_LABEL, TAGGING.id), id: TAGGING.id, generatedAtTime: AT },
			edges: [],
			incomingCount: counted(0),
			stale: { invalidation: null },
			corrected,
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		});
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity, concerns: catalogOf({ types: [TAGGING_LABEL] }), asks: ASKING }) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	/** Opens the tagging's view, and returns it once it shows the record. */
	const opened = async (): Promise<ShuColumnPane> => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open(TAGGING.id, TAGGING_LABEL);
		await vi.waitFor(() => {
			if (el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["entity-stub"])}, ${targetSelector(SHU_TARGETS["entity-details"])}`) === null)
				throw new Error("the record isn't shown yet");
		});
		await el.updateComplete;
		return pane;
	};

	it("shows refuted for a held correction, states who corrected the claim and why, and discusses with the assertion it rests on", async () => {
		corrected = { correction: CORRECTION };
		const el = await opened();
		const badge = await vi.waitFor(() => {
			const found = badgeOf(el);
			if (!found) throw new Error("the refuted badge isn't shown yet");
			return found;
		});
		expect(badge.textContent.replace(/\s+/g, " ").trim()).toBe(`${SYMBOLS[BADGE_STATE.refuted].glyph} ${BADGE_STATE.refuted}`);
		expect(badge.getAttribute("aria-label")).toBe(`${BADGE_STATE.refuted}: did:key:reader corrected its claim at ${AT}: the passage names another trail`);
		const discussed = new Promise<unknown>((resolve) => document.addEventListener(SHU_EVENT.DISCUSS, (e) => resolve((e as CustomEvent).detail), { once: true }));
		const discuss = badge.parentElement?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["state-badge-discuss"](`${SHU_CONCERNS["record-correction"]}/${TAGGING.id}`)));
		if (!discuss) throw new Error("the badge doesn't show its Discuss control");
		discuss.click();
		expect(await discussed).toEqual({
			patterns: [anIndividual(TAGGING_LABEL, TAGGING.id), anIndividual(EARL_LABEL.assertion, "a-1")],
			assertion: { assertion: "a-1", outcome: EARL_OUTCOME.failed, accessLevel: Access.confidential },
		});
	});

	it("shows no refuted badge where no correction holds", async () => {
		corrected = { correction: null };
		expect(badgeOf(await opened())).toBeNull();
	});

	it("shows no refuted badge for a read that didn't read the record's correction", async () => {
		corrected = { unread: STALENESS_UNREAD.heldCopy };
		expect(badgeOf(await opened())).toBeNull();
	});
});
