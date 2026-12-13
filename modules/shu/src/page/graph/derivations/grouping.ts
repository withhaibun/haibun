/**
 * Graph grouping + layout-transition geometry: the grouping key, cohesion tuning, the bounding-box math, and the
 * transition easing. Each paint maps these to its own rendering constants (opacity, render order, etc.).
 */

import { HYPERMEDIA_ROLE_KEY, HYPERMEDIA_ROLE_REL_KEY, SITE_KEY } from "../../../domains/graph-model.js";
import { isEdgeQuad } from "../../../derivations/graph-model.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import type { RelOf } from "./gantt-model.js";
import type { TPlaneExtent, TReach, XYZ } from "../domains/graph-types.js";
import { LABEL_PLATE_PAD } from "./layout-forces.js";

/** A grouping/container axis. `"type"` groups by `@type`; `"role"` by the highest-priority actor a node is attributed to
 *  (the catalog controller's `roleEdgeLabels()`: ontology + concern-catalog derived, ordered by each rel's / consumer edge's DECLARED
 *  rolePriority: never a hand-kept list, and this file doesn't name a consumer vocabulary); ANY other value is a merged
 *  node-property key: an actor predicate, or the read-time SITE_KEY stamp (the site whose store served the node, set at
 *  the federation merge). */
export type GroupKeyMode = "type" | "role" | (string & {});

/** A node as a grouping axis reads it: its type and its merged properties. */
type TGroupable = { type: string; properties?: Record<string, unknown> };

/** The grouping axes that are no edge of a node: its type, its highest-priority actor, and the site that served it. */
export const BUILT_IN_AXES: readonly GroupKeyMode[] = ["type", "role", SITE_KEY];

/** Container bucket for a node without an agent at the chosen actor axis. */
export const UNATTRIBUTED_ROLE = "(unattributed)";

/** The group/container key for a node under `axis`: its `@type`, its highest-priority actor (`"role"`), or the agent at a
 *  specific actor predicate. buildGraphModelFromQuads records each actor edge on `properties[predicate]` and the winner on
 *  `properties[HYPERMEDIA_ROLE_KEY]`, so this reads a plain property either way, without walking edges or enumerating a
 *  predicate here (the axis string IS the predicate). */
export const groupKeyOf = (n: TGroupable, axis: GroupKeyMode): string => {
	if (axis === "type") return n.type;
	const agent = n.properties?.[axis === "role" ? HYPERMEDIA_ROLE_KEY : axis];
	return agent === undefined || agent === null ? UNATTRIBUTED_ROLE : String(agent);
};

/** Returns whether the box of the group `axis` draws the edge `edge` from `source`, so the picture doesn't draw it as a line. The edge names the record
 *  whose box holds its source, and its relation is the axis's relation or a subproperty of it. */
export const drawnAsGroup = (edge: { predicate: string; graph: string; to: string }, source: TGroupable, axis: GroupKeyMode, relOf: RelOf): boolean =>
	edge.to === groupKeyOf(source, axis) && isSubPropertyOf(relOf(edge.predicate, edge.graph), relOf(axis, edge.graph));

/** The display label for a container of `key`: under any ACTOR axis (role or a specific predicate) the key is an agent id,
 *  so resolve it to that agent's own display label (e.g. "Coastal Fisheries Authority", not its DID), or its id where the
 *  graph holds the agent without a label; under the type axis the type key reads as-is. */
export const containerLabelOf = (key: string, axis: GroupKeyMode, labelById: ReadonlyMap<string, string>): string => {
	const label = axis === "type" ? undefined : labelById.get(key);
	return label === undefined ? key : label;
};

/** A record a group names that the view doesn't draw, with the latest time a quad of it was stated, or 0 where the view holds none,
 *  so a title read of it is read again once a later quad states it. */
export type TGroupRecord = TRecordName & { stated: number };

/** Returns the records the groups of `nodes` under `axis` name and `nodes` don't hold: under an edge's axis the record at the end of
 *  each such edge, typed as the edge states, under the role axis the records the `roleRels` edges reach, and under the site axis each
 *  site's principal. The type axis names types, and no record. */
export function groupRecords(nodes: readonly (TGroupable & { id: string })[], quads: readonly TQuad[], axis: GroupKeyMode, roleRels: readonly string[]): TGroupRecord[] {
	if (axis === "type") return [];
	const drawn = new Set(nodes.map((n) => n.id));
	const keys = new Set(nodes.map((n) => groupKeyOf(n, axis)).filter((key) => key !== UNATTRIBUTED_ROLE && !drawn.has(key)));
	if (keys.size === 0) return [];
	const rels = new Set(axis === "role" ? roleRels : [axis]);
	const typed = new Map<string, string>(axis === SITE_KEY ? [...keys].map((key) => [key, PRINCIPAL_LABEL]) : []);
	const stated = new Map<string, number>();
	for (const q of quads) {
		if (keys.has(q.subject)) stated.set(q.subject, Math.max(q.timestamp, stated.get(q.subject) ?? 0));
		if (rels.has(q.predicate) && isEdgeQuad(q) && keys.has(String(q.object))) typed.set(String(q.object), String(q.objectType));
	}
	return [...typed].map(([id, label]) => ({ label, id, stated: stated.get(id) ?? 0 }));
}

/** A node as a group's title reads it: its id, type, name and the role rel by which others attribute to it. */
type TTitled = { id: string; type: string; name?: string; properties?: Record<string, unknown> };

/** The title of each group's box, by the group's key, where `read` holds the title of each record read that `nodes` don't hold. Under the role axis a box reads "<role>, <party>", where the role is the
 *  noun of the rel by which nodes attribute to the party, else the party's type, and the party is its name. Under the type axis
 *  a box reads its type, and under another actor axis the agent's name. */
export function groupTitles(
	nodes: Iterable<TTitled>,
	axis: GroupKeyMode,
	roleNoun: (roleRel: unknown) => string | undefined,
	read: ReadonlyMap<string, string>,
): Map<string, string> {
	const all = [...nodes];
	const byId = new Map(all.map((n) => [n.id, n]));
	const labelById = new Map([...read, ...all.flatMap((n) => (n.name ? [[n.id, n.name] as const] : []))]);
	const titleOf = (key: string): string => {
		if (axis !== "role") return containerLabelOf(key, axis, labelById);
		const party = labelById.get(key) ?? key;
		const role = roleNoun(byId.get(key)?.properties?.[HYPERMEDIA_ROLE_REL_KEY]) ?? byId.get(key)?.type;
		return role && role !== party ? `${role}, ${party}` : party;
	};
	return new Map(all.map((n) => groupKeyOf(n, axis)).map((key) => [key, titleOf(key)]));
}

// Cohesion: how hard a group's members are pulled toward their ring anchor in XY (the "exclusive area" comes from
// this, not the border alone). Depth is not cohesion's to control, z maps to each object's generatedAtTime.
export const COHESION_STRENGTH = 0.6;
/** Estimated per-node XY footprint (chip + breathing room), sizes each group's expected radius as √(count) discs. */
export const GROUP_SPREAD = 24;
/** Clear space between adjacent groups' estimated footprints on the ring. */
export const GROUP_GAP = 80;
/** Enclosure box margin from the outermost member, and a floor on each dimension its members spread along. */
export const ENCLOSURE_PAD = 6;
export const ENCLOSURE_MIN_THICK = 1;
/** The height of a group's title, its line's height in font size units, and the room the title takes above its box with its plate. */
export const ENCLOSURE_LABEL_HEIGHT = 5;
export const ENCLOSURE_LABEL_LINE_HEIGHT = 1.2;
export const ENCLOSURE_TITLE_BAND = ENCLOSURE_LABEL_HEIGHT * (ENCLOSURE_LABEL_LINE_HEIGHT + 2 * LABEL_PLATE_PAD);
/** The thickness of a group box across the plane its members lie on: near none, so its front and back outlines coincide as one. */
export const ENCLOSURE_FLAT = 1e-3;

export type GroupAnchor = { x: number; y: number };

/** Ring anchors for the distinct group keys, in the given order. One group is placed at the origin; zero keys ⇒ empty map. */
export function ringAnchors(keys: string[], radius: number): Map<string, GroupAnchor> {
	const anchors = new Map<string, GroupAnchor>();
	const k = keys.length;
	if (k === 1) anchors.set(itemAt(keys, 0), { x: 0, y: 0 });
	else for (const [i, key] of keys.entries()) anchors.set(key, { x: Math.cos((2 * Math.PI * i) / k) * radius, y: Math.sin((2 * Math.PI * i) / k) * radius });
	return anchors;
}

/** Clear space between members inside a container's cell: the in-cell grid pitch's breathing room. */
export const IN_CELL_GAP = 12;

/**
 * Compact deterministic placement for the grouped view's enclosures: each container is a RECTANGLE {w,h}: the real
 * chip-sized footprint of its members, shelf-packed (next-fit, decreasing height) into rows that wrap near a square
 * target width, then centred on the origin with `gap` clear space between adjacent cells. A container holding one wide
 * node becomes a wide-SHORT cell; its small HEIGHT keeps the row pitch (and so the whole layout) tight, and because the
 * sort is by height that cell sinks to a late short row instead of dominating. This replaces an isotropic-disc model
 * (r=√Σradius²) that squared a single wide chip into a giant SQUARE that shoved every container apart in both
 * axes. Pure + deterministic (a function of the map's CONTENT, independent of insertion order), so the non-overlap +
 * compactness are unit-proven. Returns each container's CENTRE, in the deterministic sort order.
 */
export function shelfPack(sizes: ReadonlyMap<string, { w: number; h: number }>, gap: number): Map<string, GroupAnchor> {
	const keys = [...sizes.keys()];
	if (keys.length === 0) return new Map();
	if (keys.length === 1) return new Map([[itemAt(keys, 0), { x: 0, y: 0 }]]);
	// Padded cell per container: the box plus a right/bottom margin so adjacent boxes stay `gap` apart on the advancing axis.
	const cells = [...sizes].map(([k, s]) => {
		const w = Math.max(s.w, 1);
		const h = Math.max(s.h, 1);
		return { k, w, h, cw: w + gap, ch: h + gap };
	});
	// Deterministic total order: tallest first (a wide-short cell sinks to a late short row), then widest, then key.
	cells.sort((a, b) => b.ch - a.ch || b.cw - a.cw || a.k.localeCompare(b.k));
	const area = cells.reduce((s, c) => s + c.cw * c.ch, 0);
	const targetW = Math.max(Math.max(...cells.map((c) => c.cw)), Math.sqrt(area)); // the widest cell always fits a row alone (without an infinite wrap)
	const placed: Array<{ k: string; cx: number; cy: number; w: number; h: number }> = [];
	let x = 0;
	let y = 0;
	let rowH = 0;
	for (const c of cells) {
		if (x > 0 && x + c.cw > targetW) {
			x = 0;
			y += rowH;
			rowH = 0;
		}
		placed.push({ k: c.k, cx: x + c.w / 2, cy: y + c.h / 2, w: c.w, h: c.h }); // the box centre; the gap is the cell's right/bottom margin
		x += c.cw;
		rowH = Math.max(rowH, c.ch);
	}
	// Centre the whole packing on the origin, over each box's TRUE extent (not the padded cell).
	const minX = Math.min(...placed.map((p) => p.cx - p.w / 2));
	const maxX = Math.max(...placed.map((p) => p.cx + p.w / 2));
	const minY = Math.min(...placed.map((p) => p.cy - p.h / 2));
	const maxY = Math.max(...placed.map((p) => p.cy + p.h / 2));
	const dx = (minX + maxX) / 2;
	const dy = (minY + maxY) / 2;
	return new Map(placed.map((p) => [p.k, { x: p.cx - dx, y: p.cy - dy }]));
}

export type GroupBox = { cx: number; cy: number; cz: number; sx: number; sy: number; sz: number };

/** Returns a group box's size on an axis its members span by `span`: padded where they spread or stand out along it, and the least
 *  thickness where they lie on one plane across it, as a lane view's marks do, so the box is drawn flat on that plane, as one outline. */
const padded = (span: number, pad: number): number => (span > 0 ? Math.max(span + 2 * pad, ENCLOSURE_MIN_THICK) : ENCLOSURE_FLAT);

/** A member's half-extents on each axis about its position. */
export type THalfExtent = { rx: number; ry: number; rz: number };
/** What a member draws about its position on each axis, which a mark that doesn't stand centred on its position reaches unevenly. */
export type TExtent = { x: TReach; y: TReach; z: TReach };

/** Returns the extent of a mark centred on its position. */
export const centredExtent = ({ rx, ry, rz }: THalfExtent): TExtent => ({ x: [-rx, rx], y: [-ry, ry], z: [-rz, rz] });
/** Returns the extent of what a mark of a lane view draws: the lane plane holds its right along the time axis z and its up along y. */
export const lanePlaneExtent = ({ right, up }: TPlaneExtent): TExtent => ({ x: [0, 0], y: up, z: right });

/** Returns the extent a mark draws where the focus scale `k` grows it about its place, which is how the mark is drawn now. */
export const scaledExtent = ({ x, y, z }: TExtent, k: number): TExtent => ({ x: [x[0] * k, x[1] * k], y: [y[0] * k, y[1] * k], z: [z[0] * k, z[1] * k] });

/** Padded axis-aligned bounding box (centre + size) of a set of placed members; null when the set is empty.
 * `extentOf` supplies what each member draws (a node CHIP is a wide billboard, a calendar's bar spans its time and its label runs
 * past it, so bounds over bare positions leave them poking outside their box). */
export function groupBounds<M extends XYZ>(members: ReadonlyArray<M>, pad: number, extentOf: (m: M) => TExtent): GroupBox | null {
	if (members.length === 0) return null;
	let minX = Infinity,
		minY = Infinity,
		minZ = Infinity,
		maxX = -Infinity,
		maxY = -Infinity,
		maxZ = -Infinity;
	for (const m of members) {
		const { x, y, z } = m;
		const e = extentOf(m);
		minX = Math.min(minX, x + e.x[0]);
		maxX = Math.max(maxX, x + e.x[1]);
		minY = Math.min(minY, y + e.y[0]);
		maxY = Math.max(maxY, y + e.y[1]);
		minZ = Math.min(minZ, z + e.z[0]);
		maxZ = Math.max(maxZ, z + e.z[1]);
	}
	return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, cz: (minZ + maxZ) / 2, sx: padded(maxX - minX, pad), sy: padded(maxY - minY, pad), sz: padded(maxZ - minZ, pad) };
}

/** easeInOutCubic: slow-in, slow-out: a calm transition that's easy to follow. */
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
