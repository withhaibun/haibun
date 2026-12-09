import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { availablePaints } from "./paint-select.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";

const q = (subject: string, predicate: string, object: unknown): TQuad => ({ subject, predicate, object, namedGraph: "Task", timestamp: 1 }) as TQuad;
const idRel = (p: string): string => p;

describe("availablePaints", () => {
	it("offers the Gantt view-type when a node carries a start-time rel", () => {
		const paints = availablePaints([q("t1", LinkRelations.STARTED_AT_TIME.rel, "2026-01-01"), q("t1", "name", "Design")], idRel, new Map());
		expect(paints.map((p) => p.id)).toEqual(["gantt"]);
		expect(itemAt(paints, 0).label).toBe("Gantt");
	});

	it("doesn't offer paint view-types for data without their rels", () => {
		expect(availablePaints([q("x", "name", "y")], idRel, new Map())).toEqual([]);
	});
});
