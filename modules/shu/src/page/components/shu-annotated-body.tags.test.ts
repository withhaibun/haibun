// @vitest-environment jsdom
/**
 * A passage's taggings show in the annotated body as chips of their concepts, each with the recall its own read offers, whose reason a
 * reader states in place; a tagging that states when it stopped holding isn't shown; and selecting a passage offers each call the record
 * offers on a passage, whose one input the reader fills in place. A call on a passage follows the record's link, which the view that
 * shows the record provides through RecordContext.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { LinkRelations, TAGGING_LABEL, noteAnnotation, type TAnnotationView } from "@haibun/core/lib/domains/resources.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import { RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { ShuAnnotatedBody } from "./shu-annotated-body.js";
import type { ShuStepCaller } from "./shu-step-caller.js";
import { SHU_TAG } from "../../domains/elements.js";
import { holdAnnotatorRedraws, provideLayout, runAnnotatorRedraws } from "../../test/jsdom-layout.js";
import { stepsShown, serveThePage, newPage, TestConduit } from "../../test/setup.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { installAuthority, installConduit } from "../root.js";
import { authorityPort } from "../authority/controllers/page-authority-controller.js";
import { provideRecord } from "../controllers/record-context.js";
import { SHU_TARGETS, pageConcern } from "../../domains/concern-targets.js";
import { concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const EMAIL = "Email";
const CONTENT = "Anyone up for hiking this weekend?";
const SHOWN = { id: "b-1", digest: "now" };
const RECALL = "claim {label} {id} is recalled because {reason}";
const TAG_PASSAGE = "tag passage {exact} of {label} {id} as {concept}";
/** A waypoint's call, as a link states it under the ensure step's outcome. */
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });
/** The recall a tagging's own read offers: the waypoint's call with the tagging's type and id, whose reason a reader states. */
const recallOf = (id: string): TCallLink => ({
	method: WAYPOINT_ENSURE_METHOD,
	params: outcome(RECALL, { label: TAGGING_LABEL, id }),
	summary: "Recall this claim, stating why",
	invoke: "inline",
	waypointFills: { input: "reason" },
});
/** The Email's links: the tag of a passage a reader selects. */
const LINKS: Record<string, TCallLink> = {
	tagPassage: {
		method: WAYPOINT_ENSURE_METHOD,
		params: outcome(TAG_PASSAGE, { label: EMAIL, id: "e1" }),
		summary: "Tag the passage",
		waypointFills: { input: "concept", selection: "exact" },
	},
};
/** A tagging of "hiking" with `concept`, stated as a store states its body's edge. */
const tagging = (id: string, concept: string, more: Record<string, unknown> = {}): TAnnotationView => ({
	...noteAnnotation(id, { specificResourceId: `sr-${id}`, exact: "hiking", source: SHOWN.id, sourceDigest: SHOWN.digest }),
	type: TAGGING_LABEL,
	record: { [LinkRelations.HAS_BODY.rel]: [{ "@id": `Concept:${concept}` }], ...more },
});

/** Shows a record to the controls inside it, as a record's view does. */
class RecordHost extends LitElement {
	readonly record = provideRecord(this);
	protected override createRenderRoot(): HTMLElement {
		return this;
	}
}
customElements.define("test-record-host", RecordHost);

describe("shu-annotated-body's taggings and calls on a passage", () => {
	let followed: Array<{ method: string; params: Record<string, unknown> }>;
	let body: ShuAnnotatedBody;

	beforeEach(async () => {
		newPage();
		holdAnnotatorRedraws({ advancing: true });
		provideLayout();
		serveThePage();
		installAuthority({ ...authorityPort(), may: () => true });
		followed = [];
		installConduit(
			new TestConduit((method, params) => {
				followed.push({ method, params });
				return {};
			}),
		);
		const catalog = catalogOf({ types: [EMAIL, TAGGING_LABEL] });
		const listed = stepsShown(
			[
				{
					method: WAYPOINT_ENSURE_METHOD,
					stepperName: "WayfareStepper",
					stepName: "ensure",
					pattern: "ensure {outcome}",
					description: "Ensures.",
					paramDomains: { outcome: "statement" },
				},
			],
			{},
			catalog,
		);
		declareRegistry({ steps: listed.steps, domains: listed.domains, concerns: catalog, predicates: [] });
		const host = new RecordHost();
		host.record.setValue({ address: { persistedAs: EMAIL, id: "e1" }, links: LINKS });
		document.body.appendChild(host);
		body = new ShuAnnotatedBody();
		Object.assign(body, { content: CONTENT, mediaType: "text/plain", sourceId: "e1", sourceLabel: EMAIL, quoted: SHOWN });
		body.annotations = [
			tagging("t-1", "verified", { _links: { [RECORD_REL.recall]: recallOf("t-1") } }),
			tagging("t-2", "disputed", { [LinkRelations.INVALIDATED_AT_TIME.rel]: "2026-12-04T12:00:00.000Z", _links: { [RECORD_REL.recall]: recallOf("t-2") } }),
			tagging("t-3", "unlinked"),
		];
		host.appendChild(body);
		await body.updateComplete;
	});
	afterEach(async () => {
		document.body.replaceChildren();
		await runAnnotatorRedraws();
	});

	/** Waits for the cards the rail places a frame after the body mounts. */
	const placed = () =>
		vi.waitFor(() => {
			const chips = body.querySelectorAll(targetSelector(SHU_TARGETS["annotation-tag"]));
			if (chips.length === 0) throw new Error("the rail doesn't show a chip yet");
			return [...chips];
		});

	it("shows a chip of the concept of each tagging that holds, with the recall its read offers, and the concept alone where its read offers none", async () => {
		const chips = await placed();
		expect(chips.map((chip) => chip.textContent.replace(/\s+/g, " ").trim())).toEqual(["verified ✕", "unlinked"]);
		expect(body.querySelector(SHU_TAG.STEP_CALLER), "a recall's form is closed until its control is pressed").toBeNull();
	});

	it("recalls a tagging through the call its read offers, with the reason the reader states in its form, and not through the record's undo", async () => {
		const [chip] = await placed();
		const recall = chip?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["annotation-tag-recall"]));
		expect(recall?.title).toBe("Recall this claim, stating why");
		expect(recall?.getAttribute("aria-expanded")).toBe("false");
		recall?.click();
		await body.updateComplete;
		expect(recall?.getAttribute("aria-expanded")).toBe("true");
		const form = body.querySelector<ShuStepCaller>(SHU_TAG.STEP_CALLER);
		if (form === null) throw new Error("the chip doesn't open its recall's form");
		const reason = await vi.waitFor(() => {
			const shown = form.shadowRoot?.querySelector<HTMLTextAreaElement | HTMLInputElement>(concernSelector(pageConcern("step-inline-field")));
			if (shown === null || shown === undefined) throw new Error("the recall's form doesn't show its reason's input");
			return shown;
		});
		expect(reason.name).toBe("reason");
		reason.value = "the passage names another trail";
		reason
			.closest("form")
			?.querySelector<HTMLButtonElement>(concernSelector(pageConcern("step-inline-send")))
			?.click();
		await vi.waitFor(() => expect(followed.filter(({ method }) => method === WAYPOINT_ENSURE_METHOD)).toHaveLength(1));
		expect(followed.find(({ method }) => method === WAYPOINT_ENSURE_METHOD)).toEqual({
			method: WAYPOINT_ENSURE_METHOD,
			params: outcome(RECALL, { label: TAGGING_LABEL, id: "t-1", reason: "the passage names another trail" }),
		});
		await vi.waitFor(() => expect(body.querySelector(SHU_TAG.STEP_CALLER), "a recall that returns closes its form").toBeNull());
	});

	/** Selects "hiking" in the body, without the release of a mouse. */
	const selectHiking = async (): Promise<void> => {
		const content = body.querySelector(targetSelector(SHU_TARGETS["annotated-content"]));
		const text = await vi.waitFor(() => {
			const node = content?.firstChild?.firstChild;
			if (!(node instanceof Text)) throw new Error("the body doesn't show its text yet");
			return node;
		});
		const range = document.createRange();
		range.setStart(text, CONTENT.indexOf("hiking"));
		range.setEnd(text, CONTENT.indexOf("hiking") + "hiking".length);
		document.getSelection()?.removeAllRanges();
		document.getSelection()?.addRange(range);
	};
	const passageCall = () => body.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["annotation-passage-call"]));
	const composeInput = () => body.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["annotation-compose-input"]));
	/** Selects the passage, opens the input of the record's call on it and writes `concept` in it. */
	const writeConcept = async (concept: string): Promise<HTMLInputElement> => {
		await selectHiking();
		body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
		await body.updateComplete;
		expect(passageCall()?.textContent.trim()).toBe("＋ Tag the passage");
		passageCall()?.click();
		await body.updateComplete;
		const input = composeInput();
		if (input === null) throw new Error("the body doesn't offer the concept's input");
		expect(input.placeholder).toBe("concept…");
		input.value = concept;
		input.dispatchEvent(new Event("input", { bubbles: true }));
		return input;
	};

	it("offers the call on a passage selected with the keyboard, once the selection stops changing", async () => {
		await selectHiking();
		document.dispatchEvent(new Event("selectionchange"));
		await vi.waitFor(() => expect(passageCall()).not.toBeNull());
		expect(passageCall()?.localName, "a control the keyboard reaches").toBe("button");
	});

	it("keeps what the reader wrote where the focus leaves the input, and closes it on Escape", async () => {
		const input = await writeConcept("trail");
		input.dispatchEvent(new FocusEvent("blur"));
		await body.updateComplete;
		expect(composeInput()?.value).toBe("trail");
		composeInput()?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		await body.updateComplete;
		expect(composeInput()).toBeNull();
	});

	it("opens the input again with what the reader wrote where the call is refused", async () => {
		installConduit(
			new TestConduit((method) => {
				if (method === WAYPOINT_ENSURE_METHOD) throw new Error("the concept isn't declared");
				return {};
			}),
		);
		const input = await writeConcept("trial");
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await vi.waitFor(() => expect(composeInput()?.value).toBe("trial"));
		await vi.waitFor(() => expect(body.querySelector(SHU_TAG.REFUSAL)).not.toBeNull());
	});

	it("offers the record's call on a selected passage, and calls it with the passage and the concept the reader writes", async () => {
		const input = await writeConcept("trail");
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await vi.waitFor(() => expect(followed).toHaveLength(1));
		expect(followed[0]).toEqual({ method: WAYPOINT_ENSURE_METHOD, params: outcome(TAG_PASSAGE, { label: EMAIL, id: "e1", concept: "trail", exact: "hiking" }) });
	});
});
