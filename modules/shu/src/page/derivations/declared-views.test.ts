import { describe, expect, it } from "vitest";
import { SHU_TAG } from "../../domains/elements.js";
import { declaredViews } from "./declared-views.js";

describe("the views the domains declare", () => {
	it("lists each domain that names a component, by its declared title, else by its type where it is persisted, with what it inspects, and leaves out the picker that lists them", () => {
		const domains = {
			"graph-axioms": { description: "the axioms of a graph view", ui: { component: SHU_TAG.GRAPH_SOURCE, summary: "logic view", inspects: "the axioms behind a view" } },
			email: { description: "a message", persistedAs: "Email", ui: { component: "muskeg-email", inspects: "a message and its replies" } },
			text: { description: "free text" },
			[SHU_TAG.VIEWS_PICKER]: { description: "the views", ui: { component: SHU_TAG.VIEWS_PICKER, summary: "Views", inspects: "the views" } },
		};
		expect(declaredViews(domains, SHU_TAG.VIEWS_PICKER)).toEqual([
			{ title: "logic view", description: "the axioms behind a view", component: SHU_TAG.GRAPH_SOURCE },
			{ title: "Email", description: "a message and its replies", component: "muskeg-email" },
		]);
	});

	it("leaves out a component another view mounts in its slot, and one that presents a step's products without a title", () => {
		const domains = {
			"change-requests": { description: "requests", ui: { component: "spopg-change-requests", slot: "permissions", summary: "Change requests" } },
			derivation: { description: "a proof", ui: { component: SHU_TAG.GRAPH_SOURCE, inspects: "a proof" } },
		};
		expect(declaredViews(domains, SHU_TAG.VIEWS_PICKER)).toEqual([]);
	});
});
