// @vitest-environment jsdom
/** The claims the reasoner made about a record show with the record: each claim with its status, its sentence and its proof, a
 *  claim of a field the record lacks among them, and a field's status beside the field, described by the claim's sentence. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { STATEMENT_STATUS, STATUS_MARK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { clearStoredFields, setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { pagePreferences } from "../root.js";
import { SHU_TAG } from "../../domains/elements.js";
import { endPage } from "../adapters/page-held.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import type { TRecordClaim } from "../domains/claims.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EXTRACTING_STEP, QUOTE, QUOTED_TASK_SPEC, quotedTaskEntity, quotedTaskReads } from "../../test/quoted-task.js";
import { BADGE_MARK, BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const TITLED = "the Task has its title";
const OWNED = "the Task has its owner";
const CONSISTENT = "the Task is consistent with the ontology";
/** The steps that wrote the Task t1, each making claims about it. */
const WROTE = { label: SEQ_PATH_LABEL, id: "1795000000000-1.0.3", title: "1795000000000-1.0.3" };
const WROTE_AGAIN = { label: SEQ_PATH_LABEL, id: "1795000000000-1.0.4", title: "1795000000000-1.0.4" };
/** The claims about the Task t1: its title proved, its missing owner unknown, and its consistency proved, then its consistency
 *  proved again by the step that wrote it again. */
const CLAIMS: readonly TRecordClaim[] = [
	{ test: TITLED, field: "title", verdict: VERDICT.proved, proof: "the call's facts derive the title", madeBy: WROTE },
	{ test: OWNED, field: "owner", verdict: VERDICT.unknown, proof: "the call's facts don't derive the owner", madeBy: WROTE },
	{ test: CONSISTENT, verdict: VERDICT.proved, proof: "the reasoner doesn't entail the Task a member of two disjoint classes", madeBy: WROTE },
	{ test: CONSISTENT, verdict: VERDICT.proved, proof: "the reasoner doesn't entail the Task a member of two disjoint classes", madeBy: WROTE_AGAIN },
];

/** The site of the Task t1, whose title the Body b1 quotes, with `claims` about the Task. */
const taskDispatch = (claims: readonly TRecordClaim[]) =>
	makeEntityDispatch({ entity: quotedTaskEntity, claims: (subject) => (subject === "Task:t1" ? claims : []), concerns: catalogOf(QUOTED_TASK_SPEC) });

describe("shu-entity-column claims", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
		handle = setupShuTest({ dispatch: taskDispatch(CLAIMS) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	it("lists each claim with its status and proof, a claim of a field the record lacks among them", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const claims = await vi.waitFor(() => {
			const listed = [...(el.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["entity-claim"])) ?? [])];
			if (listed.length === 0) throw new Error("the claims aren't shown yet");
			return listed;
		});
		expect(claims.map((claim) => claim.querySelector(targetSelector(SHU_TARGETS["entity-claim-status"]))?.getAttribute("aria-label"))).toEqual([
			`${VERDICT.proved}: ${TITLED}`,
			`${VERDICT.unknown}: ${OWNED}`,
			`${VERDICT.proved}: ${CONSISTENT}`,
			`${VERDICT.proved}: ${CONSISTENT}`,
		]);
		expect(claims.map((claim) => claim.querySelector(targetSelector(SHU_TARGETS["entity-claim-status"]))?.textContent?.trim())).toEqual([
			"✓ proved",
			"? unknown",
			"✓ proved",
			"✓ proved",
		]);
		expect(claims[1]?.querySelector("details")?.textContent, "the proof of the missing field's claim").toContain("don't derive the owner");
	});

	it("lists the claims of each step that wrote the record under a link to the step", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const steps = await vi.waitFor(() => {
			const listed = [...(el.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["entity-claim-made-by"])) ?? [])];
			if (listed.length === 0) throw new Error("the claims' steps aren't shown yet");
			return listed;
		});
		expect(steps.map((step) => step.textContent)).toEqual([WROTE.title, WROTE_AGAIN.title]);
		expect(
			steps.map((step) => step.closest("li")?.querySelectorAll(targetSelector(SHU_TARGETS["entity-claim"])).length),
			"each step's claims",
		).toEqual([3, 1]);
	});

	it("retains an open proof per record and declaring step after remounting", async () => {
		const open = async (): Promise<ShuEntityColumn> => {
			const view = document.body.appendChild(new ShuEntityColumn());
			await view.open("t1", "Task");
			await vi.waitFor(() => expect(view.shadowRoot?.querySelectorAll(targetSelector(SHU_TARGETS["entity-claim-proof"]))).toHaveLength(CLAIMS.length));
			return view;
		};
		const proofs = (view: ShuEntityColumn): HTMLDetailsElement[] => [
			...(view.shadowRoot?.querySelectorAll<HTMLDetailsElement>(targetSelector(SHU_TARGETS["entity-claim-proof"])) ?? []),
		];
		const view = await open();
		const proof = proofs(view)[2];
		if (!proof) throw new Error("the record doesn't have its consistency proof");
		proof.open = true;
		proof.dispatchEvent(new Event("toggle"));
		await view.updateComplete;
		expect(proofs(view).map((held) => held.open)).toEqual([false, false, true, false]);
		pagePreferences().flush();
		view.remove();
		const reopened = await open();
		expect(proofs(reopened).map((held) => held.open)).toEqual([false, false, true, false]);
	});

	it("shows a field's status beside its value, described by the claim's sentence", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const status = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-status"]("title")));
			if (found === null || found === undefined) throw new Error("the title's status isn't shown yet");
			return found;
		});
		expect(status.getAttribute("aria-label")).toBe(`${VERDICT.proved}: ${TITLED}`);
		expect(status.closest(targetSelector(SHU_TARGETS["entity-field"]("title"))), "beside the title's value").not.toBeNull();
	});

	it("links a field to the passage that quotes its value, named by where it is quoted and the step that extracted it", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const link = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector<HTMLAnchorElement>(targetSelector(SHU_TARGETS["entity-field-evidence"]("title")));
			if (found === null || found === undefined) throw new Error("the title's quote isn't linked yet");
			return found;
		});
		expect(link.getAttribute("aria-label")).toBe(`the title as Body b1 quotes it, which step ${EXTRACTING_STEP} extracted`);
		expect(decodeURIComponent(decodeURIComponent(link.getAttribute("href") ?? "")), "the link opens the Body at the passage, as a text fragment states it").toContain(
			`e:Body:b1:~:text=${QUOTE.prefix}-,${QUOTE.exact},-${QUOTE.suffix}`,
		);
	});
});

describe("shu-entity-column assumed field", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
		handle = setupShuTest({ dispatch: taskDispatch([]) });
	});
	afterEach(() => handle.teardown());

	it("shows a field a passage of outside input quotes as assumed where a claim hasn't determined it", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const status = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-status"]("title")));
			if (found === null || found === undefined) throw new Error("the title's status isn't shown yet");
			return found;
		});
		expect(status.textContent?.trim()).toBe(`${STATUS_MARK.assumed} ${STATEMENT_STATUS.assumed}`);
		expect(status.getAttribute("aria-label")).toBe(`${STATEMENT_STATUS.assumed}: the title rests on the passage that quotes it`);
	});
});

describe("shu-entity-column passage of an edited Body", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get("shu-spinner")) customElements.define("shu-spinner", class extends HTMLElement {});
		const reads = quotedTaskReads("the digest of an earlier text of b1");
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: reads, claims: () => [], concerns: catalogOf(QUOTED_TASK_SPEC) }) });
	});
	afterEach(() => handle.teardown());

	it("marks the passage stale in place of its link, and doesn't show the field as resting on it", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const stale = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-evidence-stale"]("title")));
			if (found === null || found === undefined) throw new Error("the title's passage isn't shown yet");
			return found;
		});
		expect(stale.textContent?.trim()).toBe(`${BADGE_MARK.stale} ${BADGE_STATE.stale}`);
		expect(stale.getAttribute("aria-label")).toBe(
			`${BADGE_STATE.stale}: the title as Body b1 quotes it, which step ${EXTRACTING_STEP} extracted, and the Body changed after the passage quoted it`,
		);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-evidence"]("title"))), "a link would select a passage of the changed text").toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-status"]("title")))).toBeNull();
	});
});
