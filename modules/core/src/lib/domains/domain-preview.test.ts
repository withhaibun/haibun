import { describe, expect, it } from "vitest";
import * as z from "zod";
import { DomainUiSchema, UNINSPECTED_VIEW_SAID, type TDomainUi } from "./domain-preview.js";
import { invalidPresentationRefusal, registerDomains } from "./domains.js";
import { declareDomain } from "./declared-at.js";
import { getDefaultWorld } from "../test/lib.js";

describe("a domain's presentation", () => {
	it("takes a view that states what it inspects, a part mounted in a slot, and a presentation without a component", () => {
		expect(DomainUiSchema.safeParse({ component: "shu-monitor-column", summary: "Monitor", inspects: "Actuality's steps as they happen" }).success).toBe(true);
		expect(DomainUiSchema.safeParse({ component: "spopg-change-requests", slot: "permissions" }).success).toBe(true);
		expect(DomainUiSchema.safeParse({ summary: "Snapshot of feature variables" }).success).toBe(true);
	});

	it("refuses a view that doesn't state what it inspects", () => {
		expect(DomainUiSchema.safeParse({ component: "shu-monitor-column", summary: "Monitor" }).success).toBe(false);
		expect(DomainUiSchema.safeParse({ component: "shu-monitor-column", inspects: "" }).success).toBe(false);
	});

	it("is refused at registration where a view doesn't state what it inspects", () => {
		const world = getDefaultWorld();
		const uninspected = { component: "shu-monitor-column", summary: "Monitor" } as unknown as TDomainUi;
		expect(() => registerDomains(world, [[declareDomain({ selectors: ["monitor"], schema: z.object({}), description: "a monitor", ui: uninspected })]])).toThrow(
			invalidPresentationRefusal("monitor", UNINSPECTED_VIEW_SAID),
		);
	});
});
