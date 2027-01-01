// @vitest-environment jsdom
/**
 * A markdown text keeps what its source writes: the punctuation around a code span stays against the span, with no space the
 * source doesn't write, and a soft line break keeps the line break the source writes rather than collapsing to a space. An image a
 * markdown image link names shows its bytes, read through the file the link names, as the page's one file reference shows them.
 */
import { Access } from "@haibun/core/lib/domains/resources.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { html, render } from "lit";
import { newPage, stepsShown, stepNames } from "../../test/setup.js";
import { catalogOf, declareRegistry, type TCatalogSpec } from "../../test/catalog-fixture.js";
import { rendererLoaded } from "../controllers/markdown-renderer-controller.js";
import { markdownTpl } from "./shu-markdown.js";
import type { ShuRef } from "./shu-ref-element.js";
import type { TFileCall } from "../controllers/catalog-controller.js";
import type { ShuMarkdown } from "./shu-markdown.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SHU_TAG } from "../../domains/elements.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

URL.createObjectURL = () => FILE_BYTES;

const CONTENT_OF = stepMethodName("FileStepper", "contentOf");

/** The address the page shows a file's bytes at, and the calls the text's image made. */
const fileReads = vi.hoisted(() => ({ calls: [] as TFileCall[] }));
const FILE_BYTES = "blob:haibun.test/shot.png";

vi.mock("../controllers/file-controller.js", () => ({
	readFile: vi.fn((call: TFileCall) => {
		fileReads.calls.push(call);
		return Promise.resolve(new Blob([], { type: MEDIA_TYPE.png }));
	}),
}));

/** The catalog the text's image is read against, and the step its File's records offer. */
const FILE_SPEC: TCatalogSpec = { types: ["File"], links: { File: { content: { method: CONTENT_OF, param: "file", summary: "Open the file" } } } };
const FILE_STEP = {
	...stepNames("FileStepper", "contentOf"),
	pattern: "the bytes of {file}",
	contract: { read: true },
	readsRecordsAt: Access.unrestricted,
	paramDomains: { file: "muskeg-file" },
};

/** Renders `text` as markdown on a page that holds that catalog, and returns the element that shows it. */
async function renderMarkdown(text: string): Promise<ShuMarkdown> {
	newPage();
	declareRegistry(stepsShown([FILE_STEP], {}, catalogOf(FILE_SPEC)));
	const host = document.body.appendChild(document.createElement("div"));
	render(html`${markdownTpl(text)}`, host);
	await rendererLoaded();
	const markdown = host.querySelector(SHU_TAG.MARKDOWN) as ShuMarkdown | null;
	if (markdown === null) throw new Error("the template doesn't render a markdown text");
	await markdown.updateComplete;
	return markdown;
}

const renderedHtml = async (text: string): Promise<string> => {
	newPage();
	const host = document.body.appendChild(document.createElement("div"));
	render(html`${markdownTpl(text)}`, host);
	await rendererLoaded();
	const markdown = host.querySelector(SHU_TAG.MARKDOWN) as (HTMLElement & { updateComplete?: Promise<unknown> }) | null;
	await markdown?.updateComplete;
	return markdown?.shadowRoot?.innerHTML ?? "";
};

describe("a markdown text as its source writes it", () => {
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

describe("a markdown text that names an image", () => {
	beforeEach(() => {
		fileReads.calls.length = 0;
	});

	it("shows the image the link names, read through the file it names", async () => {
		const markdown = await renderMarkdown("A goal ![the shot](#File:docs%2Fshot.png) closes.");
		const ref = markdown.shadowRoot?.querySelector(SHU_TAG.REF) as ShuRef | null;
		expect(ref, "the image is the page's one reference component").not.toBeNull();
		expect(ref?.getAttribute("inline-file")).toBe("true");
		expect(JSON.parse(ref?.getAttribute("linktarget") ?? "null")).toEqual({ persistedAs: "File", id: "docs/shot.png" });
		const image = await vi.waitFor(() => {
			const shown = ref?.shadowRoot?.querySelector("img");
			if (shown === null || shown === undefined) throw new Error("the reference hasn't shown the file's image yet");
			return shown;
		});
		expect(image.getAttribute("src"), "the image shows the bytes read, not the words the link names").toBe(FILE_BYTES);
		expect(image.getAttribute("alt")).toBe("the shot");
		expect(fileReads.calls).toEqual([{ method: CONTENT_OF, params: { file: "docs/shot.png" }, summary: "Open the file" }]);
	});
});
