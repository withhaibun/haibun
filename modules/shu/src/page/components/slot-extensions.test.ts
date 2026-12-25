// @vitest-environment jsdom
/** The UI extensions a page loads for slots of its chrome: each one its concerns declare, and none where the page is carried without its site. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";

const loaded = vi.fn((_url: string) => Promise.resolve());
const reported = vi.fn();
let offline = false;
vi.mock("../controllers/catalog-controller.js", () => ({ catalog: () => ({ slotExtensions: () => [["Voice", { slot: "ask", js: "/voice.js" }]] }) }));
vi.mock("../controllers/registry-controller.js", () => ({ getAvailableSteps: () => Promise.resolve() }));
vi.mock("../controllers/element-controller.js", () => ({ scriptLoaded: (url: string) => loaded(url), viewScript: (ref: string) => ref }));
vi.mock("../controllers/client-log-controller.js", () => ({ reportToRun: (...stated: unknown[]) => reported(...stated) }));
vi.mock("../controllers/hydration-controller.js", () => ({ isOffline: () => offline }));

const { CARRIED_PAGE_EXTENSIONS, loadSlotExtensions } = await import("./slot-extensions.js");

describe("loadSlotExtensions", () => {
	beforeEach(() => {
		[loaded, reported].forEach((mocked) => mocked.mockClear());
		offline = false;
	});

	it("loads each extension a concern declares for the slots, from where the page's site serves it", async () => {
		const onLoaded = vi.fn();
		await loadSlotExtensions(SHU_TAG.ACTIONS_BAR, ["ask"], onLoaded);
		expect([loaded.mock.calls.length, onLoaded.mock.calls.length]).toEqual([1, 1]);
	});

	it("loads none where the page is carried without its site, and states why", async () => {
		offline = true;
		await loadSlotExtensions(SHU_TAG.ACTIONS_BAR, ["ask"], () => undefined);
		expect(loaded).not.toHaveBeenCalled();
		expect(reported.mock.calls.map(([, , message]) => message)).toEqual([CARRIED_PAGE_EXTENSIONS]);
	});
});
