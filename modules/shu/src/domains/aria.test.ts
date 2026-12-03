import { describe, expect, it } from "vitest";
import * as z from "zod";
import { aria, ariaBindings, fieldLabel } from "./aria.js";

describe("the accessible parts a state schema states", () => {
	it("binds each field that states a part to its ARIA attribute, and leaves a field without one", () => {
		const shape = z.object({ label: z.string().meta(aria("label")), open: z.boolean().meta(aria("expanded")).describe("Open"), width: z.number() }).shape;
		expect(ariaBindings(shape)).toEqual([
			["aria-label", "label"],
			["aria-expanded", "open"],
		]);
	});

	it("refuses a part that isn't an accessible part", () => {
		expect(() => ariaBindings(z.object({ odd: z.boolean().meta({ aria: "hovered" }) }).shape)).toThrow();
	});

	it("labels a field's control with the field's description, and refuses a field without one", () => {
		expect(fieldLabel(z.enum(["a", "b"]).describe("Theme"))).toBe("Theme");
		expect(() => fieldLabel(z.enum(["a", "b"]))).toThrow();
	});
});
