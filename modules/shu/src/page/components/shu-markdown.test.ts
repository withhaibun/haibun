// @vitest-environment jsdom
/**
 * A markdown text keeps what its source writes: the punctuation around a code span stays against the span, with no space the
 * source doesn't write, and a soft line break keeps the line break the source writes rather than collapsing to a space.
 */
import { afterEach, describe, expect, it } from "vitest";
import { html, render } from "lit";
import { newPage } from "../../test/setup.js";
import { rendererLoaded } from "../controllers/markdown-renderer-controller.js";
import { markdownTpl } from "./shu-markdown.js";

const renderedHtml = async (text: string): Promise<string> => {
	newPage();
	const host = document.body.appendChild(document.createElement("div"));
	render(html`${markdownTpl(text)}`, host);
	await rendererLoaded();
	const markdown = host.querySelector("shu-markdown") as (HTMLElement & { updateComplete?: Promise<unknown> }) | null;
	await markdown?.updateComplete;
	return markdown?.shadowRoot?.innerHTML ?? "";
};

describe("a markdown text as its source writes it", () => {
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("keeps the punctuation against a code span, with no space the source doesn't write", async () => {
		const shown = await renderedHtml("(`a`, `b`)");
		expect(shown).toContain("<code>a</code>");
		expect(shown).toMatch(/code \{[^}]*padding: 0/);
		expect(shown).toContain("(<code>a</code>");
		expect(shown).toContain("</code>, <code>b</code>");
	});

	it("keeps a soft line break as the line break the source writes", async () => {
		const shown = await renderedHtml("first\nsecond");
		expect(shown).toContain("<br>");
		expect(shown).toMatch(/first<br>\s*second/);
	});
});
