// @vitest-environment jsdom
/** Enter enters what a person wrote, and the Enter that ends an input method's composition doesn't. */
import { expect, it } from "vitest";
import { isEntered } from "./keys.js";

it("reads Enter as entered, and neither another key nor the Enter that confirms a composition", () => {
	expect(isEntered(new KeyboardEvent("keydown", { key: "Enter" }))).toBe(true);
	expect(isEntered(new KeyboardEvent("keydown", { key: "Enter", isComposing: true }))).toBe(false);
	expect(isEntered(new KeyboardEvent("keydown", { key: "a" }))).toBe(false);
});
