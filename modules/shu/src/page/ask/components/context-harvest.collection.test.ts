// @vitest-environment jsdom
/**
 * Spec: the members a page sends of a view that states many members. `ViewCollectionSchema` defines the block's shape.
 *
 * The page's bound on members limits the payload size. It doesn't limit what a model's window holds. The turn selects
 * what its window holds of the members that arrive. It states the members the window held out and the call that reads them.
 * A bounded block states the page terms. `partOf` names the view's address, since the page doesn't have an address of its
 * own. `totalItems` states the count the collection holds beside the members `items` carries. A block doesn't state a
 * `@type`, because a context payload isn't a resource persisted and served on an endpoint. The boundary that persists or
 * serves a resource states its type. A block that states `items` must conform to `ViewCollectionSchema`. The harvest
 * rejects a non-conformant summary with an error that names the view, and doesn't truncate the summary. The harvest
 * carries a view that doesn't state a collection unchanged. A graph view that states its nodes and edges under their own
 * names is such a view.
 */
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { describe, it, expect, beforeEach } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { HARVEST_MEMBERS, harvested, harvestChatViewLd, invalidSummaryRefusal, SUMMARY_MISMATCH_SAID } from "./context-harvest.js";
import { activePane } from "../../root.js";
import { SHU_TAG } from "../../../domains/elements.js";

type TView = HTMLElement & { summarizeForContext(): unknown | null };

/** A duck-typed view. The harvester checks for the method and not the class, since each bundle defines its own classes. */
const view = (tag: string, summary: unknown | null): TView => {
	const el = document.createElement(tag) as TView;
	el.summarizeForContext = () => summary;
	return el;
};

const collection = (count: number) => ({ "@id": "view:graph", totalItems: count, items: Array.from({ length: count }, (_, at) => ({ at })) });

describe("what a page sends of a view that states many members", () => {
	it("states the types and their counts alone of a view longer than a page carries, since a first part of its members reads as the whole", () => {
		const typesHeld = [{ type: "Email", held: HARVEST_MEMBERS + 50, drawn: HARVEST_MEMBERS + 50 }];
		expect(harvested(collection(HARVEST_MEMBERS + 50), HARVEST_MEMBERS, typesHeld)).toEqual({ "@id": "view:graph", totalItems: HARVEST_MEMBERS + 50, typesHeld });
		expect(harvested({ ...collection(3), totalItems: 40 }, HARVEST_MEMBERS, typesHeld), "nor a window of a longer list").toEqual({
			"@id": "view:graph",
			totalItems: 40,
			typesHeld,
		});
	});

	it("states the number of members the view holds as the count when the view doesn't state a count", () => {
		const unstated = { "@id": "view:many", items: Array.from({ length: HARVEST_MEMBERS + 1 }, (_, at) => ({ at })) };
		expect(harvested(unstated, HARVEST_MEMBERS).totalItems).toBe(HARVEST_MEMBERS + 1);
	});

	it("carries a view with its members when a page holds them all, and the types it shows", () => {
		const whole = collection(3);
		const typesHeld = [{ type: "Email", held: 3, drawn: 3 }];
		expect(harvested(whole, HARVEST_MEMBERS, typesHeld)).toEqual({ ...whole, typesHeld });
	});

	it("sends a view unchanged when it states two member sets under their own names", () => {
		// A 2D graph states its nodes and edges under their own names. Two member sets don't form a collection, so a page
		// sends the view in the shape the view states.
		const graph = {
			"@id": "view:graph-2d",
			name: "a graph of 300 nodes and 400 edges",
			nodeCount: 300,
			edgeCount: 400,
			nodes: Array.from({ length: 300 }, () => ({})),
			edges: Array.from({ length: 400 }, () => ({})),
		};
		expect(harvested(graph, HARVEST_MEMBERS)).toBe(graph);
	});

	it("carries a summary without members unchanged", () => {
		const stated = { "@id": "view:one", name: "a view of one thing" };
		expect(harvested(stated, HARVEST_MEMBERS)).toBe(stated);
	});

	it("rejects a block whose items don't conform to the schema", () => {
		const bad = { "@id": "view:bad", totalItems: "many", items: [{ at: 0 }] };
		expect(() => harvested(bad, HARVEST_MEMBERS)).toThrow();
	});
});

describe("the harvest rejects a non-conformant summary with an error that names the view", () => {
	beforeEach(() => {
		activePane.set(null);
	});

	/** A pane whose `label` is also its columnKey. The `activePane` signal holds a pane's columnKey, so a test marks the
	 *  pane active by `activePane.set(label)`. The harvester reads the active pane from that signal alone, as with the real strip. */
	const pane = (label: string, ...children: Element[]): HTMLElement => {
		const p = document.createElement(SHU_TAG.COLUMN_PANE);
		p.setAttribute("label", label);
		p.dataset.columnKey = label;
		for (const c of children) p.appendChild(c);
		return p;
	};

	it("names the view whose summary the schema rejects, and doesn't truncate the summary", () => {
		const strip = document.createElement(SHU_TAG.COLUMN_STRIP);
		strip.appendChild(pane("bad", view("shu-bad-view", { "@id": "view:bad", totalItems: "many", items: [{ at: 0 }] })));
		document.body.appendChild(strip);
		activePane.set("bad");
		expect(() => harvestChatViewLd(document, Access.confidential)).toThrow(
			expect.objectContaining({
				message: expect.stringContaining(invalidSummaryRefusal("shu-bad-view")),
				cause: expect.objectContaining({ message: expect.stringContaining(SUMMARY_MISMATCH_SAID) }),
			}),
		);
	});

	it("states how many records of each type a view of many shows, by the records the view states", () => {
		const count = HARVEST_MEMBERS + 10;
		const rows = Array.from({ length: count }, (_, at) => ({ "@type": at === 0 ? "Note" : "Email" }));
		const strip = document.createElement(SHU_TAG.COLUMN_STRIP);
		const shown = { of: { total: count, saturated: false }, rows: () => rows };
		strip.appendChild(pane("only", Object.assign(view(SHU_TAG.POLYMORPHIC_GRAPH_VIEW, collection(count)), { shownRecords: () => shown })));
		document.body.appendChild(strip);
		activePane.set("only");
		expect(itemAt(harvestChatViewLd(document, Access.confidential), 0)).toEqual({
			"@id": "view:graph",
			totalItems: count,
			typesHeld: [
				{ type: "Note", drawn: 1 },
				{ type: "Email", drawn: count - 1 },
			],
		});
	});
});
