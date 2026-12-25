// @vitest-environment jsdom
/** A reader should be able to tell a stored copy from a fresh one: an individual served from the session copy or, when
 *  the server cannot be reached, the persisted browser store carries such a claim; a freshly fetched one doesn't. A copy that lacks its
 *  body's text states so once its read ends, with the read of the record as its remedy. */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { bodyWithoutTextRefusal, ShuEntityColumn } from "./shu-entity-column.js";
import { READ_AGAIN_DO, readAgainOf } from "../domains/refusal.js";

import { setupShuTest, makeEntityDispatch, refusalsIn, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { SHU_TAG } from "../../domains/elements.js";

const badge = (el: ShuEntityColumn): string | undefined => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-from-store"]))?.textContent ?? undefined;

describe("shu-entity-column stored-copy indication", () => {
	let handle: TShuTestHandle;
	/** The bodies the site's read states of the record. */
	let bodies: Record<string, unknown>[];
	beforeEach(() => {
		endPage();
		bodies = [];
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		handle = setupShuTest({
			dispatch: makeEntityDispatch({
				entity: () => ({
					vertex: { "@id": recordIri("Task", "t1"), title: "a task", hasBody: bodies },
					edges: [],
					incomingCount: { total: 0, saturated: false },
					stale: { invalidation: null },
					corrected: { correction: null },
					modelDerived: { verdict: VERDICT.refuted },
					taskStates: { tasks: [] },
				}),
			}),
		});
	});
	afterEach(() => handle.teardown());

	const open = async (): Promise<ShuEntityColumn> => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		await el.updateComplete;
		return el;
	};

	it("doesn't make a claim about a freshly fetched individual", async () => {
		const el = await open();
		expect(badge(el)).toBeUndefined();
	});

	it("indicates it while a second view shows the copy already held, until the read of that view returns", async () => {
		await open(); // resolves and holds it
		const second = document.body.appendChild(new ShuEntityColumn());
		const opening = second.open("t1", "Task");
		await second.updateComplete;
		expect(badge(second)).toContain("copy held this session");
		await opening;
		await second.updateComplete;
		expect(badge(second)).toBeUndefined();
	});

	it("states that a copy lacks its body's text once its read ends, and reads the record again as the remedy", async () => {
		bodies = [{ id: "b1", mediaType: MEDIA_TYPE.plain }];
		const el = await open();
		expect(refusalsIn(el)).toMatchObject([{ error: bodyWithoutTextRefusal(MEDIA_TYPE.plain), remedy: { do: READ_AGAIN_DO, reads: { said: "Task t1" } } }]);
		const second = document.body.appendChild(new ShuEntityColumn());
		const opening = second.open("t1", "Task");
		await second.updateComplete;
		expect(refusalsIn(second), "while the read of a held copy is under way").toEqual([]);
		await opening;
		bodies = [{ id: "b1", mediaType: MEDIA_TYPE.plain, content: "the text of the body" }];
		const remedy = refusalsIn(el)[0]?.remedy;
		if (remedy?.do !== READ_AGAIN_DO) throw new Error("the statement offers no read again");
		readAgainOf(remedy)?.();
		await vi.waitFor(() => expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["body-content"]))?.textContent).toContain("the text of the body"));
		expect(refusalsIn(el)).toEqual([]);
	});
});
