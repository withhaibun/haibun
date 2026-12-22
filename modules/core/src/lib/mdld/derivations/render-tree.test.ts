import { describe, it, expect } from "vitest";
import { relinkedText, renderedText, type TLinkNode } from "./render-tree.js";
import { LINK_TARGET } from "../domains/typed-links.js";
import { slowOver } from "../../test/linear-time.js";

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
	it("renders an image as an image where the text carries it or its source names a record, and any other as a link to its source", () => {
		const nodes: TLinkNode[] = [];
		const html = renderedText("![held](#File:x.png) ![carried](data:image/png;base64,AA==) ![web](https://example.org/a.png) ![path](../a.png)", "answer", {
			vocab,
			link: (node) => (nodes.push(node), node.text),
		});
		expect(html).toBe('<p>held <img src="data:image/png;base64,AA==" alt="carried"> web path</p>\n');
		expect(nodes.map(({ resolved, image }) => [resolved.kind, image])).toEqual([
			[LINK_TARGET.record, true],
			[LINK_TARGET.external, undefined],
			[LINK_TARGET.unresolved, undefined],
		]);
	});
	it("renders a long text in linear time, whatever its writer opens and doesn't close", () => {
		expect(slowOver((text) => renderedText(text, "answer", { vocab, link }), ["[", "[a:", ":", "`", "<a ", "*a ", "|a"])).toEqual([]);
		expect(
			slowOver((text) => renderedText(`[${text} `, "answer", { vocab, link }), [":", "a:"]),
			"one bracket that holds many colons",
		).toEqual([]);
	});
	it("stamps each heading with its anchor, which an element fragment names", () => {
		expect(renderedText("## Stage 5: measurement", "document", { vocab, link })).toContain('data-heading="stage-5-measurement"');
	});
});

describe("relinkedText", () => {
	it("replaces each link's destination by the href of what it denotes, and keeps the rest of the text as written", () => {
		const stored =
			"Source: [reactions-and-tags.md](#File:docs%2Freactions-and-tags.md) step 5, as a `Create` does. [Starts when:requires](#Action:a1): soon.\n\n- [web](https://example.com) and ![shown](#File:x.png)";
		const relinked = relinkedText(stored, "document", { vocab }, (resolved) =>
			resolved.kind === LINK_TARGET.record
				? `https://page.test/#${resolved.address.persistedAs}/${resolved.address.id}`
				: resolved.kind === LINK_TARGET.external
					? resolved.href
					: "#",
		);
		expect(relinked).toBe(
			"Source: [reactions-and-tags.md](https://page.test/#File/docs/reactions-and-tags.md) step 5, as a `Create` does. [Starts when:requires](https://page.test/#Action/a1): soon.\n\n- [web](https://example.com) and ![shown](#File:x.png)",
		);
	});
});
