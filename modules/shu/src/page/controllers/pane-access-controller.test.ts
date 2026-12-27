// @vitest-environment jsdom
/** What a view's controls offer: the lock of a step the page lacks an action of, what a press on it does, and what the view states to its pane. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requiredActionOf } from "./registry-controller.js";
import { aControllerHost, type ControllerHostFake } from "../components/controller-host.test-fake.js";
import { declareRegistry } from "../../test/catalog-fixture.js";
import { carryAnActuality, setupShuTest, stepNames, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import type { TColumnPane } from "./column-pane-context.js";
import { OfferedSteps } from "./pane-access-controller.js";

const [READS, WRITES] = [
	{ ...stepNames("Notes", "readNote"), pattern: "read note" },
	{ ...stepNames("Notes", "writeNote"), pattern: "write note" },
];

describe("the steps a view offers", () => {
	const access = { open: vi.fn(), offers: vi.fn(), withdraws: vi.fn(), refused: vi.fn() };
	const pane = { access } as unknown as TColumnPane;
	let page: TShuTestHandle;
	let host: ControllerHostFake;
	beforeEach(() => {
		page = setupShuTest({ may: (action) => action !== requiredActionOf(WRITES.method) });
		declareRegistry(stepsShown([READS, WRITES]));
		host = aControllerHost();
	});
	afterEach(() => {
		vi.clearAllMocks();
		page.teardown();
	});

	it("performs the press of a step the page may call, and opens the pane's access for one it may not, by its name", () => {
		const offered = new OfferedSteps(host, () => pane);
		const act = vi.fn();
		const [reads, writes] = [offered.named("readNote"), offered.named("writeNote")];
		reads.press(act);
		expect([act.mock.calls.length, access.open.mock.calls.length, reads.titled("Read it")]).toEqual([1, 0, "Read it"]);
		writes.press(act);
		expect([act.mock.calls.length, access.open.mock.calls.length, writes.method]).toEqual([1, 1, WRITES.method]);
		expect(writes.titled("Write it")).toContain(String(requiredActionOf(WRITES.method)));
	});

	it("locks a press that calls several steps where the page lacks one of them", () => {
		expect(new OfferedSteps(host, () => pane).named("readNote", "writeNote").lacks).toBe(requiredActionOf(WRITES.method));
	});

	it("performs the press of a step outside a pane, whose call states its refusal", () => {
		const act = vi.fn();
		new OfferedSteps(host, () => undefined).named("writeNote").press(act);
		expect(act).toHaveBeenCalledOnce();
	});

	it("states each step offered in a render to the pane, and lets go of a step the next render doesn't offer", () => {
		const offered = new OfferedSteps(host, () => pane);
		offered.hostUpdate();
		offered.named("readNote", "writeNote");
		offered.hostUpdated();
		offered.hostUpdate();
		offered.named("readNote");
		offered.hostUpdated();
		expect(access.offers.mock.calls.map(([, steps]) => [...steps.keys()])).toEqual([[READS.method, WRITES.method], [READS.method]]);
	});

	it("isn't declared, and lacks nothing, where actuality doesn't declare the step", () => {
		const { declared, lacks } = new OfferedSteps(host, () => pane).named("notAStep");
		expect([declared, lacks]).toEqual([false, undefined]);
	});

	it("lacks nothing on a page that carries a record of actuality, which calls no site", () => {
		page.teardown();
		page = setupShuTest();
		carryAnActuality();
		declareRegistry(stepsShown([READS, WRITES]));
		expect(new OfferedSteps(host, () => pane).named("writeNote").lacks).toBeUndefined();
	});
});
