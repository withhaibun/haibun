// @vitest-environment jsdom
/** What a reader points at: the pointer's moves and the focus report it, once each time either comes to the element. */
import { describe, expect, it } from "vitest";
import { onPointed } from "./pointed.js";

describe("what a reader points at", () => {
	it("is reported once while the pointer moves within an element, and again where the pointer comes to an element that the focus is in", () => {
		const element = document.createElement("div");
		const reported: (string | undefined)[] = [];
		onPointed(
			element,
			() => "the entry",
			(at) => reported.push(at),
		);
		const send = (...types: string[]): void => types.forEach((type) => void element.dispatchEvent(type === "focusin" ? new FocusEvent(type) : new PointerEvent(type)));
		send("focusin");
		expect(reported, "the keys brought the focus").toEqual(["the entry"]);
		// The pointer passes another element, whose end of a preview they share ends this one's too.
		send("pointerenter");
		expect(reported, "the layout can move an element under a pointer that rests").toEqual(["the entry"]);
		send("pointermove", "pointermove");
		expect(reported, "the pointer moved onto it").toEqual(["the entry", "the entry"]);
		send("pointerleave", "pointerenter", "pointermove");
		expect(reported).toEqual(["the entry", "the entry", undefined, "the entry"]);
	});
});
