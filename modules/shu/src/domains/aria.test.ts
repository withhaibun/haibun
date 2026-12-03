import { describe, expect, it } from "vitest";
import * as z from "zod";
import { aria, ariaBindings, ariaOnControl, controlAria, fieldLabel, optionAria } from "./aria.js";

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

	it("leaves a field that states its part on a control off the element, and gives the control its label and state", () => {
		const solo = z.boolean().describe("Solo").meta(ariaOnControl("pressed"));
		expect(ariaBindings(z.object({ solo }).shape)).toEqual([]);
		expect(controlAria(solo, true)).toEqual({ "aria-label": "Solo", "aria-pressed": "true" });
		expect(() => controlAria(z.boolean().describe("Open").meta(aria("expanded")), true), "a field stated on the element isn't a control's").toThrow();
	});

	it("states for the control of one option among several whether the field holds that option", () => {
		const openGoal = z.string().optional().describe("The goal whose steps show").meta(ariaOnControl("expanded"));
		expect(optionAria(openGoal, "a", "a")).toEqual({ "aria-expanded": "true" });
		expect(optionAria(openGoal, "a", "b")).toEqual({ "aria-expanded": "false" });
	});
});
