// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { closestComposed, queryComposed, shadowHostOf } from "./element-shapes.js";

/** A pane holding a view whose shadow root holds a link, as a column's view renders it. */
const nested = () => {
	const pane = document.createElement("section");
	pane.className = "pane";
	const view = pane.appendChild(document.createElement("div"));
	const link = view.attachShadow({ mode: "open" }).appendChild(document.createElement("a"));
	document.body.appendChild(pane);
	return { pane, view, link };
};

describe("a walk of the page's elements through shadow roots", () => {
	it("finds the nearest match out through each host, where closest stops at the shadow root", () => {
		const { pane, view, link } = nested();
		expect(link.closest(".pane")).toBeNull();
		expect(closestComposed(link, ".pane")).toBe(pane);
		expect(shadowHostOf(link)).toBe(view);
		expect(shadowHostOf(view)).toBeNull();
	});

	it("finds the first match under a root in through each shadow root", () => {
		const { pane, link } = nested();
		expect(pane.querySelector("a")).toBeNull();
		expect(queryComposed(pane, "a")).toBe(link);
	});
});
