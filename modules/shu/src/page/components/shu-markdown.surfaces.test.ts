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

/** The catalog the surfaces' fields are declared in: a row's description is a markdown content field. */
const SPEC = { types: [ACTION, "File"], rels: { [ACTION]: { [DESCRIPTION]: "content" } }, fieldMedia: { [ACTION]: { [DESCRIPTION]: MEDIA_TYPE.markdown } } };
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
	"the Unification view's goal description": () => html`<shu-unification .products=${unificationWithGoal(ACTION, GOAL_STORED)}></shu-unification>`,
	"a tooltip over a step's description": () => html`<shu-record-steps compact label=${ACTION} record-id="a1"></shu-record-steps>`,
	"the step form's products": () => productsTpl(STEP.method, "note-0", { [HYPERMEDIA.TYPE]: ACTION, [HYPERMEDIA.DESCRIPTION]: PRODUCTS_STORED }),
};

/** Returns each `<shu-markdown>` under `root`, through the shadow roots of the elements it holds. */
const markdownsUnder = (root: ParentNode): ShuMarkdown[] => {
	const found = [...root.querySelectorAll<ShuMarkdown>(SHU_TAG.MARKDOWN)];
	return [...found, ...[...root.querySelectorAll("*")].flatMap((el) => (el.shadowRoot === null ? [] : markdownsUnder(el.shadowRoot)))];
};

describe("a field whose declared media is markdown", () => {
	beforeEach(() => {
		newPage();
		declareRegistry(stepsShown([STEP], { ...domainsOf(SPEC), [ACTION]: { description: GOAL_STORED, descriptionMedia: MEDIA_TYPE.markdown } }, catalogOf(SPEC)));
		installCarriedEventStream();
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
