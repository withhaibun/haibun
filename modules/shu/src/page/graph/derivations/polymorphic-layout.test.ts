/**
 * Where the nodes go, asserted without a browser.
 *
 * The graph library ran this simulation internally, so what the force views placed could only be read from a live
 * WebGL scene. Run here, the placing is an ordinary function over nodes and links: nodes spread apart, a linked pair
 * ends closer than an unlinked one, a pin holds, and the same input places the same way.
 */
import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { placeByForce } from "./polymorphic-layout.js";
import { type ForceContext, layoutInput, linkEndMissingRefusal, placeAt } from "./force-layout.js";
import type { FGLink, FGNode } from "../domains/graph-types.js";

const node = (id: string, at?: { x: number; y: number; z: number }): FGNode => ({ id, name: id, type: "Note", ...at });
/** Places the nodes as a page does, apart from the worker it does so in. */
const place = (nodes: FGNode[], links: FGLink[] = [], { damped = false, ...over }: Partial<ForceContext> & { damped?: boolean } = {}): void =>
	placeAt(nodes, placeByForce(layoutInput(nodes, links, { grouped: false, groupBy: "type", anchors: new Map(), lanePlacement: () => undefined, ...over }, damped)));
const gap = (a: FGNode, b: FGNode): number => Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0));

describe("where a layout puts the nodes", () => {
	it("gives every node a distinct x/y position, and doesn't write a node's z", () => {
		const nodes = ["a", "b", "c", "d"].map((id, i) => node(id, { x: 0, y: 0, z: i * 10 }));
		place(nodes);
		for (const n of nodes) expect([n.x, n.y].every((v) => typeof v === "number" && Number.isFinite(v))).toBe(true);
		for (const a of nodes) for (const b of nodes) if (a !== b) expect(gap(a, b)).toBeGreaterThan(0);
		// z is the time axis, data-owned: the placement must leave it EXACTLY as given, not merely keep the differences.
		// d3-force-3d's forceCenter recentred z by the cloud's mean even at numDimensions(2): a uniform shift the
		// relative check missed, so the camera framed a shifted cloud and the next merge's data z snapped it off frame.
		expect(nodes.map((n) => n.z)).toEqual([0, 10, 20, 30]);
	});

	it("leaves a pinned node where it is pinned, which is how a drag and a lane hold their nodes", () => {
		const held = { ...node("held"), fx: 120, fy: -40, x: 120, y: -40, z: 0 };
		const nodes = [held, node("a"), node("b")];
		place(nodes);
		expect([held.x, held.y]).toEqual([120, -40]);
	});

	it("holds each mark a calendar places on its own lane, however long the labels of the marks on the lanes beside it", () => {
		const rows = ["a", "b", "c"].map((id, i) => ({ ...node(id, { x: 0, y: -i * 2, z: 0 }), name: id.repeat(60) }));
		const lane = (id: string) => ({ y: -["a", "b", "c"].indexOf(id) * 2, z: 0 });
		place(rows, [], { lanePlacement: lane });
		for (const [i, n] of rows.entries()) expect(n.y).toBeCloseTo(-i * 2, 1);
	});

	it("holds each mark a calendar places on its lane, however far apart the marks its links join", () => {
		const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
		const lane = (id: string) => ({ y: -ids.indexOf(id) * 14, z: 0 });
		const rows = ids.map((id) => node(id, { x: 0, y: lane(id).y, z: 0 }));
		const links: FGLink[] = ids.slice(1).map((id) => ({ source: "t0", target: id, predicate: "requires" }));
		place(rows, links, { lanePlacement: lane });
		for (const n of rows) expect([n.x, n.y], n.id).toEqual([expect.closeTo(0, 1), expect.closeTo(lane(n.id).y, 1)]);
	});

	it("moves a damped placement's newcomers less than a full one, which is how a streamed clump stays readable", () => {
		const seeded = (): FGNode[] => ["a", "b", "c"].map((id, i) => node(id, { x: i * 4, y: 0, z: 0 }));
		const span = (nodes: FGNode[]): number => Math.max(...nodes.map((n) => Math.abs(n.x ?? 0)));
		const full = seeded();
		place(full);
		const damped = seeded();
		place(damped, [], { damped: true });
		expect(span(damped)).toBeLessThan(span(full));
	});

	it("holds the nodes the graph already placed where they are while a newcomer settles beside them, and would move them if they weren't pinned", () => {
		const drift = (pinned: boolean): number => {
			const nodes = Array.from({ length: 8 }, (_, i) => node(`n${i}`));
			const links = (more: [string, string][] = []): FGLink[] =>
				[["n0", "n1"], ["n1", "n2"], ["n2", "n3"], ["n0", "n4"], ...more].map(([source = "", target = ""]) => ({ source, target, predicate: "narrate" }));
			place(nodes, links());
			const before = nodes.map(({ x = 0, y = 0 }) => ({ x, y }));
			if (pinned) for (const n of nodes) [n.fx, n.fy] = [n.x, n.y];
			place([...nodes, node("new")], links([["n0", "new"]]), { damped: true });
			return Math.max(...nodes.map((n, i) => Math.hypot((n.x ?? 0) - itemAt(before, i).x, (n.y ?? 0) - itemAt(before, i).y)));
		};
		expect(drift(false)).toBeGreaterThan(1);
		expect(drift(true)).toBe(0);
	});

	it("settles a linked pair closer together than an unlinked one, which is the spring doing its work", () => {
		const [a, b, c, d] = [node("a"), node("b"), node("c"), node("d")];
		const nodes = [a, b, c, d];
		const links: FGLink[] = [{ source: "a", target: "b", predicate: "narrate" }];
		place(nodes, links);
		expect(gap(a, b)).toBeLessThan(gap(c, d));
	});

	it("resolves each link's endpoints to node references, which is what positions the drawn lines", () => {
		// The library's forces are removed, so a placement is the one resolver of link endpoints.
		const nodes = ["a", "b"].map((id) => node(id));
		const links: FGLink[] = [{ source: "a", target: "b", predicate: "narrate" }];
		place(nodes, links);
		expect(itemAt(links, 0).source).toBe(itemAt(nodes, 0));
		expect(itemAt(links, 0).target).toBe(itemAt(nodes, 1));
	});

	it("throws on a link naming a node that is not in the set, rather than drawing a line to a missing node", () => {
		const nodes = [node("a")];
		expect(() => place(nodes, [{ source: "a", target: "missing", predicate: "narrate" }])).toThrow(linkEndMissingRefusal("missing", "narrate"));
	});

	it("places the same graph the same way twice, so a repaint that didn't change the graph doesn't move a node", () => {
		const placed = (): string => {
			const nodes = ["a", "b", "c"].map((id) => node(id, { x: 0, y: 0, z: 0 }));
			place(nodes, [{ source: "a", target: "b", predicate: "narrate" }]);
			return nodes.map((n) => `${Math.round(n.x ?? 0)},${Math.round(n.y ?? 0)},${Math.round(n.z ?? 0)}`).join("|");
		};
		expect(placed()).toBe(placed());
	});
});
