// @vitest-environment jsdom
/** Every kind of entry of the unification is listed, opened, stated and started in one way, so a reader who has used one has used them all. */
import { TEST_CASE_KIND } from "@haibun/core/lib/domains/earl.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { RPC_METHOD, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import type { TStepChoice } from "../../domains/schemas.js";
import { declareFakeGraphPresenter, mountedPresenter } from "../../graph-presenter.test-fake.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { ENTRY_OF, everyKind, PATH_STEPS } from "../../test/every-kind.js";
import { arriveAt, clearStoredFields, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { requiredActionOf } from "../controllers/registry-controller.js";
import { criterionNodeId } from "../derivations/project-criterion-path.js";
import { NO_PATH_SAID, PICK_ONE_SAID, startPathSaid } from "../derivations/unification-plan.js";
import { paneHref } from "../derivations/pane-kinds.js";
import type { TEvent } from "../ports.js";
import { ENTRY_PART, ShuPathColumn } from "./shu-path-column.js";
import { ShuUnification } from "./shu-unification.js";

const ACTUALITY = "1790000000000-1";
const SHOW_UNIFICATION = { ...stepNames("LogicStepper", "showUnification"), pattern: "show unification", contract: { read: true as const }, readsAt: Access.public };

/** The elements of `root` without their text: each one's tag, its class and its concern, which two views of one structure share. */
const structureOf = (root: Element | null | undefined): unknown =>
	root === null || root === undefined
		? undefined
		: [root.localName, root.className.replace(/\bbadge-\w+/, ""), root.getAttribute("data-concern"), ...[...root.children].map((child) => structureOf(child))];

describe("the unification's one workflow", () => {
	let handle: TShuTestHandle;
	let proved = false;
	/** Whether the page holds the actions of the paths' steps. */
	let held = true;
	const kinds = Object.entries(ENTRY_OF);

	beforeEach(() => {
		proved = false;
		held = true;
		handle = setupShuTest({
			may: () => held,
			dispatch: (method) => {
				if (method === SHOW_STEP_DEFINITIONS_METHOD) return stepsShown([SHOW_UNIFICATION, ...PATH_STEPS]);
				return method === RPC_METHOD.SHOW_UNIFICATION ? everyKind(ACTUALITY, proved) : {};
			},
		});
		clearStoredFields(SHU_TAG.UNIFICATION);
		clearStoredFields(SHU_TAG.PATH_COLUMN);
		declareRegistry(stepsShown([SHOW_UNIFICATION, ...PATH_STEPS]));
		declareFakeGraphPresenter({ [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [SEQ_PATH_LABEL]);
	});
	afterEach(() => {
		document.body.replaceChildren();
		arriveAt("#");
		handle.teardown();
	});

	const listed = async (): Promise<ShuUnification> => {
		const view = document.body.appendChild(new ShuUnification());
		await vi.waitUntil(() => view.shadowRoot?.querySelector(".stated-entry"));
		return view;
	};
	const opened = async (address: string): Promise<ShuPathColumn> => {
		const column = document.body.appendChild(new ShuPathColumn());
		column.open(address);
		await vi.waitUntil(() => column.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-part"]("verdict"))));
		return column;
	};
	const rowOf = (view: ShuUnification, address: string) => view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["unification-entry"](address)));

	it("lists each entry as one row: its verdict's badge, its name, which links its column, and why", async () => {
		const view = await listed();
		const row = (address: string) => rowOf(view, address);
		const [, first] = itemAt(kinds, 0);
		for (const [kind, { address, name }] of kinds) {
			expect(structureOf(row(address)), `the row of a ${kind}`).toEqual(structureOf(row(first.address)));
			const links = [...(row(address)?.querySelectorAll("a") ?? [])];
			expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([[name, paneHref({ paneType: "path", plan: address })]]);
			expect(row(address)?.querySelectorAll("button"), "the badge is a row's one button").toHaveLength(1);
			expect(row(address)?.querySelector(".stated-said")?.textContent.trim(), "each row states why").not.toBe("");
		}
	});

	it("marks the row whose column the address opens, and no other", async () => {
		const view = await listed();
		for (const [, { address }] of kinds) {
			arriveAt(paneHref({ paneType: "path", plan: address }));
			await view.updateComplete;
			const current = [...(view.shadowRoot?.querySelectorAll("a[aria-current]") ?? [])];
			expect(current.map((link) => link.getAttribute("data-concern-key"))).toEqual([address]);
		}
	});

	it("states each entry's column in the same parts, in the same order, each with something to say", async () => {
		for (const [kind, { address, starts }] of kinds) {
			const column = await opened(address);
			const parts = [...(column.shadowRoot?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["path-part"] })) ?? [])];
			expect(
				parts.map((part) => [part.getAttribute("data-concern-key"), part.querySelector("h3")?.textContent]),
				`the column of a ${kind}`,
			).toEqual(Object.entries(ENTRY_PART).map(([key, { heading }]) => [key, heading]));
			for (const part of parts) expect(part.querySelector("ul > li, .none")?.textContent.trim()).not.toBe("");
			const controls = [...(column.shadowRoot?.querySelectorAll<HTMLButtonElement>(concernSelector({ concern: SHU_CONCERNS["start-path"] })) ?? [])];
			expect(controls.map((control) => control.textContent.trim())).toEqual([startPathSaid(0)]);
			const chosen: TStepChoice[] = [];
			document.addEventListener(SHU_EVENT.STEP_CHOOSE, (e) => chosen.push((e as CustomEvent<TStepChoice>).detail), { once: true });
			controls[0]?.click();
			expect(chosen.map(({ method }) => method)).toEqual([starts]);
			column.remove();
		}
	});

	it("draws the path to each entry up to the step that gives its verdict, through the test case that decides it", async () => {
		for (const [kind, { address, starts, through }] of kinds) {
			const column = await opened(address);
			const cards = [...(column.shadowRoot?.querySelectorAll(".plan-steps") ?? [])];
			expect(
				cards.map((card) => [...card.querySelectorAll(SHU_TAG.REF)].at(-1)?.getAttribute("linkTarget")),
				`the last step of a ${kind}'s path`,
			).toEqual([JSON.stringify({ method: starts })]);
			const presenter = await mountedPresenter(column, "path-graph");
			await vi.waitUntil(() => presenter.quads.length > 0);
			if (through !== undefined) expect(new Set(presenter.quads.map(({ subject }) => subject))).toContain(criterionNodeId(through));
			column.remove();
		}
	});

	it("says that nothing is known to reach an entry that no declared step works toward, and offers no start", async () => {
		declareRegistry(stepsShown([SHOW_UNIFICATION]));
		declareFakeGraphPresenter({ [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [SEQ_PATH_LABEL]);
		const column = await opened(ENTRY_OF[TEST_CASE_KIND.claim].address);
		expect(column.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-part"]("reach")))?.textContent).toContain(NO_PATH_SAID);
		expect(column.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["start-path"] }))).toBeNull();
	});

	it("names the action the page lacks in place of a path's control, where the page may not call the path's step", async () => {
		held = false;
		declareRegistry(stepsShown([SHOW_UNIFICATION, ...PATH_STEPS.map((step) => ({ ...step, callable: false }))]));
		declareFakeGraphPresenter({ [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } }, [SEQ_PATH_LABEL]);
		for (const [kind, { address, starts }] of kinds) {
			const column = await opened(address);
			expect(column.shadowRoot?.querySelector(concernSelector({ concern: SHU_CONCERNS["start-path"] }))).toBeNull();
			const requested = [...(column.shadowRoot?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["path-lacks"] })) ?? [])].map((link) => link.getAttribute("linkTarget"));
			expect(requested, `the column of a ${kind} requests the action once`).toEqual([JSON.stringify({ action: requiredActionOf(starts) })]);
			expect(column.shadowRoot?.textContent, "it doesn't offer to start what it can't").not.toContain(PICK_ONE_SAID);
			expect(column.shadowRoot?.querySelector(SHU_TAG.REFUSAL), "a path the page may not start is refused nothing").toBeNull();
			expect(column.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-graph"])), "its paths are drawn").not.toBeNull();
			column.remove();
		}
	});

	it("shows an entry's new verdict in its row and in its column as the step that gives it ends", async () => {
		const view = await listed();
		const columns = new Map<string, ShuPathColumn>();
		for (const [, { address }] of kinds) columns.set(address, await opened(address));
		proved = true;
		handle.eventStream.emit({ id: "0.1", kind: "lifecycle", type: "step", stage: "end" } as unknown as TEvent);
		for (const [kind, { address }] of kinds) {
			await vi.waitFor(() => expect(rowOf(view, address)?.getAttribute("data-state"), `the row of a ${kind}`).toBe(VERDICT.proved));
			const badge = () => columns.get(address)?.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["path-state"](address)));
			await vi.waitFor(() => expect(badge()?.getAttribute("data-state"), `the column of a ${kind}`).toBe(VERDICT.proved));
		}
	});
});
