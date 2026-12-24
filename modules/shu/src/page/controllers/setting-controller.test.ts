// @vitest-environment jsdom
/** A page setting another element stores, as a view follows it: its value as the view connects and after each change, and the initial one where the
 *  stored fields don't match the setting's schema. */
import { LitElement } from "lit";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";
import { mounted, setupShuTest, storeFields, type TShuTestHandle } from "../../test/setup.js";
import { INITIAL_WINDOW_SIZE, PAGE_SETTING_KEY, WindowSizeSchema, type TWindowSize } from "../domains/settings.js";
import { SettingController, storedFields } from "./setting-controller.js";

class SettingHost extends LitElement {
	changes: TWindowSize[] = [];
	size = new SettingController(this, SHU_TAG.WINDOW_SIZE, WindowSizeSchema, INITIAL_WINDOW_SIZE, (value) => this.changes.push(value));
}
customElements.define("test-setting-host", SettingHost);

describe("a page setting a view follows", () => {
	let page: TShuTestHandle;
	beforeEach(() => {
		page = setupShuTest();
	});
	afterEach(() => page.teardown());

	const store = (rows: string): void => storeFields(SHU_TAG.WINDOW_SIZE, PAGE_SETTING_KEY, { rows });

	it("is the stored one as the view connects, and each one stored after that", async () => {
		store("50");
		const host = await mounted(new SettingHost());
		expect(host.size.value).toEqual({ rows: "50" });
		store("2000");
		expect(host.size.value).toEqual({ rows: "2000" });
		expect(host.changes).toEqual([{ rows: "2000" }]);
	});

	it("is the initial one where the stored one isn't one the page offers, which is removed", async () => {
		store("17");
		const host = await mounted(new SettingHost());
		expect(host.size.value).toEqual(INITIAL_WINDOW_SIZE);
		expect(storedFields(SHU_TAG.WINDOW_SIZE, PAGE_SETTING_KEY)).toBeUndefined();
	});
});
