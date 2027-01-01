import { easeInOutCubic } from "../domains/effects.js";
import { describe, it, expect } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import {
	groupKeyOf,
	containerLabelOf,
	groupTitles,
	groupRecords,
	ringAnchors,
	shelfPack,
	groupBounds,
	centredExtent,
	ENCLOSURE_FLAT,
	ENCLOSURE_MIN_THICK,
	UNATTRIBUTED_ROLE,
} from "./grouping.js";
import { isPlaced } from "../domains/graph-types.js";
import { Access, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { SITE_KEY, HYPERMEDIA_ROLE_KEY, HYPERMEDIA_ROLE_REL_KEY } from "../../../domains/graph-model.js";

describe("groupKeyOf", () => {
	it("keys a node by its type (the default axis)", () => {
		expect(groupKeyOf({ type: "Email" }, "type")).toBe("Email");
	});

	it("keys by HypermediaRole under the role axis", () => {
		expect(groupKeyOf({ type: "Record", properties: { [HYPERMEDIA_ROLE_KEY]: "did:web:maker" } }, "role")).toBe("did:web:maker");
	});

	it("buckets an unattributed node under the role axis", () => {
		expect(groupKeyOf({ type: "Email" }, "role")).toBe(UNATTRIBUTED_ROLE);
	});

	it("ignores a merged role under the type axis (stays byte-identical)", () => {
		expect(groupKeyOf({ type: "Email", properties: { [HYPERMEDIA_ROLE_KEY]: "did:web:x" } }, "type")).toBe("Email");
	});

	it("keys by the agent at ANY actor predicate: the axis string IS the predicate, and the code doesn't enumerate it", () => {
		const vc = { type: "Record", properties: { maker: "did:web:maker", keeper: "did:web:keeper" } };
		expect(groupKeyOf(vc, "maker")).toBe("did:web:maker"); // group by a SPECIFIC actor, not the winner
		expect(groupKeyOf(vc, "keeper")).toBe("did:web:keeper");
	});

	it("keys by the serving site (the federation stamp) without a code branch for it", () => {
		expect(groupKeyOf({ type: "Document", properties: { [SITE_KEY]: "did:site:remote.1" } }, SITE_KEY)).toBe("did:site:remote.1");
	});

	it("buckets a node without a value at the chosen axis as unattributed", () => {
		expect(groupKeyOf({ type: "Document", properties: {} }, SITE_KEY)).toBe(UNATTRIBUTED_ROLE);
	});
});

describe("containerLabelOf", () => {
	it("uses the type key directly under the type axis", () => {
		expect(containerLabelOf("Email", "type", new Map([["Email", "ignored"]]))).toBe("Email");
	});
	it("resolves the party's display label under the role axis", () => {
		expect(containerLabelOf("did:web:maker", "role", new Map([["did:web:maker", "Coastal Fisheries Authority"]]))).toBe("Coastal Fisheries Authority");
	});
	it("reads the key where the graph holds the agent without a label", () => {
		expect(containerLabelOf("did:web:x", "role", new Map())).toBe("did:web:x");
	});
});

describe("groupTitles", () => {
	const maker = { id: "did:web:maker", type: "Principal", name: "The Maker", properties: { [HYPERMEDIA_ROLE_REL_KEY]: "made" } };
	const keeper = { id: "did:web:keeper", type: "Principal", name: "The Keeper" };
	const record = { id: "r1", type: "Record", name: "a record", properties: { [HYPERMEDIA_ROLE_KEY]: maker.id } };
	const nouns = (rel: unknown): string | undefined => (rel === "made" ? "Maker" : undefined);

	it("titles a box by the type under the type axis", () => {
		const titles = groupTitles([record, maker], "type", nouns, new Map());
		expect([...titles]).toEqual([
			["Record", "Record"],
			["Principal", "Principal"],
		]);
	});

	it("titles a party's box by its role and its name under the role axis, by its type where its role lacks a noun", () => {
		const keepers = { ...record, id: "r2", properties: { [HYPERMEDIA_ROLE_KEY]: keeper.id } };
		const titles = groupTitles([record, keepers, maker, keeper], "role", nouns, new Map());
		expect(titles.get(maker.id)).toBe("Maker, The Maker");
		expect(titles.get(keeper.id)).toBe("Principal, The Keeper");
	});
});

describe("the group of a record the view doesn't draw", () => {
	const task = (id: string, properties: Record<string, unknown>) => ({ id, type: "Action", properties });
	const edge = (subject: string, predicate: string, object: string, objectType: string, timestamp = 1) =>
		({ subject, predicate, object, objectType, namedGraph: "Action", timestamp, accessLevel: Access.confidential }) as TQuad;
	const WORKER = "did:key:zWorker";

	it("is titled by the name read of its record, under an edge's axis and under the role axis", () => {
		const named = new Map([[WORKER, "local/1"]]);
		expect(groupTitles([task("t1", { agent: WORKER })], "agent", () => undefined, named).get(WORKER)).toBe("local/1");
		expect(groupTitles([task("t1", { [HYPERMEDIA_ROLE_KEY]: WORKER })], "role", () => undefined, named).get(WORKER)).toBe("local/1");
	});

	it("names the record its edge reaches, typed as the edge states, with the latest time a quad of that record was stated", () => {
		const nodes = [task("t1", { agent: WORKER }), task("t2", {})];
		const quads = [edge("t1", "agent", WORKER, "Agent"), { ...edge(WORKER, "name", "local/1", "", 7), objectType: undefined, namedGraph: "Agent" }];
		expect(groupRecords(nodes, quads, "agent", [])).toEqual([{ label: "Agent", id: WORKER, stated: 7 }]);
	});

	it("names no record the view draws, none under the type axis, and under the role axis the records the role edges reach", () => {
		const drawn = [task("t1", { agent: "t2", [HYPERMEDIA_ROLE_KEY]: WORKER }), task("t2", {})];
		const quads = [edge("t1", "agent", "t2", "Action"), edge("t1", "made", WORKER, "Agent")];
		expect(groupRecords(drawn, quads, "agent", [])).toEqual([]);
		expect(groupRecords(drawn, quads, "type", [])).toEqual([]);
		expect(groupRecords(drawn, quads, "role", ["made"])).toEqual([{ label: "Agent", id: WORKER, stated: 0 }]);
	});

	it("names each site's principal under the site axis", () => {
		expect(groupRecords([task("t1", { [SITE_KEY]: "did:site:a" })], [], SITE_KEY, [])).toEqual([{ label: PRINCIPAL_LABEL, id: "did:site:a", stated: 0 }]);
	});
});

describe("ringAnchors", () => {
	it("returns an empty map for an empty group list", () => {
		expect(ringAnchors([], 50).size).toBe(0);
	});

	it("places a single group at the origin (a single group doesn't need separation)", () => {
		expect(ringAnchors(["A"], 50).get("A")).toEqual({ x: 0, y: 0 });
	});

	it("spreads N groups evenly on a circle of the given radius", () => {
		const a = ringAnchors(["A", "B", "C", "D"], 50);
		expect(a.size).toBe(4);
		for (const pt of a.values()) expect(Math.hypot(pt.x, pt.y)).toBeCloseTo(50, 6);
		expect(a.get("A")).toMatchObject({ x: expect.closeTo(50, 6), y: expect.closeTo(0, 6) });
		expect(a.get("C")).toMatchObject({ x: expect.closeTo(-50, 6), y: expect.closeTo(0, 6) });
	});

	it("preserves the given key order (caller sorts for stability)", () => {
		expect([...ringAnchors(["X", "Y"], 10).keys()]).toEqual(["X", "Y"]);
	});
});

describe("shelfPack, compact rectangle packing on real {w,h} (without isotropic blow-up)", () => {
	const GAP = 80;
	// A mix of tall-thin, square, tiny, and C: one VERY WIDE, SHORT container (the long-base64-id case).
	const sizes = new Map([
		["A", { w: 40, h: 40 }],
		["B", { w: 30, h: 90 }],
		["C", { w: 300, h: 14 }],
		["D", { w: 50, h: 50 }],
		["E", { w: 20, h: 20 }],
	]);
	const keys = [...sizes.keys()];
	const pack = shelfPack(sizes, GAP);
	const box = (k: string) => {
		const c = pack.get(k);
		const s = sizes.get(k);
		if (!c || !s) throw new Error(`missing ${k}`);
		return { minX: c.x - s.w / 2, maxX: c.x + s.w / 2, minY: c.y - s.h / 2, maxY: c.y + s.h / 2 };
	};
	const boxes = () => keys.map((k) => box(k));
	const span = (sel: (b: ReturnType<typeof box>) => number, lo: boolean) => (lo ? Math.min(...boxes().map(sel)) : Math.max(...boxes().map(sel)));

	it("an empty map packs to an empty map; a single container is placed at the origin", () => {
		expect(shelfPack(new Map(), GAP).size).toBe(0);
		expect(shelfPack(new Map([["only", { w: 100, h: 20 }]]), GAP).get("only")).toEqual({ x: 0, y: 0 });
	});

	it("every pair of containers is AABB-disjoint with at least GAP clear on the separating axis", () => {
		for (let i = 0; i < keys.length; i++)
			for (let j = i + 1; j < keys.length; j++) {
				const a = box(itemAt(keys, i));
				const b = box(itemAt(keys, j));
				const gapX = Math.max(b.minX - a.maxX, a.minX - b.maxX);
				const gapY = Math.max(b.minY - a.maxY, a.minY - b.maxY);
				expect(Math.max(gapX, gapY), `${keys[i]} vs ${keys[j]} must clear by GAP`).toBeGreaterThanOrEqual(GAP - 1e-6);
			}
	});

	it("a wide-SHORT container does NOT leak its width into the layout HEIGHT: the disc-model bug", () => {
		const totalH = span((b) => b.maxY, false) - span((b) => b.minY, true);
		const sumCellH = [...sizes.values()].reduce((s, v) => s + v.h + GAP, 0);
		expect(totalH).toBeLessThanOrEqual(sumCellH);
		expect(totalH, "the 300-wide C must not make the layout ~300 tall").toBeLessThan(300);
	});

	it("packs compactly, bounding-box area within 4× the summed cell areas", () => {
		const totalW = span((b) => b.maxX, false) - span((b) => b.minX, true);
		const totalH = span((b) => b.maxY, false) - span((b) => b.minY, true);
		const sumArea = [...sizes.values()].reduce((s, v) => s + (v.w + GAP) * (v.h + GAP), 0);
		expect(totalW * totalH).toBeLessThanOrEqual(4 * sumArea);
	});

	it("is centred on the origin (the camera target is the middle of the content)", () => {
		expect(Math.abs((span((b) => b.minX, true) + span((b) => b.maxX, false)) / 2)).toBeLessThan(1e-6);
		expect(Math.abs((span((b) => b.minY, true) + span((b) => b.maxY, false)) / 2)).toBeLessThan(1e-6);
	});

	it("is a pure function of the map CONTENT, insertion order does not change the result, and key order is the sort order", () => {
		const reversed = new Map([...sizes.entries()].reverse());
		expect(shelfPack(reversed, GAP)).toEqual(pack);
		expect([...pack.keys()]).toEqual(["B", "D", "A", "E", "C"]); // ch desc, then cw desc, then key asc
	});
});

/** A member without an extent of its own: a point. */
const point = () => centredExtent({ rx: 0, ry: 0, rz: 0 });

describe("isPlaced", () => {
	it("holds for a node with a position on every axis, and not for one the layout hasn't placed", () => {
		expect(isPlaced({ x: 0, y: 0, z: 0 })).toBe(true);
		expect(isPlaced({ x: 3, y: 0 })).toBe(false);
	});
});

describe("groupBounds", () => {
	it("is null for an empty group", () => {
		expect(groupBounds([], 6, point)).toBeNull();
	});

	it("centres on the members and pads the extent by 2×pad on each axis", () => {
		const b = groupBounds(
			[
				{ x: 0, y: 0, z: 0 },
				{ x: 10, y: 20, z: 4 },
			],
			5,
			point,
		);
		expect(b).toMatchObject({ cx: 5, cy: 10, cz: 2, sx: 20, sy: 30, sz: 14 });
	});

	it("floors a dimension the members spread along to the minimum thickness, and draws the box flat across the plane they lie on", () => {
		const b = groupBounds(
			[
				{ x: 3, y: 0, z: 0 },
				{ x: 3, y: 0.5, z: 0 },
			],
			0,
			point,
		);
		expect(b).toMatchObject({ cx: 3, cy: 0.25, cz: 0, sx: ENCLOSURE_FLAT, sy: ENCLOSURE_MIN_THICK, sz: ENCLOSURE_FLAT });
	});

	it("expands the box by each member's own extents (chips are wide billboards and bars span their time, not points)", () => {
		const b = groupBounds([{ x: 0, y: 0, z: 0 }], 0, () => centredExtent({ rx: 20, ry: 4, rz: 30 }));
		expect(b).toMatchObject({ sx: 40, sy: 8, sz: 60 });
	});

	it("contains every member within the padded box (the 'exclusive area' invariant)", () => {
		const members = [
			{ x: -4, y: 7, z: 1 },
			{ x: 12, y: -3, z: 9 },
			{ x: 5, y: 5, z: 5 },
		];
		const b = groupBounds(members, 6, point);
		if (!b) throw new Error("expected bounds for a non-empty group");
		for (const m of members) {
			expect(Math.abs(m.x - b.cx)).toBeLessThanOrEqual(b.sx / 2);
			expect(Math.abs(m.y - b.cy)).toBeLessThanOrEqual(b.sy / 2);
			expect(Math.abs(m.z - b.cz)).toBeLessThanOrEqual(b.sz / 2);
		}
	});
});

describe("easeInOutCubic", () => {
	it("pins the endpoints and is symmetric, slow-in slow-out", () => {
		expect(easeInOutCubic(0)).toBe(0);
		expect(easeInOutCubic(1)).toBe(1);
		expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6);
		expect(easeInOutCubic(0.25)).toBeLessThan(0.25); // slow start
	});
});
