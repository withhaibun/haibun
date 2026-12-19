// @vitest-environment jsdom
// Body sub-resources MUST always render when present. Selecting a file, note, document, etc. shows its
// content (inline, or in a frame for foreign HTML, with a switcher when several types exist), even when the entity has few scalar
// fields, which previously misclassified it as a "stub" and dropped the content. Regression guard for that.
import { bodyRendered, newPage, stepsShown, TestConduit } from "../../test/setup.js";
import { catalogOf, declareRegistry, declareSpec } from "../../test/catalog-fixture.js";
import { installConduit } from "../root.js";
import { RefusedCall } from "@haibun/core/lib/rpc-wire.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { noPresenterRefusal, ShuEntityColumn } from "./shu-entity-column.js";
import type { ShuRecordSteps } from "./shu-record-steps.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { readingKey } from "@haibun/core/lib/records/derivations/bodies.js";
import { Access, DOMAIN_ANNOTATIONS, noteAnnotation, SOURCE_DIGEST } from "@haibun/core/lib/domains/resources.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

type Body = { id: string; content: string; mediaType: string; representations?: Array<{ mediaType: string; content: string }> };

/** Longer than the text annotator's redraw debounce, which a removed view's annotator still runs. */
const ANNOTATOR_SETTLE_MS = 50;

if (typeof globalThis.requestAnimationFrame === "undefined") {
	globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(cb, 0) as unknown as number;
	globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

// Each test removes its views and waits for the annotator's last redraw, so a redraw doesn't run once jsdom has ended.
afterEach(async () => {
	document.body.innerHTML = "";
	await new Promise((resolve) => setTimeout(resolve, ANNOTATOR_SETTLE_MS));
});

const render = async (type: string, fields: Record<string, unknown>, bodies: Body[]): Promise<string> => {
	const el = document.body.appendChild(new ShuEntityColumn());
	el.openProducts({ _type: type, _summary: fields.id ?? type, ...fields, hasBody: bodies });
	await bodyRendered(el);
	return el.shadowRoot?.innerHTML ?? "";
};

describe("entity body content renders for every type and view that should show it", () => {
	beforeEach(() => {
		newPage();
		declareSpec({ types: [] });
		provideLayout();
	});

	it("email with html + plain bodies: shows the plain text inline and a switcher button per type", async () => {
		const html = await render("Email", { id: "e1", from: "a@x", subject: "Hi" }, [
			{ id: "b-html", content: "<p>hello</p>", mediaType: "text/html" },
			{ id: "b-text", content: "hello", mediaType: "text/plain" },
		]);
		expect(html).toContain(`data-reading="${readingKey("b-text", "text/plain")}" data-concern="${SHU_CONCERNS["body-content"]}"`);
		expect(html).toContain('class="content-toolbar"'); // the rendered switcher container, not the CSS rule
		expect(html).toContain("text/html");
		expect(html).toContain("text/plain");
	});

	it("email with only an html body: shows the foreign html in the sandboxed body frame", async () => {
		const html = await render("Email", { id: "e2", subject: "Hi" }, [{ id: "h", content: "<p>hello</p>", mediaType: "text/html" }]);
		expect(html).toContain(`<iframe`);
		expect(html).toMatch(new RegExp(`<iframe[^>]*data-concern="${SHU_CONCERNS["body-frame"]}"`));
	});

	it("email with one Body whose text is markdown and whose representations are html and plain text: a switcher button per form", async () => {
		const html = await render("Email", { id: "e1", subject: "Hi" }, [
			{
				id: "b",
				content: "**hello**",
				mediaType: "text/markdown",
				representations: [
					{ mediaType: "text/html", content: "<p>hello</p>" },
					{ mediaType: "text/plain", content: "hello" },
				],
			},
		]);
		const shown = document.createElement("template");
		shown.innerHTML = html;
		const switches = [...shown.content.querySelectorAll<HTMLButtonElement>(`button${targetSelector(SHU_TARGETS["body-reading-switch"])}`)];
		expect(switches.map((button) => button.textContent)).toEqual(["text/markdown", "text/html", "text/plain"]);
		expect(
			switches.filter((button) => button.getAttribute("aria-pressed") === "true").map((button) => button.dataset.value),
			"the markdown reading is the one shown",
		).toEqual([readingKey("b", "text/markdown")]);
	});

	it("file with a single markdown body: shows it inline (one type doesn't need a switcher)", async () => {
		const html = await render("File", { id: "f1", name: "notes.md" }, [{ id: "fb", content: "# Notes", mediaType: "text/markdown" }]);
		expect(html).toContain(`data-concern="${SHU_CONCERNS["body-content"]}"`);
		expect(html).not.toContain('class="content-toolbar"');
	});

	it("note with a markdown body shows its content", async () => {
		const html = await render("Note", { id: "c1", attributedTo: "did:web:x" }, [{ id: "cb", content: "looks good", mediaType: "text/markdown" }]);
		expect(html).toContain(`data-concern="${SHU_CONCERNS["body-content"]}"`);
	});

	it("document with a json body shows its content under a disclosure that starts closed, as the record's Data does", async () => {
		const html = await render("Document", { id: "doc1", issuer: "did:web:i", subject: "did:web:s" }, [
			{ id: "vb", content: '{"age_over_18":true}', mediaType: "application/json" },
		]);
		expect(html).toContain(`data-concern="${SHU_CONCERNS["body-content"]}"`);
		expect(html).toContain(`<details class="shu-disclosure" data-concern="${SHU_CONCERNS["body-document"]}"`);
	});

	it("REGRESSION: an entity with only an id plus a body still renders the content (not hidden as a stub)", async () => {
		const html = await render("File", { id: "only-id" }, [{ id: "ob", content: "# Body is the substance", mediaType: "text/markdown" }]);
		expect(html).toContain(`data-concern="${SHU_CONCERNS["body-content"]}"`);
		expect(html).not.toContain(`data-concern="${SHU_CONCERNS["entity-stub"]}"`);
	});

	it("skips bodies without content or mediaType (doesn't render an empty body)", async () => {
		const html = await render("File", { id: "f2", name: "x" }, [{ id: "empty", content: "", mediaType: "text/markdown" }]);
		expect(html).not.toContain(`data-concern="${SHU_CONCERNS["body-content"]}"`);
	});

	it("REGRESSION: a literal body-presentation field (content) renders as an inline block, not dropped and not a stub", async () => {
		const html = await render("SeqPath", { id: "0.1.2", content: "create issuer {issuer}" }, []);
		expect(html).toContain(`data-concern="${SHU_CONCERNS["entity-body"]}" data-concern-key="content"`); // the literal-body block
		expect(html).toContain("create issuer {issuer}");
		expect(html).not.toContain(`data-concern="${SHU_CONCERNS["entity-stub"]}"`); // literal body content makes it a full view
	});
});

// A graph read names a record's bodies by id and media type and doesn't carry their text, which is read on request.
// The reading shown is chosen from that listing, whatever order the store gives the bodies.
describe("the reading a record shows, chosen from a listing that doesn't carry text", () => {
	// One Body whose text is plain text, as an email without markdown is written, and a Body of each other form, so the
	// reading shown is chosen across Bodies and across one Body's forms alike.
	const LISTED = [
		{ id: "b-plain", mediaType: "text/plain", representations: [{ mediaType: "text/html" }] },
		{ id: "b-md", mediaType: "text/markdown" },
	];
	const openListing = async (): Promise<ShuEntityColumn> => {
		const el = document.body.appendChild(new ShuEntityColumn());
		el.openProducts({ _type: "Email", _summary: "e1", id: "e1", from: "a@x", subject: "Hi", hasBody: LISTED });
		await el.updateComplete;
		return el;
	};
	const reading = (el: ShuEntityColumn) => el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["body-reading"]))?.textContent ?? "";
	const activeSwitch = (el: ShuEntityColumn) => el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["body-reading-switch"])}[aria-pressed="true"]`)?.textContent ?? "";

	it("shows the markdown reading by default, though the store lists plain text and html before it", async () => {
		const el = await openListing();
		expect(reading(el), "the body the column reads is the markdown one").toContain("text/markdown");
		expect(activeSwitch(el)).toBe("text/markdown");
	});

	it("anchors a record's annotations on the reading shown, where the store lists plain text before markdown", async () => {
		const el = document.body.appendChild(new ShuEntityColumn());
		el.openProducts({
			_type: "Email",
			_summary: "e1",
			id: "e1",
			hasBody: [
				{ id: "b-plain", mediaType: "text/plain", content: "hiking this weekend", digest: "digest-plain" },
				{ id: "b-md", mediaType: "text/markdown", content: "**hiking** this weekend", digest: "digest-md" },
			],
		});
		(el as unknown as { annotationsList: unknown[] }).annotationsList = [{ noteId: "c1", exact: "hiking this weekend", body: "a note", source: "b-md", sourceDigest: "digest-md" }];
		(el as unknown as { setState(p: Record<string, unknown>): void }).setState({ showAnnotations: true });
		await el.updateComplete;
		const annotated = el.shadowRoot?.querySelector(SHU_TAG.ANNOTATED_BODY) as unknown as { mediaType: string } | null;
		expect(annotated?.mediaType, "the annotated reading is the markdown one the column shows").toBe("text/markdown");
	});

	it("reads and shows the reading a reader switches to, whose text was not read yet", async () => {
		const el = await openListing();
		const switchToHtml = el.shadowRoot?.querySelector<HTMLElement>(`${targetSelector(SHU_TARGETS["body-reading-switch"])}[data-value="${readingKey("b-plain", "text/html")}"]`);
		if (!switchToHtml) throw new Error("the column doesn't offer an html reading to switch to");
		switchToHtml.click();
		await el.updateComplete;
		expect(reading(el), "the column reads the html body now").toContain("text/html");
		expect(activeSwitch(el)).toBe("text/html");
	});
});

// A record's annotations show in its body when the reader asks for them: the column's settings, or the products of the
// record's annotations step, which name their record.
describe("annotations presented with the record", () => {
	const NOTE = noteAnnotation("c1", { exact: "body", body: "a note", specificResourceId: "sr1", source: "fb", [SOURCE_DIGEST]: "digest-fb" });
	const openWithAnnotatableBody = async (annotations: unknown[]): Promise<ShuEntityColumn> => {
		const el = document.body.appendChild(new ShuEntityColumn());
		el.openProducts({ _type: "File", _summary: "notes.md", id: "f1", hasBody: [{ id: "fb", content: "# Notes\n\nbody text", mediaType: "text/markdown", digest: "digest-fb" }] });
		(el as unknown as { annotationsList: unknown[] }).annotationsList = annotations;
		(el as unknown as { setState(p: Record<string, unknown>): void }).setState({ showAnnotations: false });
		await bodyRendered(el);
		return el;
	};
	const annotated = (el: ShuEntityColumn) => el.shadowRoot?.querySelector(SHU_TAG.ANNOTATED_BODY);

	it("shows the annotations the record's annotations step returned in its body", async () => {
		const el = await openWithAnnotatableBody([NOTE]);
		expect(annotated(el), "the plain body while annotations are hidden").toBeNull();
		el.presentAbout({ [HYPERMEDIA.TYPE]: DOMAIN_ANNOTATIONS, annotations: [NOTE], kinds: [], total: 1 });
		await el.updateComplete;
		expect(annotated(el)).not.toBeNull();
	});

	it("refreshes the notes shown with the annotations the step returned", async () => {
		const el = await openWithAnnotatableBody([]);
		el.presentAbout({ [HYPERMEDIA.TYPE]: DOMAIN_ANNOTATIONS, annotations: [NOTE], kinds: [], total: 1 });
		await el.updateComplete;
		const body = annotated(el) as (Element & { annotations: unknown[] }) | null;
		expect(body?.annotations).toEqual([NOTE]);
	});

	it("enters authoring where the record holds an empty list of annotations", async () => {
		const el = await openWithAnnotatableBody([]);
		el.presentAbout({ [HYPERMEDIA.TYPE]: DOMAIN_ANNOTATIONS, annotations: [], kinds: [], total: 0 });
		await el.updateComplete;
		expect(annotated(el), "the annotated body, in which a reader writes the first note").not.toBeNull();
	});

	it("refuses products of a domain the column doesn't present about its record", async () => {
		const el = await openWithAnnotatableBody([]);
		expect(() => el.presentAbout({ [HYPERMEDIA.TYPE]: "claims" })).toThrow(noPresenterRefusal("claims"));
	});
	it("shows the access a refused Get annotations requires, with a request for it as its remedy, and keeps the notes it shows", async () => {
		const method = "AnnotationStepper-getAnnotations";
		const action = "Read:private";
		const listed = stepsShown([
			{
				method,
				stepperName: "AnnotationStepper",
				stepName: "getAnnotations",
				pattern: "get annotations of {label} {id}",
				paramDomains: { label: "persisted-type", id: "record-id" },
				contract: { read: true },
				readsAt: Access.private,
			},
		]);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalogOf({ types: ["File"] }), predicates: [] });
		const refusal = { error: `the page's key doesn't hold ${action}`, remedy: { do: "request" as const, action }, verdict: VERDICT.refuted };
		installConduit(
			new TestConduit(() => {
				throw new RefusedCall(refusal);
			}),
		);
		const el = await openWithAnnotatableBody([NOTE]);
		const steps = el.shadowRoot?.querySelector("shu-record-steps");
		if (steps === null || steps === undefined) throw new Error("the column doesn't offer the record's steps");
		steps.setAttribute("label", "File");
		(steps as unknown as { links: Record<string, unknown> }).links = { annotations: { method, params: { label: "File", id: "f1" }, summary: "Get annotations", invoke: "direct" } };
		await (steps as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		(steps as unknown as ShuRecordSteps)
			.offers()
			.find((offered) => offered.label.includes("annotations"))
			?.press();
		await new Promise((resolve) => setTimeout(resolve, 0));
		await (steps as unknown as { updateComplete: Promise<unknown> }).updateComplete;
		const shown = steps.shadowRoot?.querySelector("shu-refusal");
		await (shown as (Element & { updateComplete?: Promise<unknown> }) | null)?.updateComplete;
		expect(shown?.shadowRoot?.textContent, "the refusal states the access").toContain(action);
		expect(shown?.shadowRoot?.querySelector("shu-ref"), "the remedy opens the action to request").not.toBeNull();
		expect((el as unknown as { annotationsList: unknown[] }).annotationsList, "the notes the column showed stay").toEqual([NOTE]);
	});
});
