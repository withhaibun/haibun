// @vitest-environment jsdom
/** The controls of the page's window of time: each writes the page's route, and each shows the window the route states. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { TIME_BASIS, WINDOW_BACKWARD, WINDOW_BY } from "@haibun/core/lib/records/domains/time-window.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { arriveAt, mounted, movedPageClock, newPage } from "../../test/setup.js";
import { pageWindowStated } from "../controllers/page-window-controller.js";
import { route } from "../controllers/route-controller.js";
import { localInstant, readerZone } from "../derivations/time-format.js";
import { EVERY_TIME } from "../domains/page-window.js";
import { ShuTimeWindow } from "./shu-time-window.js";

const ENDS = "2026-12-15T15:00:00.000Z";
const BEGINS = "2026-12-15T11:00:00.000Z";
/** The text a native date and time control holds for `at`, on the reader's clock. */
const shown = (at: string): string => localInstant(Date.parse(at), readerZone().timeZone);

describe("the controls of the page's window of time", () => {
	let view: ShuTimeWindow;
	const control = <T extends HTMLElement = HTMLButtonElement>(target: string): T => {
		const found = view.renderRoot.querySelector<T>(targetSelector(target));
		if (found === null) throw new Error(`the window's controls have no ${target}`);
		return found;
	};
	const press = async (target: string): Promise<void> => {
		control(target).click();
		await view.updateComplete;
	};
	const [from, until] = [() => control<HTMLInputElement>(SHU_TARGETS["time-window-from"]), () => control<HTMLInputElement>(SHU_TARGETS["time-window-until"])];
	const said = (): string => control(SHU_TARGETS["time-window-stated"]).textContent;

	beforeEach(async () => {
		newPage();
		movedPageClock();
		arriveAt("");
		view = await mounted(new ShuTimeWindow());
	});

	it("choose a span that ends now, state it, and offer every time again", async () => {
		expect(said()).toContain("records of every time");
		await press(SHU_TARGETS["time-window-span"]("1h"));
		expect(route()).toMatchObject({ at: null, span: "1h" });
		expect(said()).toContain("to now");
		expect(control(SHU_TARGETS["time-window-span"]("1h")).getAttribute("aria-pressed")).toBe("true");
		expect([from().value, until().value], "a window that ends now has no fixed end to state").toEqual(["", ""]);
		await press(SHU_TARGETS["time-window-span"](EVERY_TIME));
		expect(pageWindowStated()).toBeUndefined();
	});

	it("state a window by both its ends, and return its end to now with its span kept", async () => {
		[from().value, until().value] = [shown(BEGINS), shown(ENDS)];
		await press(SHU_TARGETS["time-window-apply"]);
		expect(route()).toMatchObject({ at: ENDS, span: "4h" });
		expect([from(), until()].map(({ value }) => new Date(value).toISOString())).toEqual([BEGINS, ENDS]);
		await press(SHU_TARGETS["time-window-now"]);
		expect(route()).toMatchObject({ at: null, span: "4h" });
		expect(control(SHU_TARGETS["time-window-now"]).disabled).toBe(true);
	});

	it("refuse a window that ends before it begins at its beginning, until the reader changes an end", async () => {
		const reported = vi.spyOn(from(), "reportValidity");
		[from().value, until().value] = [shown(ENDS), shown(BEGINS)];
		await press(SHU_TARGETS["time-window-apply"]);
		expect([reported.mock.calls.length, from().validationMessage, pageWindowStated()]).toEqual([1, WINDOW_BACKWARD, undefined]);
		until().dispatchEvent(new Event("input", { bubbles: true, composed: true }));
		expect(from().validationMessage).toBe("");
	});

	it("choose what places a record in the window, and offer the time it was written by where that places it", async () => {
		await press(SHU_TARGETS["time-window-basis"](TIME_BASIS.valid));
		expect(route().basis).toBe(TIME_BASIS.valid);
		const by = control<HTMLSelectElement>(SHU_TARGETS["time-window-by"]);
		by.value = WINDOW_BY.read;
		by.dispatchEvent(new Event("change"));
		await view.updateComplete;
		expect(route().by).toBe(WINDOW_BY.read);
		expect(view.renderRoot.querySelector(targetSelector(SHU_TARGETS["time-window-basis"](TIME_BASIS.valid)))).toBeNull();
	});
});
