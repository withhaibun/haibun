// @vitest-environment jsdom
/**
 * The theme and the scale a reader chooses are stored under `<shu-theme-switch>`'s tag, and a later page applies them at its start.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";
import { storedFieldsKey } from "../adapters/stored-preferences.js";
import { pagePreferences } from "../root.js";
import { endPage } from "../adapters/page-held.js";
import { clearStoredFields, setupShuTest, storeFields } from "../../test/setup.js";
import { PAGE_SETTING_KEY } from "../domains/settings.js";
import { applyStoredTheme } from "./shu-theme-switch.js";

const pressed = async (label: string): Promise<void> => {
	const control = document.createElement(SHU_TAG.THEME_SWITCH);
	document.body.appendChild(control);
	await (control as HTMLElement & { updateComplete: Promise<boolean> }).updateComplete;
	const button = [...(control.shadowRoot?.querySelectorAll("button") ?? [])].find((b) => b.textContent === label);
	if (!button) throw new Error(`<shu-theme-switch> doesn't render a ${label} control`);
	button.click();
	control.remove();
};

describe("the theme and the scale a reader chooses", () => {
	afterEach(() => {
		clearStoredFields(SHU_TAG.THEME_SWITCH);
		document.documentElement.removeAttribute("data-theme");
		document.documentElement.style.removeProperty("--shu-scale");
	});

	it("are stored under <shu-theme-switch>'s tag, and a later page applies them", async () => {
		await pressed("Dark");
		await pressed("XL");
		pagePreferences().flush();
		expect(window.localStorage.getItem(storedFieldsKey(SHU_TAG.THEME_SWITCH))).not.toBeNull();
		expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

		endPage();
		document.documentElement.removeAttribute("data-theme");
		document.documentElement.style.removeProperty("--shu-scale");
		applyStoredTheme();
		expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
		expect(document.documentElement.style.getPropertyValue("--shu-scale")).toBe("1.5");
	});

	it("are the page's own where the stored ones aren't themes it offers, and the stored ones are removed", () => {
		const page = setupShuTest();
		storeFields(SHU_TAG.THEME_SWITCH, PAGE_SETTING_KEY, { theme: "sepia", scale: "1.5" });
		applyStoredTheme();
		expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
		expect(document.documentElement.style.getPropertyValue("--shu-scale")).toBe("1");
		expect(pagePreferences().read(SHU_TAG.THEME_SWITCH, PAGE_SETTING_KEY)).toBeUndefined();
		page.teardown();
	});

	it("are the operating system's theme at the medium scale where the reader didn't choose them", () => {
		applyStoredTheme();
		expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
		expect(document.documentElement.style.getPropertyValue("--shu-scale")).toBe("1");
	});
});
