// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { affordanceAloneRefusal, parseAffordanceProduct } from "./affordances.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { DOMAIN_VIEW_LINK } from "../../domains/view-link.js";
import { SHU_TAG } from "../../domains/elements.js";

describe("parseAffordanceProduct", () => {
	it("returns kind:none for an empty product", () => {
		expect(parseAffordanceProduct(undefined)).toEqual({ kind: "none" });
		expect(parseAffordanceProduct({})).toEqual({ kind: "none" });
	});

	it("parses a component product, which names its pane in `_view`", () => {
		const product = { [HYPERMEDIA.TYPE]: "view", [HYPERMEDIA.SUMMARY]: "Graph view", [HYPERMEDIA.COMPONENT]: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, [HYPERMEDIA.VIEW]: "graph" };
		expect(parseAffordanceProduct(product)).toEqual({ kind: "open-component", view: "graph", component: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "Graph view", products: product });
	});

	it("opens the pane `_view` names, apart from the `id` the product's own data holds", () => {
		const product = { [HYPERMEDIA.COMPONENT]: SHU_TAG.ENTITY_COLUMN, [HYPERMEDIA.VIEW]: "Email", id: "email-42" };
		expect(parseAffordanceProduct(product)).toMatchObject({ kind: "open-component", view: "Email", component: SHU_TAG.ENTITY_COLUMN });
	});

	it("returns kind:none for a bare individual, since its type and id don't name a view to open", () => {
		// Every projected record holds a type and an id. Reading them as an instruction would open a column for every step
		// that returns a record, including each read a view makes to render itself.
		const product = { [HYPERMEDIA.TYPE]: "Email", id: "email-42", [HYPERMEDIA.SUMMARY]: "Inbox: Subject" };
		expect(parseAffordanceProduct(product)).toEqual({ kind: "none" });
	});

	it("refuses a product that states its component or its pane without the other", () => {
		expect(() => parseAffordanceProduct({ [HYPERMEDIA.COMPONENT]: SHU_TAG.POLYMORPHIC_GRAPH_VIEW })).toThrow(affordanceAloneRefusal(HYPERMEDIA.COMPONENT));
		expect(() => parseAffordanceProduct({ [HYPERMEDIA.VIEW]: "graph" })).toThrow(affordanceAloneRefusal(HYPERMEDIA.VIEW));
	});

	it("unwraps a `{ products: <affordance> }` envelope", () => {
		const inner = { [HYPERMEDIA.TYPE]: "view", [HYPERMEDIA.SUMMARY]: "Graph view", [HYPERMEDIA.COMPONENT]: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, [HYPERMEDIA.VIEW]: "graph" };
		const product = { products: inner };
		expect(parseAffordanceProduct(product)).toEqual({ kind: "open-component", view: "graph", component: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, label: "Graph view", products: inner });
	});
});

describe("the address a step returns for a view", () => {
	it("parses to the link the page follows, by the view it names", () => {
		const product = {
			[HYPERMEDIA.TYPE]: DOMAIN_VIEW_LINK,
			[HYPERMEDIA.SUMMARY]: DOMAIN_VIEW_LINK,
			[HYPERMEDIA.VIEW]: SHU_TAG.MONITOR_COLUMN,
			href: `#?col=${SHU_TAG.MONITOR_COLUMN}`,
		};
		expect(parseAffordanceProduct(product)).toEqual({ kind: "follow-link", view: SHU_TAG.MONITOR_COLUMN, href: product.href });
	});
});
