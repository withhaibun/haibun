import { describe, it, expect } from "vitest";
import { linkAt } from "./markdown.js";

describe("linkAt", () => {
	const text = ["# Plan", "", "- [ ] **Row**: see", "  [the spec:cites](../spec.md) and [u1](#Action:u1)"].join("\n");
	it("returns the link at an editor's position, in an indented line of a list item", () => {
		expect(linkAt(text, 3, 4)).toMatchObject({ text: "the spec:cites", href: "../spec.md" });
		expect(linkAt(text, 3, 38)).toMatchObject({ href: "#Action:u1" });
	});
	it("returns no link outside one", () => {
		expect(linkAt(text, 2, 3)).toBeUndefined();
		expect(linkAt(text, 3, 33)).toBeUndefined();
	});
});
