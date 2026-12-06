// @vitest-environment jsdom
/**
 * A passage's taggings show in the annotated body as chips of their concepts, each with the recall the record offers for its type's
 * taggings; a tagging that states when it stopped holding isn't shown; and selecting a passage offers each call the record offers on a
 * passage, whose one input the reader fills in place. Each call follows the record's link, which the view that shows the record provides
 * through RecordContext.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LitElement } from "lit";
import { LinkRelations, TAGGING_LABEL, noteAnnotation, type TAnnotationView } from "@haibun/core/lib/domains/resources.js";
import { WAYPOINT_ENSURE_METHOD, WAYPOINT_OUTCOME_PARAM, WaypointCallSchema } from "@haibun/core/lib/steps/domains/waypoint-call.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { ShuAnnotatedBody } from "./shu-annotated-body.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { stepsShown, serveThePage, newPage, TestConduit } from "../../test/setup.js";
import { catalogOf, declareRegistry } from "../../test/catalog-fixture.js";
import { installAuthority, installConduit } from "../root.js";
import { authorityPort } from "../authority/controllers/page-authority-controller.js";
import { provideRecord } from "../controllers/record-context.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

const EMAIL = "Email";
const CONTENT = "Anyone up for hiking this weekend?";
const SHOWN = { id: "b-1", digest: "now" };
const RECALL = "recall tagging {id} at {at}";
const TAG_PASSAGE = "tag passage {exact} of {label} {id} as {concept}";
/** A waypoint's call, as a link states it under the ensure step's outcome. */
const outcome = (waypoint: string, params: Record<string, string>) => ({ [WAYPOINT_OUTCOME_PARAM]: { waypoint, params } });
/** The Email's links: the recall of a tagging, whose tagging the chip fills, and the tag of a passage a reader selects. */
const LINKS: Record<string, TCallLink> = {
	recallTag: { method: WAYPOINT_ENSURE_METHOD, params: outcome(RECALL, {}), summary: "Recall a tagging", waypointFills: { input: "id", pressedAt: "at" } },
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
		const email = catalog.persisted[EMAIL];
		if (email === undefined) throw new Error("the catalog doesn't hold the Email type");
		email.incomingTallies = [{ id: "tags", fromLabel: TAGGING_LABEL, edgeRel: LinkRelations.TARGET.rel, label: "Tags", undoLink: "recallTag" }];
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
		body.annotations = [tagging("t-1", "verified"), tagging("t-2", "disputed", { [LinkRelations.INVALIDATED_AT_TIME.rel]: "2026-12-04T12:00:00.000Z" })];
		host.appendChild(body);
		await body.updateComplete;
	});
	afterEach(() => document.body.replaceChildren());

	/** Waits for the cards the rail places a frame after the body mounts. */
	const placed = () =>
		vi.waitFor(() => {
			const chips = body.querySelectorAll(targetSelector(SHU_TARGETS["annotation-tag"]));
			if (chips.length === 0) throw new Error("the rail doesn't show a chip yet");
			return [...chips];
		});

	it("shows a chip of the concept of each tagging that holds, and recalls a tagging through the record's recall at the time of the press", async () => {
		const chips = await placed();
		expect(chips.map((chip) => chip.textContent?.replace(/\s+/g, " ").trim())).toEqual(["verified ✕"]);
		const pressed = new Date().toISOString();
		chips[0]?.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["annotation-tag-recall"]))?.click();
		await vi.waitFor(() => expect(followed).toHaveLength(1));
		expect(followed[0]).toEqual({ method: WAYPOINT_ENSURE_METHOD, params: outcome(RECALL, { id: "t-1", at: expect.any(String) }) });
		const { at } = WaypointCallSchema.parse(followed[0]?.params[WAYPOINT_OUTCOME_PARAM]).params;
		expect(String(at) >= pressed, "the recall states the time of its press").toBe(true);
	});

	it("offers the record's call on a selected passage, and calls it with the passage and the concept the reader writes", async () => {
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
		body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
		await body.updateComplete;
		const offered = body.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["annotation-passage-call"]));
		expect(offered?.textContent?.trim()).toBe("＋ Tag the passage");
		offered?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
		await body.updateComplete;
		const input = body.querySelector<HTMLInputElement>(targetSelector(SHU_TARGETS["annotation-compose-input"]));
		expect(input?.placeholder).toBe("concept…");
		if (input === null) throw new Error("the body doesn't offer the concept's input");
		input.value = "trail";
		input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
		await vi.waitFor(() => expect(followed).toHaveLength(1));
		expect(followed[0]).toEqual({ method: WAYPOINT_ENSURE_METHOD, params: outcome(TAG_PASSAGE, { label: EMAIL, id: "e1", concept: "trail", exact: "hiking" }) });
	});
});
