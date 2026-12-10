import { describe, it, expect } from "vitest";
import { renderedText, type TLinkNode } from "./render-tree.js";
import { LINK_TARGET } from "../domains/typed-links.js";

const TYPES = new Set(["File", "Action"]);
const vocab = { isType: (name: string) => TYPES.has(name), locatedAt: (location: string) => ({ persistedAs: "File", id: location }) };
const link = (node: TLinkNode) => `<link kind="${node.resolved.kind}">${node.text}</link>`;

describe("renderedText", () => {
	it("renders each link through the caller's link component and writes no href of its own", () => {
		const html = renderedText("See [u1](#Action:u1), [the spec](../spec.md), https://example.org and [Action:u2].", "document", {
			vocab,
			document: { path: "docs/todo.md" },
			link,
		});
		expect(html).not.toMatch(/href=/);
		expect([...html.matchAll(/kind="(\w+)"/g)].map((match) => match[1])).toEqual([LINK_TARGET.record, LINK_TARGET.record, LINK_TARGET.external, LINK_TARGET.record]);
	});
	it("renders a link it doesn't resolve as a node that states why, and a short text inline", () => {
		const nodes: TLinkNode[] = [];
		const html = renderedText("a [path](../a.md)", "prose", { vocab, link: (node) => (nodes.push(node), node.text) });
		expect(html).toBe("a path");
		expect(nodes[0]?.resolved).toMatchObject({ kind: LINK_TARGET.unresolved });
	});
	it("stamps each heading with its anchor, which an element fragment names", () => {
		expect(renderedText("## Stage 5: measurement", "document", { vocab, link })).toContain('data-heading="stage-5-measurement"');
	});
});
