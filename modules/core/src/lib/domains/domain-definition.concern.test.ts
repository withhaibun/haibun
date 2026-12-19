import { describe, expect, it } from "vitest";
import {
	attributeSelector,
	concernOfElement,
	invalidPageTargetRefusal,
	isConcernCurie,
	keyedTargetOf,
	notCustomElementNameRefusal,
	targetSelector,
	writtenTargetOf,
} from "./domain-definition.js";
import { declareTargets } from "./declared-at.js";
import { SHU_VOCABULARY } from "./vocabularies.js";

describe("the concern a custom element's name states", () => {
	it("reads the part before the first hyphen as the prefix and the rest as the local name", () => {
		expect(concernOfElement("shu-actions-bar")).toBe("shu:actions-bar");
		expect(concernOfElement("shu-graph-source")).toBe("shu:graph-source");
		expect(() => concernOfElement("actions")).toThrow(notCustomElementNameRefusal("actions"));
	});

	it("recognizes a concern's CURIE and leaves other text as text", () => {
		expect(isConcernCurie("shu:actions-bar")).toBe(true);
		expect(isConcernCurie("Saved: 3")).toBe(false);
		expect(isConcernCurie("https://example.com")).toBe(false);
	});
});

describe("a declared page target", () => {
	const { targets, concerns, declarations } = declareTargets(SHU_VOCABULARY, {
		"chat-submit": { keyed: false, description: "The control that sends the question a reader wrote" },
		"graph-node": { keyed: true, description: "A node of the graph's reading, by the node's id" },
	});

	it("writes a target's line, its concern, and its declaration with the call that declared it", () => {
		expect(targets["chat-submit"]).toBe("shu:chat-submit");
		expect(targets["graph-node"]("a@test.com")).toBe('shu:graph-node "a@test.com"');
		expect(concerns["graph-node"]).toBe("shu:graph-node");
		expect(declarations.map(({ concern, keyed }) => [concern, keyed])).toEqual([
			["shu:chat-submit", false],
			["shu:graph-node", true],
		]);
		expect(declarations[0]?.origin.in).toBe("stack");
	});

	it("reads back the concern and the key a line writes, a key that holds quotes, a backslash, a colon, a slash and an at sign included", () => {
		const key = 'say "hi"\\ to: https://x.test/a@b';
		expect(writtenTargetOf(targets["graph-node"](key))).toEqual({ concern: "shu:graph-node", key });
		expect(writtenTargetOf("shu:chat-submit")).toEqual({ concern: "shu:chat-submit" });
		expect(writtenTargetOf("Saved: 3")).toBeUndefined();
		expect(writtenTargetOf('shu:graph-node "unclosed')).toBeUndefined();
	});

	it("refuses a local name that isn't a concern's", () => {
		expect(() => declareTargets(SHU_VOCABULARY, { "Chat Submit": { keyed: false, description: "A name with a space" } })).toThrow();
	});
});

describe("the CSS selector of a written target", () => {
	it("escapes a key's quotes and backslashes in its CSS string, and writes a colon, a slash and an at sign as they are", () => {
		const key = 'say "hi"\\ to: https://x.test/a@b';
		expect(attributeSelector("data-concern-key", key)).toBe('[data-concern-key="say \\"hi\\"\\\\ to: https://x.test/a@b"]');
		expect(attributeSelector("data-concern-key", "a\nb")).toBe('[data-concern-key="a\\a b"]');
		expect(targetSelector(keyedTargetOf("shu:graph-node", "a@test.com"))).toBe('[data-concern="shu:graph-node"][data-concern-key="a@test.com"]');
		expect(targetSelector("shu:chat-submit")).toBe('[data-concern="shu:chat-submit"]');
		expect(() => targetSelector("chat-submit")).toThrow(invalidPageTargetRefusal("chat-submit"));
	});
});
