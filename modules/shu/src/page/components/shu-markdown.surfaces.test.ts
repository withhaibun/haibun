// @vitest-environment jsdom
/**
 * Every surface that shows a field whose declared media is markdown shows it through `<shu-markdown>`, the mdld render tree rendered
 * inline: its code spans as code and each link as the page's link component. No surface shows the text a link stores, such as
 * `#File:<id>`. The surfaces are listed here, each with how it shows the field.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { html, render, type TemplateResult } from "lit";
import { catalogOf, declareRegistry, domainsOf } from "../../test/catalog-fixture.js";
import { newPage, stepsShown } from "../../test/setup.js";
import { rendererLoaded } from "../controllers/markdown-renderer-controller.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { HYPERMEDIA, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { SHU_TAG } from "../../domains/elements.js";
import { fieldRef } from "./shu-ref.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import "./shu-column-pane.js";
import { ShuThreadColumn } from "./shu-thread-column.js";
import type { ShuMarkdown } from "./shu-markdown.js";
import { productsTpl } from "./shu-step-caller.js";
import "./shu-record-card.js";
import "./shu-record-steps.js";
import "./shu-unification.js";
import { expectedAccess, recordAccess } from "../derivations/access.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { installCarriedEventStream } from "../root.js";

const ACTION = "Action";
const DESCRIPTION = "description";
/** A stored description as the import stores it: a code span, and a link to the File its path names. Each surface holds its own,
 *  so a test passes only where the code reads that surface's declaration. */
const stored = (what: string): string => `${what}: [reactions-and-tags.md](#File:docs%2Freactions-and-tags.md) step 5, as a \`Create\` does.`;
const STORED = stored("Source");
const GOAL_STORED = stored("A goal's description");
const STEP_STORED = stored("A step's description");
const PRODUCTS_STORED = stored("The step's products");
/** A name as a surface shows it: a field's name and a type's name, each holding a code span, and a record's name as its pane titles it. */
const NAME_KEY = "a `Create` [name](#File:docs%2Freactions-and-tags.md) name";
const NAME_STORED = stored("A name");
const NAME_TYPE = "a `Create` [type](#File:docs%2Freactions-and-tags.md) type";

/** The catalog the surfaces' fields are declared in: a row's description is a markdown content field, and a name field's name is markdown. */
const SPEC = {
	types: [ACTION, "File", NAME_TYPE],
	rels: { [ACTION]: { [DESCRIPTION]: "content", [NAME_KEY]: "name" }, [NAME_TYPE]: { [NAME_KEY]: "name", id: "identifier" } },
	fieldMedia: { [ACTION]: { [DESCRIPTION]: MEDIA_TYPE.markdown, [NAME_KEY]: MEDIA_TYPE.markdown }, [NAME_TYPE]: { [NAME_KEY]: MEDIA_TYPE.markdown } },
	validTimeFields: { [NAME_TYPE]: "generatedAtTime" },
};
/** The step the record's steps bar offers, whose description is the stored text: a step that takes any record by its type and id. */
const STEP = {
	method: "NoteStepper-note",
	stepperName: "NoteStepper",
	stepName: "note",
	pattern: "note {label} {id}",
	description: STEP_STORED,
	descriptionMedia: MEDIA_TYPE.markdown,
	paramDomains: { label: "string", id: "string" },
};
/** The unification the panel shows, with one goal of `domain` whose description is `description`. */
const unificationWithGoal = (domain: string, description: string) => ({
	forward: [],
	goals: [{ domain, description, resolution: { goal: domain, verdict: VERDICT.unknown, factIds: [], plans: [] } }],
	satisfiedDomains: [],
	satisfiedFacts: {},
	composites: {},
	actuality: "test",
	waypoints: [],
	features: [],
	findings: [],
	suite: { configs: [], features: [], waypoints: [] },
});

/** Each surface that shows a markdown field, as it renders the stored description its surface holds: the surface's name, the
 *  prefix of that description, and how the surface renders it. Each surface holds its own description, so a test passes only
 *  where the code reads that surface's declaration and shows that surface's text. */
const SURFACES: ReadonlyArray<{ surface: string; prefix: string; render: () => TemplateResult }> = [
	{ surface: "an index table's cell and a thread's field (fieldRef)", prefix: "Source", render: () => html`${fieldRef(ACTION, DESCRIPTION, STORED)}` },
	{
		surface: "a card's body excerpt",
		prefix: "Source",
		render: () =>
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
	},
	{
		surface: "a card's field summary",
		prefix: "Source",
		render: () =>
			html`<shu-record-card
			.model=${{
				address: { persistedAs: ACTION, id: "a1" },
				access: recordAccess(Access.private, expectedAccess([Access.private])),
				summary: [{ field: DESCRIPTION, value: STORED, markdown: true }],
				counts: [],
			}}
		></shu-record-card>`,
	},
	{
		surface: "the Unification view's goal description",
		prefix: "A goal’s description",
		render: () => html`<shu-unification .products=${unificationWithGoal(ACTION, GOAL_STORED)}></shu-unification>`,
	},
	{
		surface: "a tooltip over a step's description",
		prefix: "A step’s description",
		render: () => html`<shu-record-steps compact label=${ACTION} record-id="a1"></shu-record-steps>`,
	},
	{
		surface: "the step form's products",
		prefix: "The step’s products",
		render: () => productsTpl(STEP.method, "note-0", { [HYPERMEDIA.TYPE]: ACTION, [HYPERMEDIA.DESCRIPTION]: PRODUCTS_STORED }),
	},
	{ surface: "a column pane's title", prefix: "A name:", render: () => html`<shu-column-pane label=${NAME_STORED} column-type=${ACTION} ?active=${true}></shu-column-pane>` },
];

/** Returns each `<shu-markdown>` under `root`, through the shadow roots of the elements it holds. */
const markdownsUnder = (root: ParentNode): ShuMarkdown[] => {
	const found = [...root.querySelectorAll<ShuMarkdown>(SHU_TAG.MARKDOWN)];
	return [...found, ...[...root.querySelectorAll("*")].flatMap((el) => (el.shadowRoot === null ? [] : markdownsUnder(el.shadowRoot)))];
};

describe("a field whose declared media is markdown", () => {
	beforeEach(() => {
		newPage();
		provideLayout();
		declareRegistry(stepsShown([STEP], { ...domainsOf(SPEC), [ACTION]: { description: GOAL_STORED, descriptionMedia: MEDIA_TYPE.markdown } }, catalogOf(SPEC)));
		installCarriedEventStream();
	});
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it.each(SURFACES)(
		"shows through <shu-markdown> in $surface, with its own text, its link as the link component and its code span as code",
		async ({ prefix, render: surface }) => {
			const host = document.body.appendChild(document.createElement("div"));
			render(surface(), host);
			await rendererLoaded();
			await Promise.all([...host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>("*")].map((el) => el.updateComplete));
			const under = markdownsUnder(host);
			let markdown = under.find((m) => (m.shadowRoot?.textContent ?? "").includes(prefix));
			for (let at = 0; markdown === undefined && at < 4; at++) {
				await Promise.all(under.map((m) => m.updateComplete));
				markdown = under.find((m) => (m.shadowRoot?.textContent ?? "").includes(prefix));
			}
			if (markdown === undefined) throw new Error("the surface doesn't show the field through <shu-markdown>");
			await markdown.updateComplete;
			const shown = markdown.shadowRoot?.innerHTML ?? "";
			expect(markdown.shadowRoot?.textContent).toContain(prefix);
			expect(shown).toContain('<shu-ref kind="entity"');
			expect(shown).toContain("<code>Create</code>");
			expect(markdown.shadowRoot?.textContent).not.toContain("#File:");
		},
	);

	it("shows a type's name's markdown on the hover of the graph view's node label", async () => {
		const column = document.body.appendChild(new ShuThreadColumn());
		const item = { "@type": NAME_TYPE, "@id": "haibun:x/a1", [NAME_KEY]: NAME_TYPE };
		// The column's card is the graph view's surface for a record; the method is private to the class, so name the cast.
		const cardOf = column as unknown as { renderCardTemplate(v: Record<string, unknown>): TemplateResult };
		const card = cardOf.renderCardTemplate(item);
		const host = document.body.appendChild(document.createElement("div"));
		render(card, host);
		await rendererLoaded();
		await Promise.all([...host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>("*")].map((el) => el.updateComplete));
		const tooltip = host.querySelector<HTMLElement & { updateComplete?: Promise<unknown> }>(SHU_TAG.TOOLTIP);
		if (tooltip == null) throw new Error("the node label doesn't hold a tooltip for its name's hover");
		await tooltip.updateComplete;
		const [markdown] = markdownsUnder(tooltip.shadowRoot ?? tooltip);
		if (markdown === undefined) throw new Error("the hover doesn't show the name through <shu-markdown>");
		await markdown.updateComplete;
		expect(markdown.shadowRoot?.textContent).toContain("a Create type");
		expect(markdown.shadowRoot?.innerHTML).toContain("<code>Create</code>");
	});
});

describe("a surface whose declaration states no media", () => {
	beforeEach(() => {
		newPage();
		// The catalog declares the Action description markdown, while the goal's domain and the step state no description media,
		// so a surface that reads the catalog's media shows markdown where its own declaration states none.
		declareRegistry(stepsShown([{ ...STEP, descriptionMedia: undefined }], { ...domainsOf(SPEC), [ACTION]: { description: GOAL_STORED } }, catalogOf(SPEC)));
		installCarriedEventStream();
	});
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("leaves the Unification view's goal description plain, where the domain states no description media", async () => {
		const host = document.body.appendChild(document.createElement("div"));
		render(html`<shu-unification .products=${unificationWithGoal(ACTION, GOAL_STORED)}></shu-unification>`, host);
		await rendererLoaded();
		await Promise.all([...host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>("*")].map((el) => el.updateComplete));
		expect(markdownsUnder(host)).toEqual([]);
		const view = host.querySelector("shu-unification");
		expect(view?.shadowRoot?.textContent).toContain("A goal's description");
	});

	it("leaves a step's button without a tooltip, where the step states no description media", async () => {
		const host = document.body.appendChild(document.createElement("div"));
		render(html`<shu-record-steps compact label=${ACTION} record-id="a1"></shu-record-steps>`, host);
		await rendererLoaded();
		await Promise.all([...host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>("*")].map((el) => el.updateComplete));
		const steps = host.querySelector("shu-record-steps");
		expect(steps?.shadowRoot?.querySelector(SHU_TAG.TOOLTIP)).toBeNull();
		expect(markdownsUnder(host)).toEqual([]);
	});
});
