// @vitest-environment jsdom
/**
 * Every surface that shows a field whose declared media is markdown shows it through `<shu-markdown>`, the mdld render tree rendered
 * inline: its code spans as code and each link as the page's link component. No surface shows the text a link stores, such as
 * `#File:<id>`. The surfaces are listed here, each with how it shows the field.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { html, render, type TemplateResult } from "lit";
import { declareSpec } from "../../test/catalog-fixture.js";
import { newPage } from "../../test/setup.js";
import { rendererLoaded } from "../controllers/markdown-renderer-controller.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SHU_TAG } from "../../domains/elements.js";
import { fieldRef } from "./shu-ref.js";
import type { ShuMarkdown } from "./shu-markdown.js";
import "./shu-record-card.js";
import { expectedAccess, recordAccess } from "../derivations/access.js";
import { Access } from "@haibun/core/lib/domains/resources.js";

const ACTION = "Action";
const DESCRIPTION = "description";
/** A row's description as the import stores it: a code span, and a link to the File its path names. */
const STORED = "Source: [reactions-and-tags.md](#File:docs%2Freactions-and-tags.md) step 5, as a `Create` does.";

/** Each surface that shows a markdown field, as it renders a stored description. */
const SURFACES: Readonly<Record<string, () => TemplateResult>> = {
	"an index table's cell and a thread's field (fieldRef)": () => html`${fieldRef(ACTION, DESCRIPTION, STORED)}`,
	"a card's body excerpt": () =>
		html`<shu-record-card
			.model=${{
				address: { persistedAs: ACTION, id: "a1" },
				access: recordAccess(Access.private, expectedAccess([Access.private])),
				headline: "An arriving Update",
				body: { text: STORED, truncated: false, markdown: true },
				summary: [],
				counts: [],
			}}
		></shu-record-card>`,
	"a card's field summary": () =>
		html`<shu-record-card
			.model=${{
				address: { persistedAs: ACTION, id: "a1" },
				access: recordAccess(Access.private, expectedAccess([Access.private])),
				summary: [{ field: DESCRIPTION, value: STORED, markdown: true }],
				counts: [],
			}}
		></shu-record-card>`,
};

/** Returns each `<shu-markdown>` under `root`, through the shadow roots of the elements it holds. */
const markdownsUnder = (root: ParentNode): ShuMarkdown[] => {
	const found = [...root.querySelectorAll<ShuMarkdown>(SHU_TAG.MARKDOWN)];
	return [...found, ...[...root.querySelectorAll("*")].flatMap((el) => (el.shadowRoot === null ? [] : markdownsUnder(el.shadowRoot)))];
};

describe("a field whose declared media is markdown", () => {
	beforeEach(() => {
		newPage();
		declareSpec({ types: [ACTION, "File"], rels: { [ACTION]: { [DESCRIPTION]: "content" } }, fieldMedia: { [ACTION]: { [DESCRIPTION]: MEDIA_TYPE.markdown } } });
	});
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it.each(Object.entries(SURFACES))("shows through <shu-markdown> in %s, with its link as the link component and its code span as code", async (_surface, surface) => {
		const host = document.body.appendChild(document.createElement("div"));
		render(surface(), host);
		await rendererLoaded();
		await Promise.all([...host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>("*")].map((el) => el.updateComplete));
		const [markdown] = markdownsUnder(host);
		if (markdown === undefined) throw new Error("the surface doesn't show the field through <shu-markdown>");
		await markdown.updateComplete;
		const shown = markdown.shadowRoot?.innerHTML ?? "";
		expect(shown).toContain('<shu-ref kind="entity"');
		expect(shown).toContain("<code>Create</code>");
		expect(markdown.shadowRoot?.textContent).not.toContain("#File:");
	});
});
