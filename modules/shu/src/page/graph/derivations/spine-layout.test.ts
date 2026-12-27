import { describe, expect, it } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { DEFAULT_SPINE_RELATIONS, SPINE_EDGE_ROLE, spineLayout, spineLinkCurvature, spineLinkWidth, spineRelationsFrom } from "./spine-layout.js";
import { linkKey } from "./model-hash.js";
import type { TIntervalEdge, TIntervalNode } from "./interval-model.js";

const SEQ_TYPE = "SeqPath";
const LOG_TYPE = "LogMessage";
const FACT_TYPE = "Fact";
const PRINCIPAL_TYPE = "Principal";
const NOTE_TYPE = "Note";
const PART_OF = LinkRelations.PART_OF.rel;
const PRECEDED_BY = LinkRelations.PRECEDED_BY.rel;
const WAS_GENERATED_BY = LinkRelations.WAS_GENERATED_BY.rel;
const IN_REPLY_TO = LinkRelations.IN_REPLY_TO.rel;
const PERFORMED_BY = LinkRelations.PERFORMED_BY.rel;

const node = (id: string, type: string, t: number): TIntervalNode => ({ id, type, displayLabel: id, __t: t });

describe("spineLayout: sequential actuality & branching filaments", () => {
	it("places actuality -> features -> scenarios -> steps in chronological trace order along the central trunk and radiates substeps & attachments bilaterally", () => {
		const nodes: TIntervalNode[] = [
			node("act", SEQ_TYPE, 1),
			node("feat-1", SEQ_TYPE, 2),
			node("scen-1", SEQ_TYPE, 3),
			node("step-1", SEQ_TYPE, 4),
			node("step-2", SEQ_TYPE, 5),
			node("sub-1a", SEQ_TYPE, 6),
			node("sub-1b", SEQ_TYPE, 7),
			node("log-1", LOG_TYPE, 8),
			node("fact-2", FACT_TYPE, 9),
			node("feat-2", SEQ_TYPE, 10),
			node("scen-2", SEQ_TYPE, 11),
			node("step-3", SEQ_TYPE, 12),
			node("log-3", LOG_TYPE, 13),
		];
		const edges: TIntervalEdge[] = [
			{ from: "feat-1", to: "act", predicate: PART_OF },
			{ from: "feat-2", to: "act", predicate: PART_OF },
			{ from: "feat-2", to: "feat-1", predicate: PRECEDED_BY },
			{ from: "scen-1", to: "feat-1", predicate: PART_OF },
			{ from: "step-1", to: "scen-1", predicate: PART_OF },
			{ from: "step-2", to: "scen-1", predicate: PART_OF },
			{ from: "step-2", to: "step-1", predicate: PRECEDED_BY },
			{ from: "sub-1a", to: "step-1", predicate: PART_OF },
			{ from: "sub-1b", to: "sub-1a", predicate: PART_OF },
			{ from: "log-1", to: "step-1", predicate: PART_OF },
			{ from: "fact-2", to: "step-2", predicate: WAS_GENERATED_BY },
			{ from: "scen-2", to: "feat-2", predicate: PART_OF },
			{ from: "step-3", to: "scen-2", predicate: PART_OF },
			{ from: "log-3", to: "step-3", predicate: PART_OF },
		];

		const model = spineLayout(nodes, edges, DEFAULT_SPINE_RELATIONS);
		expect(model.trunkIds).toEqual(["act", "feat-1", "scen-1", "step-1", "step-2", "feat-2", "scen-2", "step-3"]);

		for (let i = 1; i < model.trunkIds.length; i++) {
			const prev = valueAt(model.positions, itemAt(model.trunkIds, i - 1), "prev trunk position");
			const curr = valueAt(model.positions, itemAt(model.trunkIds, i), "curr trunk position");
			expect(curr.y, `${itemAt(model.trunkIds, i)} descends below ${itemAt(model.trunkIds, i - 1)}`).toBeLessThan(prev.y);
		}

		expect(model.branchSides.has("sub-1a")).toBe(true);
		expect(model.branchSides.get("sub-1b")).toBe(model.branchSides.get("sub-1a"));
		const usedSides = new Set(model.branchSides.values());
		expect(usedSides).toEqual(new Set([-1, 1]));

		for (const n of nodes) expect(model.positions.has(n.id), `places ${n.id}`).toBe(true);
		expect(model.edgeRoles.get(linkKey({ source: "step-2", target: "step-1", predicate: PRECEDED_BY }))?.role).toBe(SPINE_EDGE_ROLE.trunk);
		expect(model.edgeRoles.get(linkKey({ source: "sub-1a", target: "step-1", predicate: PART_OF }))?.role).toBe(SPINE_EDGE_ROLE.branch);
		expect(model.edgeRoles.get(linkKey({ source: "fact-2", target: "step-2", predicate: WAS_GENERATED_BY }))?.role).toBe(SPINE_EDGE_ROLE.branch);
	});

	it("keeps a flat precededBy chain tightly on the central trunk without component gaps", () => {
		const nodes = [0, 1, 2, 3].map((i) => node(`s-${i}`, SEQ_TYPE, i));
		const edges: TIntervalEdge[] = [
			{ from: "s-1", to: "s-0", predicate: PRECEDED_BY },
			{ from: "s-2", to: "s-1", predicate: PRECEDED_BY },
			{ from: "s-3", to: "s-2", predicate: PRECEDED_BY },
		];
		const model = spineLayout(nodes, edges, DEFAULT_SPINE_RELATIONS);
		expect(model.trunkIds).toEqual(["s-0", "s-1", "s-2", "s-3"]);
		const ys = model.trunkIds.map((id) => valueAt(model.positions, id, "flat trunk y").y);
		const d01 = itemAt(ys, 0) - itemAt(ys, 1);
		const d12 = itemAt(ys, 1) - itemAt(ys, 2);
		expect(d01).toBeCloseTo(d12);
	});
});

describe("spineLayout: non-actuality trees, cycles, anchors, and link styling", () => {
	it("extracts the heaviest thread as the spine without order predicates", () => {
		const nodes = [node("root", NOTE_TYPE, 1), node("light", NOTE_TYPE, 2), node("heavy", NOTE_TYPE, 3), node("leaf-a", NOTE_TYPE, 4), node("leaf-b", NOTE_TYPE, 5)];
		const edges: TIntervalEdge[] = [
			{ from: "light", to: "root", predicate: IN_REPLY_TO },
			{ from: "heavy", to: "root", predicate: IN_REPLY_TO },
			{ from: "leaf-a", to: "heavy", predicate: IN_REPLY_TO },
			{ from: "leaf-b", to: "heavy", predicate: IN_REPLY_TO },
		];
		const model = spineLayout(nodes, edges, DEFAULT_SPINE_RELATIONS);
		expect(model.trunkIds).toEqual(["root", "heavy", "leaf-a"]);
		expect(model.branchSides.has("light")).toBe(true);
		expect(model.branchSides.has("leaf-b")).toBe(true);
	});

	it("breaks containment cycles, ignores self-loops & missing targets, and marks non-tree edges as cross", () => {
		const nodes = [node("a", NOTE_TYPE, 1), node("b", NOTE_TYPE, 2), node("c", NOTE_TYPE, 3)];
		const edges: TIntervalEdge[] = [
			{ from: "a", to: "a", predicate: PART_OF },
			{ from: "b", to: "missing", predicate: PART_OF },
			{ from: "b", to: "a", predicate: PART_OF },
			{ from: "c", to: "b", predicate: PART_OF },
			{ from: "a", to: "c", predicate: PART_OF },
		];
		const model = spineLayout(nodes, edges, DEFAULT_SPINE_RELATIONS);
		expect(model.positions.size).toBe(3);
		expect(model.trunkIds.length).toBeGreaterThanOrEqual(2);
		const backRole = model.edgeRoles.get(linkKey({ source: "a", target: "c", predicate: PART_OF }))?.role;
		expect([SPINE_EDGE_ROLE.cross, SPINE_EDGE_ROLE.trunk]).toContain(backRole);
	});

	it("places cross-edge anchors and isolated nodes cleanly outside the branch envelope", () => {
		const nodes = [node("s-0", SEQ_TYPE, 1), node("s-1", SEQ_TYPE, 2), node("b-0", LOG_TYPE, 3), node("alice", PRINCIPAL_TYPE, 4), node("orphan", NOTE_TYPE, 5)];
		const edges: TIntervalEdge[] = [
			{ from: "s-1", to: "s-0", predicate: PRECEDED_BY },
			{ from: "b-0", to: "s-0", predicate: PART_OF },
			{ from: "s-0", to: "alice", predicate: PERFORMED_BY },
		];
		const model = spineLayout(nodes, edges, DEFAULT_SPINE_RELATIONS);
		const branchX = Math.abs(valueAt(model.positions, "b-0", "branch x").x);
		const anchorX = Math.abs(valueAt(model.positions, "alice", "anchor x").x);
		const isoX = Math.abs(valueAt(model.positions, "orphan", "isolated x").x);
		expect(anchorX).toBeGreaterThan(branchX);
		expect(isoX).toBeGreaterThan(branchX);
		expect(model.edgeRoles.get(linkKey({ source: "s-0", target: "alice", predicate: PERFORMED_BY }))?.role).toBe(SPINE_EDGE_ROLE.cross);
	});

	it("scales link width and curvature monotonically across trunk, branch, and cross roles and merges catalog sub-properties", () => {
		const rels = spineRelationsFrom({ narrate: "inReplyTo", customPart: "isPartOf", nextStep: "precededBy" });
		expect(rels.attachmentPredicates.has("narrate")).toBe(true);
		expect(rels.containmentPredicates.has("customPart")).toBe(true);
		expect(rels.orderPredicates.has("nextStep")).toBe(true);

		const trunkW = spineLinkWidth({ role: SPINE_EDGE_ROLE.trunk, mass: 2 });
		const heavyBranchW = spineLinkWidth({ role: SPINE_EDGE_ROLE.branch, mass: 15 });
		const lightBranchW = spineLinkWidth({ role: SPINE_EDGE_ROLE.branch, mass: 1 });
		const crossW = spineLinkWidth({ role: SPINE_EDGE_ROLE.cross, mass: 1 });
		expect(trunkW).toBeGreaterThan(heavyBranchW);
		expect(heavyBranchW).toBeGreaterThan(lightBranchW);
		expect(lightBranchW).toBeGreaterThan(crossW);

		expect(spineLinkCurvature({ role: SPINE_EDGE_ROLE.trunk, mass: 1 })).toBeLessThan(spineLinkCurvature({ role: SPINE_EDGE_ROLE.branch, mass: 1 }));
		expect(spineLinkCurvature({ role: SPINE_EDGE_ROLE.branch, mass: 1 })).toBeLessThan(spineLinkCurvature({ role: SPINE_EDGE_ROLE.cross, mass: 1 }));
	});

	it("reads each record and link as often in a large graph as in a small one, whether or not its records follow each other", () => {
		const readsPerRecord = (count: number, follows: boolean): number => {
			let reads = 0;
			const counted = <T extends object>(record: T): T =>
				new Proxy(record, {
					get: (held, key, self) => {
						reads++;
						return Reflect.get(held, key, self);
					},
				});
			const ids = Array.from({ length: count }, (_, i) => i);
			const nodes = ids.map((i) => counted(node(`r-${i}`, i % 5 === 4 ? PRINCIPAL_TYPE : NOTE_TYPE, count - i)));
			const edges = ids.slice(5).flatMap((i): TIntervalEdge[] => {
				if (i % 5 === 4) return [{ from: `r-${i - 1}`, to: `r-${i}`, predicate: PERFORMED_BY }];
				return i % 5 === 1
					? [{ from: `r-${i}`, to: `r-${i - 1}`, predicate: PART_OF }]
					: i % 5 === 0 && follows
						? [{ from: `r-${i}`, to: `r-${i - 5}`, predicate: PRECEDED_BY }]
						: [];
			});
			spineLayout(nodes, edges.map(counted), DEFAULT_SPINE_RELATIONS);
			return reads / count;
		};
		for (const follows of [false, true]) expect(readsPerRecord(4_000, follows)).toBeLessThan(2 * readsPerRecord(400, follows));
	});
});
