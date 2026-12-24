// @vitest-environment jsdom
/** A copy of the body container takes the body the column shows, and drawing the column again leaves the body's element in place. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { bodyRendered, setupShuTest, makeEntityDispatch, type TShuTestHandle } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { BODY_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { SHU_TAG } from "../../domains/elements.js";

const BODY = "the body a reader copies";
const ACTION = "Action";
/** An Action's description as the import stores it. */
const DESCRIPTION = "Source: [reactions-and-tags.md](#File:docs%2Freactions-and-tags.md) step 5, as a `Create` does.";

describe("shu-entity-column copying its body", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => undefined) }, configurable: true });
		const task = { "@id": "t1", title: "a task", hasBody: [{ id: "t1-body", mediaType: "text/plain", content: BODY }] };
		const body = { "@id": "t1-body", mediaType: "text/plain", content: BODY };
		const read = (vertex: Record<string, unknown>) => ({
			vertex,
			edges: [],
			incomingCount: { total: 0, saturated: false },
			stale: { invalidation: null },
			corrected: { correction: null },
			taskStates: { tasks: [] },
		});
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: (params) => read(params.label === BODY_LABEL ? body : task) }) });
	});
	afterEach(() => handle.teardown());

	it("copies the record as the column shows it: its name linked to its column, and its description with each link to what it names", async () => {
		declareSpec({
			types: [ACTION, "File"],
			rels: { [ACTION]: { name: "name", description: "content" } },
			fieldMedia: { [ACTION]: { description: MEDIA_TYPE.markdown } },
			titledBy: { [ACTION]: { key: "name", through: false } },
		});
		const el = document.body.appendChild(new ShuEntityColumn());
		el.openProducts({ _type: ACTION, _summary: "a1", id: "a1", name: "An arriving Update", description: DESCRIPTION });
		await el.updateComplete;
		const copied = await el.copied();
		if (copied === null) throw new Error("the column copies nothing");
		const page = window.location.href.replace(/#.*$/, "");
		expect(copied.text).toContain(`# [An arriving Update](${page}#`);
		expect(copied.text).toContain("## description");
		expect(copied.text).toMatch(new RegExp(`Source: \\[reactions-and-tags\\.md\\]\\(${RegExp.escape(page)}#[^)]+\\) step 5`));
		expect(copied.text, "a copy links what the text names, not the href it stores").not.toContain("#File:");
		expect(copied.html).toContain(`<a href="${page}#`);
		expect(copied.html).toContain("<code>Create</code>");
	});

	it("copies the shown body, and keeps the same body element when the column draws again", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		await el.open("t1", "Task");
		await bodyRendered(el);
		const shown = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["body-content"]));
		expect(shown?.textContent, "the body, inline").toContain(BODY);
		el.requestUpdate();
		await bodyRendered(el);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["body-content"])), "the same body element after drawing again").toBe(shown);
		const copyContainer = el.shadowRoot?.querySelector<HTMLElement>(".body-container");
		if (!copyContainer) throw new Error("the body container doesn't show");
		expect(el.copyOf(copyContainer.getAttribute("data-copy") ?? "")).toBe(BODY);
	});
});
