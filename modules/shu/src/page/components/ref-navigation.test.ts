// @vitest-environment jsdom
/**
 * A reference is a link in the plain HTML sense, an anchor with a real href, so the browser gives it focus, a new
 * tab, a copyable address, and a status-bar preview. The href addresses the ONE thing referred to, not the reader's
 * trail of columns.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { StepMethodSchema, stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { desiredPaneFor, followPaneLink, followPointedLinks, linksNaming, refHref } from "./ref-navigation.js";
import { pointedRecord } from "../controllers/page-cell-controller.js";
import { deepLinkOf } from "../controllers/pane-controller.js";
import { refOf } from "../derivations/markdown.js";
import { entryHref } from "../derivations/node-links.js";
import { hashWithColumns } from "../derivations/address.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { readActualityFeature } from "../client-cache/controllers/device-controller.js";
import { SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { addsToSelection, type DesiredPane, paneHref } from "../derivations/pane-kinds.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { stubViews } from "../../test/pane-strip.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { GRAPH_PARAM } from "../domains/route.js";

const S = stepMethodName("S", "s");

/** An element that opens the pane at `address` on a press and isn't a link, as a table's row is. */
const openerOf = (address: string): HTMLElement => {
	const opener = document.createElement("div");
	opener.setAttribute(SHU_ATTR.OPENS, address);
	return opener;
};

describe("refHref", () => {
	it("addresses one column view, not the reader's trail of columns", () => {
		const href = refHref({ kind: REF_DENOTES.type, target: { domain: "Principal" } });
		expect(href).toBe("#?col=type%3APrincipal");
		expect(href?.match(/col=/g)).toHaveLength(1);
	});

	it("addresses an individual, and a step as its record in the actuality feature the page reads (CA4D9)", () => {
		expect(refHref({ kind: REF_DENOTES.individual, target: { persistedAs: "Person", id: "ada@test.com" } })).toContain("col=");
		declareSpec({ types: ["SeqPath"], ui: { SeqPath: { component: SHU_TAG.STEP_DETAIL } } });
		readActualityFeature(undefined);
		expect(desiredPaneFor({ kind: "seqPath", target: { seqPath: [0, 1, 2] } }), "a step's path doesn't name a record before the page reads an actuality feature").toBeNull();
		readActualityFeature("1790000000000-1");
		expect(desiredPaneFor({ kind: "seqPath", target: { seqPath: [0, 1, 2] } })).toEqual({ paneType: "entity", persistedAs: "SeqPath", id: "1790000000000-1.0.1.2" });
		readActualityFeature(undefined);
	});

	it("addresses exactly the pane a click opens: one reading of (kind, target) serves both, so they cannot drift", () => {
		expect(desiredPaneFor({ kind: REF_DENOTES.type, target: { domain: "Principal" } })).toEqual({ paneType: "type", persistedAs: "Principal" });
		expect(desiredPaneFor({ kind: REF_DENOTES.individual, target: { persistedAs: "Person", id: "ada@test.com" } })).toEqual({
			paneType: "entity",
			persistedAs: "Person",
			id: "ada@test.com",
		});
		expect(desiredPaneFor({ kind: "step", target: { method: StepMethodSchema.parse(S) } })).toEqual({ paneType: "step", method: S });
	});

	it("reads a reference that arrives as data only where its target is what its kind names, rather than a link that doesn't open a pane", () => {
		expect(refOf("step", { stepperName: "S", stepName: "s" }), "a step is named by its method").toBeUndefined();
		expect(refOf("step", { method: "not a method" }), "in a method's grammar").toBeUndefined();
		expect(refOf(REF_DENOTES.type, {})).toBeUndefined();
		expect(refOf("nothing", { domain: "Principal" }), "a kind that isn't a reference's").toBeUndefined();
		expect(refOf(REF_DENOTES.type, { domain: "Principal" })).toEqual({ kind: REF_DENOTES.type, target: { domain: "Principal" } });
	});
});

describe("a link to a pane", () => {
	const PASSAGE: DesiredPane = { paneType: "entity", persistedAs: "Document", id: "spec-1", selector: { exact: "holder binding, checked", prefix: "the-", suffix: "-then" } };
	const PANES: DesiredPane[] = [
		PASSAGE,
		{ paneType: "type", persistedAs: "Principal" },
		{ paneType: "filter-eq", persistedAs: "Email", predicate: "from", value: "a@test.com" },
		{ paneType: "filter-incoming", persistedAs: "Email", subject: "m-1" },
		{ paneType: "thread", persistedAs: "Email", subject: "m-1" },
		{ paneType: "entity", persistedAs: "SeqPath", id: "1790000000000-1.0.1.2" },
		{ paneType: "step", method: stepMethodName("GraphStepper", "graphQuery") },
		{ paneType: "action", action: ActionSchema.parse(`Read:${Access.confidential}`) },
	];

	it("reads back as the pane it addresses, an individual's passage included", () => {
		for (const pane of PANES) expect(deepLinkOf(paneHref(pane))).toEqual({ pane, route: {} });
	});

	it("carries the view state a link opens its pane with", () => {
		stubViews(SHU_TAG.UNIFICATION);
		expect(deepLinkOf(hashWithColumns([SHU_TAG.UNIFICATION], { scene: "proof" }))).toEqual({
			pane: { paneType: "component", tag: SHU_TAG.UNIFICATION, label: SHU_TAG.UNIFICATION },
			route: { scene: "proof" },
		});
	});

	it("is only an address of one column; any other href is the browser's to follow", () => {
		expect(deepLinkOf(hashWithColumns(["type:A", "type:B"]))).toBeNull();
		expect(deepLinkOf(`${paneHref(itemAt(PANES, 1))}&active=type%3APrincipal`)).toBeNull();
		expect(deepLinkOf("https://example.com/#?col=type%3AA")).toBeNull();
		expect(deepLinkOf("#section-2")).toBeNull();
	});

	describe("pointed at", () => {
		const ends: Array<() => void> = [];
		afterEach(() => {
			for (const end of ends.splice(0)) end();
			pointedRecord.set(null);
		});
		const RECORD = refHref({ kind: REF_DENOTES.individual, target: { persistedAs: "Email", id: "m-1" } }) ?? "";
		const TYPE = refHref({ kind: REF_DENOTES.type, target: { domain: "Email" } }) ?? "";

		it.each([
			["a record", RECORD, { id: "m-1", type: "Email" }],
			["the records that link to a record", paneHref({ paneType: "filter-incoming", persistedAs: "Email", subject: "m-1" }), { id: "m-1", type: "Email" }],
			["a record's thread", paneHref({ paneType: "thread", persistedAs: "Email", subject: "m-1" }), { id: "m-1", type: "Email" }],
			["a type", TYPE, { id: "Email" }],
			["a criterion of a record", entryHref("Email:m-1"), { id: "m-1", type: "Email" }],
			["a goal", entryHref("a-domain"), null],
			["a step", refHref({ kind: "step", target: { method: stepMethodName("GraphStepper", "query") } }) ?? "", null],
			["another site", "https://example.com/", null],
			["a part of a text", "#section-2", null],
		])("states what a link, a row or a card that opens %s names, by the pointer and by the focus, and nothing once the reader leaves it", (_, href, named) => {
			for (const opener of [Object.assign(document.createElement("a"), { href }), openerOf(href)]) statesWhatIsPointedAt(opener, named);
		});

		it("reads a link in a row before the row, and the row where the link names nothing a graph draws", () => {
			const page = document.body.appendChild(document.createElement("div"));
			ends.push(followPointedLinks(page));
			const row = page.appendChild(openerOf(RECORD));
			for (const [href, named] of [
				[TYPE, { id: "Email" }],
				["https://example.com/", { id: "m-1", type: "Email" }],
			] as const) {
				row.appendChild(Object.assign(document.createElement("a"), { href })).dispatchEvent(new Event("pointermove", { bubbles: true, composed: true }));
				expect(pointedRecord.get(), href).toEqual(named);
			}
		});

		const statesWhatIsPointedAt = (link: HTMLElement, named: unknown): void => {
			const page = document.body.appendChild(document.createElement("div"));
			ends.push(followPointedLinks(page));
			const view = page.appendChild(document.createElement("div"));
			view.attachShadow({ mode: "open" }).append(link);
			const sent = (from: Element, type: string) => from.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
			for (const type of ["pointermove", "focusin"]) {
				sent(link, type);
				expect(pointedRecord.get(), type).toEqual(named);
				sent(view, type);
				expect(pointedRecord.get(), `${type} beside it`).toBeNull();
			}
			sent(link, "pointermove");
			page.dispatchEvent(new Event("pointerleave"));
			expect(pointedRecord.get(), "the pointer left the page").toBeNull();
		};
	});

	it("names the links to a record by the rule that reads what a link names, whatever part or state the address adds", () => {
		const naming = (persistedAs: string, id: string): string[] => {
			const pane = { paneType: "entity", persistedAs, id } as const;
			return [
				paneHref(pane),
				paneHref({ ...pane, selector: { exact: "quoted text" } }),
				paneHref(pane, { [GRAPH_PARAM.QUERIES]: [`${persistedAs}:a`] }),
				entryHref(`${persistedAs}:${id}`),
				paneHref({ paneType: "filter-incoming", persistedAs, subject: id }),
				paneHref({ paneType: "thread", persistedAs, subject: id }),
			];
		};
		const records = [
			["Email", "m-1"],
			["Email", "m-10"],
			["Issue", "m-1"],
			["Email", 'a "b" \\ & c#d:e'],
		] as const;
		const hrefs = [
			...records.flatMap(([type, id]) => naming(type, id)),
			...["Email", "m-1"].map((domain) => refHref({ kind: REF_DENOTES.type, target: { domain } }) ?? ""),
			"#section-2",
			"https://example.com/",
		];
		const links = hrefs.flatMap((href) => [Object.assign(document.createElement("a"), { href }), openerOf(href)]);
		const addressOf = (opener: HTMLElement) => opener.getAttribute("href") ?? opener.getAttribute(SHU_ATTR.OPENS);
		const named = (link: HTMLElement) => {
			const end = followPointedLinks(link);
			link.dispatchEvent(new Event("pointermove", { bubbles: true, composed: true }));
			const at = pointedRecord.get();
			end();
			return at;
		};
		for (const [type, id] of records) {
			const expected = links.filter((link) => {
				const at = named(link);
				return at?.id === id && (at.type === undefined || at.type === type);
			});
			expect(expected.length, id).toBeGreaterThanOrEqual(8);
			expect(links.filter((link) => link.matches(linksNaming({ id, type }).join(", "))).map(addressOf), id).toEqual(expected.map(addressOf));
		}
	});

	describe("clicked", () => {
		afterEach(() => {
			document.removeEventListener("click", followPaneLink, { capture: true });
			vi.restoreAllMocks();
		});

		/** A link inside a view's shadow root, as a column renders one, with the page following links. */
		const linkIn = (href: string) => {
			document.addEventListener("click", followPaneLink, { capture: true });
			const view = document.body.appendChild(document.createElement("div"));
			const anchor = view.attachShadow({ mode: "open" }).appendChild(document.createElement("a"));
			anchor.href = href;
			const heard = vi.fn();
			view.addEventListener("click", heard);
			anchor.addEventListener("click", heard);
			return { anchor, heard, opened: followPaneRequests() };
		};

		it("opens the pane it addresses beside the one it was clicked in, and a listener under the page doesn't take the click", () => {
			const { anchor, heard, opened } = linkIn(refHref({ kind: REF_DENOTES.individual, target: { persistedAs: "Email", id: "m-1" } }) ?? "");
			const click = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true });
			anchor.dispatchEvent(click);
			expect(opened.requested).toEqual([{ paneType: "entity", persistedAs: "Email", id: "m-1" }]);
			expect(addsToSelection(click), "a plain click replaces the panes after the one it was made in").toBe(false);
			expect(click.defaultPrevented, "the page's address is not replaced").toBe(true);
			expect(heard).not.toHaveBeenCalled();
			opened.stop();
		});

		it("adds the pane beside the others when a modifier is held", () => {
			const { anchor, opened } = linkIn(paneHref(itemAt(PANES, 1)));
			const click = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true });
			anchor.dispatchEvent(click);
			expect(opened.requested).toEqual([itemAt(PANES, 1)]);
			expect(addsToSelection(click)).toBe(true);
			opened.stop();
		});

		it("leaves a link to anything else to the browser", () => {
			const { anchor, heard, opened } = linkIn("https://example.com/");
			const click = new MouseEvent("click", { bubbles: true, composed: true, cancelable: true });
			anchor.dispatchEvent(click);
			expect(opened.requested).toEqual([]);
			opened.stop();
			expect(click.defaultPrevented).toBe(false);
			expect(heard).toHaveBeenCalled();
		});
	});
});
