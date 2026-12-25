import { describe, it, expect, beforeEach } from "vitest";
import { type TCatalogSpec, declareSpec } from "../../test/catalog-fixture.js";
import { SHU_TAG } from "../../domains/elements.js";
import { catalog } from "./catalog-controller.js";

const [ENTITY_COMPONENT, COLLECTION_COMPONENT] = [SHU_TAG.ENTITY_COLUMN, SHU_TAG.THREAD_COLUMN];

const META: TCatalogSpec = {
	types: [],
	idFields: {},
	rels: {},
	edgeRanges: {},
	queryable: {},
	validTimeFields: {},
	ui: { Unification: { component: SHU_TAG.UNIFICATION }, Pinned: { component: "shu-x" }, Slotted: { component: "shu-y", slot: "action-bar-chat" } },
};

describe("resolveUi", () => {
	beforeEach(() => declareSpec(META));

	it("prefers the product's stamped _component", () => {
		expect(catalog().resolveUi({ _component: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, _type: "Unification" }).component).toBe(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
	});

	it("falls back to the type's registered UI component", () => {
		expect(catalog().resolveUi({ _type: "Unification" }).component).toBe(SHU_TAG.UNIFICATION);
	});

	it("defaults a collection (carrying items) to the thread column", () => {
		expect(catalog().resolveUi({ _type: "Unknown", items: [{}] }).component).toBe(COLLECTION_COMPONENT);
	});

	it("defaults a single entity to the entity column", () => {
		expect(catalog().resolveUi({ _type: "Unknown" }).component).toBe(ENTITY_COMPONENT);
		expect(catalog().resolveUi({}).component).toBe(ENTITY_COMPONENT);
	});

	// A slotted panel shows a type, not one of its records: the change requests panel is in the permissions area
	// for every proposal there is. Rendering a record with it mounts a panel that doesn't have a record view's methods.
	it("does not render a record with the panel its type mounts in a slot", () => {
		expect(catalog().resolveUi({ _type: "Slotted" }).component).toBe(ENTITY_COMPONENT);
		expect(catalog().resolveUi({ _type: "Slotted", items: [{}] }).component).toBe(COLLECTION_COMPONENT);
	});

	it("still honours a stamped _component on a slotted type", () => {
		expect(catalog().resolveUi({ _component: "shu-y", _type: "Slotted" }).component).toBe("shu-y");
	});

	it("passes through the slot the type's UI declares", () => {
		expect(catalog().resolveUi({ _type: "Slotted" }).slot).toBe("action-bar-chat");
		expect(catalog().resolveUi({ _type: "Unification" }).slot).toBeUndefined();
	});
});
