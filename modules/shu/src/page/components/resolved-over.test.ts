// @vitest-environment jsdom
/** The window of time a unification's goals are resolved in: each view of the unification reads it in the page's window and states which. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { TIME_BASIS, WINDOW_BY, type TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { RPC_METHOD } from "../../domains/elements.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { arriveAt, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { offeredSteps, unknownGoal } from "../../test/unification-fixture.js";
import { pageDrawer } from "../controllers/page-cell-controller.js";
import { selectWindow } from "../controllers/page-window-controller.js";
import { EVERY_TIME } from "../domains/page-window.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import { AS_NOW_SAID } from "./resolved-over.js";
import { ShuPathColumn } from "./shu-path-column.js";
import { SCOPE_NOTICE, type ShuScopeNotice } from "./shu-scope-notice.js";
import { ShuUnification } from "./shu-unification.js";

const GOAL = "report";
const ENDS = "2026-12-20T10:00:00.000Z";
const HOUR_BEFORE: TTimeWindow = { by: WINDOW_BY.written, basis: TIME_BASIS.generated, from: "2026-12-20T09:00:00.000Z", to: ENDS };

const openList = (): HTMLElement => document.body.appendChild(new ShuUnification());
const openColumn = (): HTMLElement => {
	const column = document.body.appendChild(new ShuPathColumn());
	column.open(GOAL);
	return column;
};

describe("a unification resolved over a window of time", () => {
	let handle: TShuTestHandle;
	/** The window each read of the unification stated. */
	let reads: (TTimeWindow | undefined)[];
	beforeEach(() => {
		reads = [];
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (method !== RPC_METHOD.SHOW_UNIFICATION) return {};
				const { window } = params as { window?: TTimeWindow };
				reads.push(window);
				return offeredSteps("1790000000000-1", { goals: [unknownGoal(GOAL)], ...(window === undefined ? {} : { window }) });
			},
		});
		declareRegistry(
			stepsShown([{ ...stepNames("LogicStepper", "showUnification"), pattern: "show unification", contract: { read: true as const }, readsAt: Access.unrestricted }]),
		);
	});
	afterEach(() => {
		document.body.replaceChildren();
		arriveAt("#");
		handle.teardown();
	});

	it.each([
		["the list of its entries", openList],
		["the column of one entry", openColumn],
	])("is read in the page's window by %s, which states the window, and offers the setting of the window", async (_view, open) => {
		selectWindow({ at: ENDS, span: "1h" });
		const view = open();
		const notice = () => view.shadowRoot?.querySelector<ShuScopeNotice>(targetSelector(SHU_TARGETS["scope-notice"](SCOPE_NOTICE.window)));
		await vi.waitFor(() => expect(notice()?.textContent).toContain(AS_NOW_SAID));
		expect(reads).toEqual([HOUR_BEFORE]);
		notice()
			?.controls.find(({ does }) => does === "change")
			?.press();
		expect(pageDrawer.get()).toBe(PAGE_DRAWER.PLAYBACK);
		selectWindow({ at: null, span: EVERY_TIME });
		await vi.waitFor(() => expect(reads).toEqual([HOUR_BEFORE, undefined]));
		await vi.waitFor(() => expect(notice()).toBeNull());
	});
});
