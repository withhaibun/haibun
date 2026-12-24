// @vitest-environment jsdom
/** The claims the reasoner made about a record show with the record: each claim with its status, its sentence and its proof, a
 *  claim of a field the record lacks among them, and a field's status beside the field, described by the claim's sentence. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { HYPERMEDIA, STATEMENT_STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { clearStoredFields, setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { endPage } from "../adapters/page-held.js";
import { shownPanes } from "../controllers/pane-controller.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import type { TRecordClaim } from "../domains/claims.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EXTRACTING_STEP, QUOTE, QUOTED_TASK_SPEC, quotedTaskEntity, quotedTaskReads } from "../../test/quoted-task.js";
import { BADGE_STATE } from "@haibun/core/lib/domains/state-badge.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";

const TITLED = "the Task has its title";
const OWNED = "the Task has its owner";
const CONSISTENT = "the Task is consistent with the ontology";
/** The steps that wrote the Task t1, each making claims about it. */
const WROTE = { label: SEQ_PATH_LABEL, id: "1795000000000-1.0.3" };
const WROTE_AGAIN = { label: SEQ_PATH_LABEL, id: "1795000000000-1.0.4" };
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
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		handle = setupShuTest({ dispatch: taskDispatch(CLAIMS) });
		clearStoredFields(SHU_TAG.ENTITY_COLUMN);
	});
	afterEach(() => handle.teardown());

	const badges = (el: { shadowRoot: ShadowRoot | null }, concern: string): Element[] => [...(el.shadowRoot?.querySelectorAll(concern) ?? [])];

	it("states each claim as a status badge: the heading's, a missing field's and the whole record's, each once", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open("t1", "Task");
		const title = await vi.waitFor(() => {
			const found = badges(el, targetSelector(SHU_TARGETS["entity-field-status"]("title")));
			if (found.length === 0) throw new Error("the claims aren't shown yet");
			return found;
		}, 5000);

		expect(title.map((badge) => badge.getAttribute("data-state"))).toEqual([VERDICT.proved]);
		expect(title[0]?.closest("h2"), "the title's status is the heading's").not.toBeNull();
		expect(badges(pane, targetSelector(SHU_TARGETS["entity-field-status"]("owner"))).map((badge) => badge.getAttribute("data-state"))).toEqual([VERDICT.unknown]);
		const whole = badges(pane, targetSelector(SHU_TARGETS["entity-claim-status"]));
		expect(
			whole.map((badge) => badge.getAttribute("aria-label")),
			"the claim two steps made reads once",
		).toEqual([`${VERDICT.proved}: ${CONSISTENT}`]);
		expect(pane.shadowRoot?.textContent, "the proof's wording isn't the column's").not.toContain("the reasoner doesn't entail");
	}, 10_000);

	it("shows no claim of the record it showed before beside the products a step returned", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const titled = (): Element[] => badges(el, targetSelector(SHU_TARGETS["entity-field-status"]("title")));
		await vi.waitFor(() => expect(titled()).toHaveLength(1));
		el.openProducts({ [HYPERMEDIA.TYPE]: "Task", id: "t2", title: "the title of another Task" });
		await vi.waitFor(() => expect(el.shadowRoot?.textContent).toContain("the title of another Task"));
		expect(titled()).toEqual([]);
	});

	it("opens the derivation of the step that made a claim from its badge", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open("t1", "Task");
		const badge = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["entity-field-status"]("title")));
			if (found === null || found === undefined) throw new Error("the title's status isn't shown yet");
			return found;
		});
		const opened: { pane: { data: unknown } }[] = [];
		el.addEventListener(SHU_EVENT.PANE_OPEN, (e) => opened.push((e as CustomEvent).detail));
		badge.click();
		expect(opened.map(({ pane }) => pane.data)).toEqual([{ step: WROTE.id }]);
	});

	it("opens the assertion that states a claim from its badge where the reader may not read the step that made it", async () => {
		const assertion = { label: EARL_LABEL.assertion, id: "Task:t1 0" };
		handle.teardown();
		handle = setupShuTest({ dispatch: taskDispatch([{ test: TITLED, field: "title", verdict: VERDICT.proved, proof: "the call's facts derive the title", madeBy: assertion }]) });
		const el = document.body.appendChild(new ShuColumnPane()).appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		const badge = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["entity-field-status"]("title")));
			if (found === null || found === undefined) throw new Error("the title's status isn't shown yet");
			return found;
		});
		badge.click();
		expect(shownPanes()).toMatchObject([{ persistedAs: assertion.label, id: assertion.id }]);
	});

	it("shows a field's status beside its value, described by the claim's sentence", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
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
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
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
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		handle = setupShuTest({ dispatch: taskDispatch([]) });
	});
	afterEach(() => handle.teardown());

	it("shows a field a passage of outside input quotes as assumed where a claim hasn't determined it", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open("t1", "Task");
		const status = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-status"]("title")));
			if (found === null || found === undefined) throw new Error("the title's status isn't shown yet");
			return found;
		});
		expect(status.textContent.trim()).toBe(`${SYMBOLS.assumed.glyph} ${STATEMENT_STATUS.assumed}`);
		expect(status.getAttribute("aria-label")).toBe(`${STATEMENT_STATUS.assumed}: the title rests on the passage that quotes it`);
	});
});

describe("shu-entity-column passage of an edited Body", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		const reads = quotedTaskReads("the digest of an earlier text of b1");
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: reads, claims: () => [], concerns: catalogOf(QUOTED_TASK_SPEC) }) });
	});
	afterEach(() => handle.teardown());

	it("marks the passage stale in place of its link, and doesn't show the field as resting on it", async () => {
		const pane = document.body.appendChild(new ShuColumnPane());
		const el = pane.appendChild(new ShuEntityColumn());
		pane.applyTapAction("inspect");
		await el.open("t1", "Task");
		const stale = await vi.waitFor(() => {
			const found = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-evidence-stale"]("title")));
			if (found === null || found === undefined) throw new Error("the title's passage isn't shown yet");
			return found;
		});
		expect(stale.textContent.trim()).toBe(`${SYMBOLS.stale.glyph} ${BADGE_STATE.stale}`);
		expect(stale.getAttribute("aria-label")).toBe(
			`${BADGE_STATE.stale}: the title as Body b1 quotes it, which step ${EXTRACTING_STEP} extracted, and the Body changed after the passage quoted it`,
		);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-evidence"]("title"))), "a link would select a passage of the changed text").toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-status"]("title")))).toBeNull();
	});
});
