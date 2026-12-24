// @vitest-environment jsdom
/**
 * The axioms pane shows the calls of a step's derivation as a tree, each beneath the call that made it. A call's verdict opens that
 * call's own derivation, and its line links its step's record; a call whose record holds no verdict states so.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../../test/setup.js";
import { catalogOf } from "../../../test/catalog-fixture.js";
import { QUOTED_TASK_SPEC, quotedTaskEntity } from "../../../test/quoted-task.js";
import { endPage } from "../../adapters/page-held.js";
import { getAvailableSteps } from "../../controllers/registry-controller.js";
import { SHU_EVENT, SHU_TAG } from "../../../domains/elements.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { NO_CALL_VERDICT } from "./shu-graph-source.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { requestRemedy } from "@haibun/core/lib/rpc-wire.js";
import type { TRefusal } from "@haibun/logic/domains/readings.js";

/** The step whose derivation the pane reads, the call it made, and the call that one made, whose proof didn't end. */
const [ROOT, MADE, UNENDED] = ["1795000000000-1.0.2", "1795000000000-1.0.2.1", "1795000000000-1.0.2.1.4"];
const DERIVATION = {
	text: "",
	summary: { classes: 0, properties: 0, individuals: 0 },
	frames: [],
	verdict: VERDICT.refuted,
	calls: [
		{ path: ROOT, stepText: "ensure the door is hung", verdict: VERDICT.refuted },
		{ path: MADE, stepText: "the door is hung", verdict: VERDICT.refuted, error: "the hinge isn't set" },
		{ path: UNENDED, stepText: "set the hinge" },
	],
};

/** Why a line's claim doesn't hold, as `not that` returns it, which the pane reads only where a reader evaluates a line. */
const REFUSED: TRefusal = { cause: REFUSAL_CAUSE.lacksAction, action: "Task:read", remedy: requestRemedy("Task:read"), seqPath: "0.1" };

describe("shu-graph-source calls", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		const concerns = catalogOf({ ...QUOTED_TASK_SPEC, ui: { [SEQ_PATH_LABEL]: { component: SHU_TAG.STEP_DETAIL } } });
		handle = setupShuTest({
			dispatch: makeEntityDispatch({ entity: quotedTaskEntity, derivation: () => DERIVATION, evaluated: { verdict: VERDICT.refuted, refused: REFUSED }, concerns }),
		});
	});
	afterEach(() => handle.teardown());

	it("nests each call beneath the call that made it, and opens a call's own derivation from its verdict", async () => {
		await getAvailableSteps();
		const pane = document.body.appendChild(document.createElement(SHU_TAG.GRAPH_SOURCE)) as HTMLElement & { products: Record<string, unknown> };
		pane.products = { step: ROOT };
		const call = (path: string) => pane.shadowRoot?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["graph-source-call"](path)));
		await vi.waitFor(() => expect(call(UNENDED)).toBeTruthy());
		expect(call(MADE)?.parentElement?.closest("li"), "a call is beneath the call that made it").toBe(call(ROOT));
		expect(call(UNENDED)?.parentElement?.closest("li")).toBe(call(MADE));
		expect(call(UNENDED)?.textContent, "a call whose proof didn't end states that its record holds no verdict").toContain(NO_CALL_VERDICT);
		expect(JSON.parse(call(MADE)?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "{}"), "a call's line links its step's record").toEqual({
			persistedAs: SEQ_PATH_LABEL,
			id: MADE,
		});
		const badge = pane.shadowRoot?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["graph-source-call-state"](MADE)));
		expect(badge?.title, "a call's verdict states why").toContain("the hinge isn't set");
		const opened = vi.fn();
		document.addEventListener(SHU_EVENT.PANE_OPEN, opened);
		badge?.click();
		document.removeEventListener(SHU_EVENT.PANE_OPEN, opened);
		expect(opened.mock.calls[0]?.[0].detail.pane.data, "a call's verdict opens its own derivation").toEqual({ step: MADE });
		pane.remove();
	});
});
