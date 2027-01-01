import { describe, expect, it, vi } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { VIEW } from "../domains/views.js";
import type { TSceneData } from "../derivations/scene-data.js";
import { VisibleModel } from "./visible-model.js";

const quad = (subject: string, predicate: string, object: string, namedGraph: string, objectType?: string): TQuad => ({
	accessLevel: Access.confidential,
	subject,
	predicate,
	object,
	namedGraph,
	objectType,
	timestamp: 1,
});
const quads = [quad("email-1", "sender", "person-1", "Email", "Principal"), quad("person-1", "name", "Vid", "Principal"), quad("lone-1", "name", "Lone", "Principal")];
const data = (prune: boolean): TSceneData => ({
	quads,
	clusters: [],
	hiddenGraphs: [],
	hiddenPredicates: [],
	prune,
	about: undefined,
	site: undefined,
	roleRels: [],
	groupRels: [],
	references: [],
	nodeNotes: new Map(),
	viewType: VIEW.force,
	options: { flatten: false, grouped: false, groupBy: "type", zBasis: "valid", labelAsZ: false },
	timeCursor: null,
});

const summarise = vi.fn(() => ({ records: [], effort: { ms: 0, records: [] } }));

describe("the visible model of a repaint", () => {
	it("states what its records state together once within a repaint, however often it is read", () => {
		const visible = new VisibleModel({ data: () => data(false), times: () => new Map(), summarise });
		expect(visible.summary).toBe(visible.summary);
		expect(summarise).toHaveBeenCalledExactlyOnceWith(visible.model);
		visible.invalidate();
		void visible.summary;
		expect(summarise).toHaveBeenCalledTimes(2);
	});

	it("is built once until the next repaint invalidates it, with the nodes prune took out", () => {
		const read = vi.fn(() => data(true));
		const visible = new VisibleModel({ data: read, times: () => new Map([["email-1", { ms: 5 }]]), summarise });
		const first = visible.model;
		expect(visible.model, "the same model within a repaint").toBe(first);
		expect(read).toHaveBeenCalledTimes(1);
		expect(visible.pruned).toBeGreaterThan(0);
		visible.invalidate();
		expect(visible.model, "a new model after the repaint").not.toBe(first);
		expect(read).toHaveBeenCalledTimes(2);
	});

	it("projects the model's nodes with their recorded time, as one array within a repaint", () => {
		const visible = new VisibleModel({ data: () => data(false), times: () => new Map([["email-1", { ms: 5 }]]), summarise });
		const nodes = visible.intervalNodes;
		expect(visible.intervalNodes).toBe(nodes);
		expect(nodes.find((n) => n.id === "email-1")?.__t).toBe(5);
		expect(nodes.find((n) => n.id === "lone-1")?.__t).toBeUndefined();
	});
});
