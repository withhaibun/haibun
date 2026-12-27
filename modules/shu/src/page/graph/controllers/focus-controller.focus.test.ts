// @vitest-environment jsdom
/**
 * What a focus does to the drawn graph: the active node alone wears the glow, a focus lights its neighbourhood and dims the
 * rest, nodes and edges alike, a preview of a type wins over the focus, the focused chip pops up to a readable size and
 * returns to its natural size, and a focus doesn't move a node. Driven through applyFocus, the pass a selection, a hover and a
 * preview each run.
 */
import { EFFECT_MS } from "../domains/effects.js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { PolymorphicFocus, type FocusDeps } from "./focus-controller.js";
import { LightTween } from "../machines/light-tween.js";
import type { TGraphPreview } from "../derivations/focus-policy.js";
import { LARGEST_LABEL_PX, READABLE_LABEL_PX } from "../derivations/readable-labels.js";
import type { FGLink, FGNode, MarkLabel, NodeVisual, TEdgeVisual } from "../domains/graph-types.js";

const TIERS = { full: 1, dimmed: 0.15, resting: 0.6 };
/** A hover pop past this reads as huge rather than readable. */
const HOVER_POP_MAX = 2.6;

/** Takes a mark's scale as the scene's own object does. */
function scaleSet(this: { x: number; y: number }, x: number, y: number): void {
	Object.assign(this, { x, y });
}

const visual = (): NodeVisual => {
	const v = {
		object: { renderOrder: 0, scale: { x: 1, y: 1, set: scaleSet } } as never,
		onLanes: false,
		covers: () => false,
		hasHighlight: false,
		labels: [],
		opacity: 1,
		setHighlighted(on: boolean) {
			v.hasHighlight = on;
		},
		faceCamera: () => undefined,
		drawn: () => ({ right: [0, 0] as const, up: [0, 0] as const }),
	};
	return v;
};

const labelVisual = (text: string): MarkLabel => ({
	text,
	color: "#555555",
	halo: undefined,
	opacity: 1,
	bounds: [0, 0, 0, 0],
	at: { x: 0, y: 0, z: 0 },
	turns: true,
	laying: false,
	stands: true,
	place: () => undefined,
	show: () => undefined,
	faceCamera: () => undefined,
	dispose: () => undefined,
});

/** The canvas a line colour is normalised through, which jsdom doesn't paint: the colour falls back to its resting grey. */
beforeAll(() => vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null));

/** Messages linked as a mailbox links them: b replies to a, c references a, d references e. */
function mailbox(over: { limitsLabels?: boolean; worldPerPx?: number; edgeLabels?: boolean; eases?: boolean } = {}) {
	const node = (id: string, type: string, x: number): FGNode => ({ id, name: id, type, x, y: x / 2, z: 0, __k: 1, __baseScale: { x: 1, y: 1 }, __visual: visual() });
	const nodes = [node("a", "Email", 0), node("b", "Email", 40), node("c", "Email", -40), node("d", "Email", 80), node("e", "Email", -80), node("p", "Person", 120)];
	const links: FGLink[] = [
		{ source: "b", target: "a", predicate: "inReplyTo", __label: labelVisual("inReplyTo") },
		{ source: "c", target: "a", predicate: "references", __label: labelVisual("references") },
		{ source: "d", target: "e", predicate: "references", __label: labelVisual("references") },
	];
	const state = {
		selected: null as string | null,
		hovered: null as string | null,
		preview: null as TGraphPreview | null,
		hidden: [] as string[],
		edgeLabels: over.edgeLabels === undefined ? true : over.edgeLabels,
		worldPerPx: over.worldPerPx ?? 1,
		limitsLabels: over.limitsLabels === true,
	};
	const time = { now: 0 };
	const light = new LightTween(
		() => time.now,
		() => over.eases === true,
	);
	const worldPerPx = (): number => state.worldPerPx;
	const deps = {
		focusId: () => state.selected ?? state.hovered,
		selectedId: () => state.selected,
		hidden: () => ({ types: state.hidden, predicates: [] }),
		preview: () => state.preview,
		groupOf: (n: FGNode) => n.type,
		nodeMap: () => new Map(nodes.map((n) => [n.id, n])),
		now: () => time.now,
		light,
		decorates: () => over.eases === true,
		currentLinks: () => links,
		enclosures: () => new Map(),
		worldPerPx: () => worldPerPx,
		focusEdgeColor: () => "#222222",
		disjointEdgeColor: () => "#c00000",
		edgeLineColor: () => "#888888",
		edgeLabelColor: () => "#555555",
		edgeLabels: () => state.edgeLabels,
		limitsLabels: () => state.limitsLabels,
		focusTextPx: () => 13,
		drawnLabels: () => ({
			canvas: { left: -1000, top: -1000, width: 2000, height: 2000 },
			labels: nodes.map((n) => ({ id: n.id, group: n.type, links: 0, textPx: 3 / worldPerPx(), at: { x: (n.x ?? 0) * 10, y: (n.y ?? 0) * 10 }, reach: { x: [0, 10], y: [0, 3] } })),
		}),
		glowRamp: () => ["#ffcc88", "#ffdd99"],
		nodeTiers: TIERS,
		lineTiers: TIERS,
		edgeLabelTiers: TIERS,
		enclosureFillTiers: TIERS,
		enclosureEdgeTiers: TIERS,
		enclosureLabelTiers: TIERS,
	} as unknown as FocusDeps;
	const focus = new PolymorphicFocus(deps);
	const byId = (id: string): FGNode => {
		const n = nodes.find((m) => m.id === id);
		if (n === undefined) throw new Error(`the mailbox doesn't hold ${id}`);
		return n;
	};
	const opacity = (id: string): number => byId(id).__visual?.opacity ?? Number.NaN;
	const lineAlpha = (l: FGLink): number => focus.lineColorFor(l).opacity;
	const highlighted = (): string[] => nodes.filter((n) => n.__visual?.hasHighlight).map((n) => n.id);
	/** Turns the clock on by `ms`, and draws. */
	const after = (ms: number): void => {
		time.now += ms;
		light.update();
	};
	return { after, light, focus, nodes, links, state, byId, opacity, lineAlpha, highlighted };
}

describe("the active node's glow", () => {
	it("is worn by the active node alone, and moves to the next node opened", () => {
		const { focus, state, highlighted } = mailbox();
		state.selected = "c";
		focus.applyFocus();
		expect(highlighted()).toEqual(["c"]);
		state.selected = "b";
		focus.applyFocus();
		expect(highlighted()).toEqual(["b"]);
	});

	it("isn't worn while the graph doesn't draw the selected node, and returns to it when the graph draws it again", () => {
		const { focus, state, nodes, highlighted } = mailbox();
		state.selected = "p";
		focus.applyFocus();
		const person = nodes.splice(
			nodes.findIndex((n) => n.id === "p"),
			1,
		);
		focus.applyFocus();
		expect(highlighted(), "a filtered-out selection leaves the graph without a glow").toEqual([]);
		nodes.push(...person);
		focus.applyFocus();
		expect(highlighted()).toEqual(["p"]);
	});
});

describe("a focus", () => {
	it("lights the focused node's neighbourhood and dims the rest, nodes and the edges between them", () => {
		const { focus, state, opacity, lineAlpha, links } = mailbox();
		state.selected = "a";
		focus.applyFocus();
		expect(["a", "b", "c"].map(opacity), "the node and its neighbours").toEqual([TIERS.full, TIERS.full, TIERS.full]);
		expect(["d", "e", "p"].map(opacity), "every other node").toEqual([TIERS.dimmed, TIERS.dimmed, TIERS.dimmed]);
		expect(links.map(lineAlpha), "its own edges full, the edge it doesn't touch dim").toEqual([TIERS.full, TIERS.full, TIERS.dimmed]);
	});

	it("keeps the edge split after the hover leaves, while the selection holds the focus", () => {
		const { focus, state, links, lineAlpha } = mailbox();
		state.selected = "a";
		state.hovered = "a";
		focus.applyFocus();
		state.hovered = null;
		focus.applyFocus();
		expect(links.map(lineAlpha)).toEqual([TIERS.full, TIERS.full, TIERS.dimmed]);
	});

	it("states each node's tier as the picture draws it, which the reading of the graph states", () => {
		const { focus, state, nodes } = mailbox();
		state.selected = "a";
		focus.applyFocus();
		const tierOf = focus.tierOf();
		expect(nodes.map((n) => [n.id, tierOf(n)])).toEqual(nodes.map((n) => [n.id, n.__visual?.opacity === TIERS.dimmed ? "dimmed" : "full"]));
	});

	it("gives way to a preview of a type: that type lights and every other type dims, focus or not", () => {
		const { focus, state, opacity } = mailbox();
		state.selected = "c";
		state.preview = { type: "Email" };
		focus.applyFocus();
		expect(["a", "b", "c", "d", "e"].map(opacity)).toEqual(Array(5).fill(TIERS.full));
		expect(opacity("p")).toBe(TIERS.dimmed);
	});

	it("leaves the graph as it is while the graph draws nothing of what is previewed or focused, such as a type the reader hides with the pointer on its chip", () => {
		const { focus, state, nodes, links, opacity, lineAlpha } = mailbox();
		const drawn = (): number[] => [...nodes.map((n) => opacity(n.id)), ...links.map(lineAlpha)];
		focus.applyFocus();
		const atRest = drawn();
		state.preview = { type: "Report" };
		focus.applyFocus();
		expect(drawn(), "a preview of a type without a drawn node").toEqual(atRest);
		state.preview = { subjects: new Set(["gone"]) };
		focus.applyFocus();
		expect(drawn(), "a preview of a node that isn't drawn").toEqual(atRest);
		state.preview = null;
		state.hovered = "gone";
		focus.applyFocus();
		expect(drawn(), "a hovered node that left the graph").toEqual(atRest);
		state.hovered = null;
		state.selected = "a";
		focus.applyFocus();
		const focused = drawn();
		state.preview = { type: "Report" };
		focus.applyFocus();
		expect(drawn(), "the focus stays under a preview that lights nothing").toEqual(focused);
	});

	it("doesn't move a node, whichever node it lands on in turn", () => {
		const { focus, state, nodes } = mailbox();
		const placed = (): string => nodes.map((n) => `${n.x},${n.y},${n.z}`).join("|");
		const before = placed();
		for (const id of ["a", "b", "a"]) {
			state.selected = id;
			focus.applyFocus();
		}
		state.hovered = "d";
		focus.applyFocus();
		expect(placed()).toBe(before);
	});
});

describe("the hovered chip's pop", () => {
	it("pops a chip too small to read up to a readable size, and returns it to its natural size when the pointer leaves the chip", () => {
		const { focus, state, byId } = mailbox({ worldPerPx: 40 });
		state.hovered = "a";
		focus.applyFocus();
		const popped = byId("a").__k ?? Number.NaN;
		expect(popped, "the chip pops").toBeGreaterThan(1);
		expect(popped, "but not to a huge size").toBeLessThanOrEqual(HOVER_POP_MAX);
		state.hovered = null;
		focus.applyFocus();
		expect(byId("a").__k).toBe(1);
	});
});

describe("the labels a resting picture enlarges", () => {
	/** The height in px a label is written at: 3 world units, as large as its node is drawn. */
	const heightPx = ({ __k }: FGNode, worldPerPx: number): number => (3 * (__k ?? Number.NaN)) / worldPerPx;

	it("are written at a readable height, which holds as the camera moves, and take their natural size once that reads", () => {
		const { focus, state, byId } = mailbox({ worldPerPx: 2 });
		expect(focus.enlargeReadable(), "sizes change, so the scene draws them").toBe(true);
		expect(heightPx(byId("a"), 2)).toBeCloseTo(READABLE_LABEL_PX);
		expect(focus.enlargeReadable(), "the same picture leaves them as they are").toBe(false);
		state.worldPerPx = 1;
		focus.retargetMagnify();
		expect(heightPx(byId("a"), 1), "the camera came closer").toBeCloseTo(READABLE_LABEL_PX);
		state.worldPerPx = 0.1;
		focus.retargetMagnify();
		expect(byId("a").__k, "close enough to read at its natural size").toBe(1);
	});

	it("keep their size as the focus lands on one and leaves it", () => {
		const { focus, state, byId } = mailbox({ worldPerPx: 2 });
		focus.enlargeReadable();
		const rested = byId("a").__k;
		state.hovered = "a";
		focus.applyFocus();
		expect(byId("a").__k, "a focus never shrinks a label").toBe(rested);
		state.hovered = null;
		focus.applyFocus();
		expect(byId("a").__k).toBe(rested);
	});
});

describe("the labels over a map", () => {
	it("grow to a greatest height as the reader zooms in, focused or not, and keep their natural size below it and in a view without a map", () => {
		const { focus, state, byId } = mailbox({ worldPerPx: 1, limitsLabels: true });
		const drawnPx = (id: string): number => (3 * (byId(id).__visual?.object.scale.x ?? Number.NaN)) / state.worldPerPx;
		const zoomTo = (worldPerPx: number): void => {
			state.worldPerPx = worldPerPx;
			focus.retargetMagnify();
			focus.limitLabels();
		};
		focus.applyFocus();
		zoomTo(0.25);
		expect(drawnPx("b"), "its natural size is within the limit").toBeCloseTo(12);
		zoomTo(0.01);
		state.hovered = "a";
		focus.applyFocus();
		focus.limitLabels();
		expect([drawnPx("a"), drawnPx("b")].map((px) => px.toFixed(3))).toEqual([LARGEST_LABEL_PX, LARGEST_LABEL_PX].map((px) => px.toFixed(3)));
		state.limitsLabels = false;
		focus.limitLabels();
		expect(drawnPx("b")).toBeCloseTo(300);
	});
});

describe("the light of a focus", () => {
	it("dims what a hover leaves out bit by bit, and turns back from there as the hover ends", () => {
		const { focus, state, opacity, links, after, light } = mailbox({ eases: true });
		focus.applyFocus();
		after(EFFECT_MS.light);
		state.hovered = "a";
		focus.applyFocus();
		after(EFFECT_MS.light / 2);
		const [node, label] = [opacity("p"), links[2]?.__label?.opacity ?? Number.NaN];
		for (const between of [node, label]) expect([between > TIERS.dimmed, between < TIERS.resting]).toEqual([true, true]);
		state.hovered = null;
		focus.applyFocus();
		after(0);
		expect(opacity("p"), "without a jump").toBe(node);
		after(EFFECT_MS.light);
		expect([opacity("p"), links[2]?.__label?.opacity, light.running]).toEqual([TIERS.resting, TIERS.resting, false]);
	});

	it("lets the nodes of a type the reader puts away go dark with their edges, and lights them again as the type returns", () => {
		const { focus, state, opacity, links, after } = mailbox({ eases: true });
		state.hidden = ["Email"];
		focus.applyFocus();
		after(EFFECT_MS.light / 2);
		expect([opacity("a") > 0, opacity("a") < TIERS.resting]).toEqual([true, true]);
		after(EFFECT_MS.light / 2);
		expect([opacity("a"), links[0]?.__label?.opacity, opacity("p")]).toEqual([0, 0, TIERS.resting]);
		state.hidden = [];
		focus.applyFocus();
		after(EFFECT_MS.light);
		expect([opacity("a"), links[0]?.__label?.opacity]).toEqual([TIERS.resting, TIERS.resting]);
	});

	it("keeps what the reader put away on its way to dark where the scene builds it again, and lets a newcomer's glow go with it", () => {
		const { focus, state, byId, links, after, highlighted } = mailbox({ eases: true });
		focus.seedNewcomerPop(byId("a"));
		focus.updateHighlight(true);
		expect(highlighted()).toEqual(["a"]);
		state.hidden = ["Email"];
		focus.applyFocus();
		after(EFFECT_MS.light / 2);
		const [node, again] = [byId("a"), visual()];
		focus.lightBuilt(node, again);
		node.__visual = again;
		const [link] = links;
		if (link === undefined) throw new Error("the mailbox holds no link");
		const edge = { opacity: 1, paint: () => undefined } as unknown as TEdgeVisual;
		link.__edge = edge;
		focus.lightEdge(link);
		focus.updateHighlight(true);
		after(EFFECT_MS.light);
		expect([again.opacity, edge.opacity, link.__label?.opacity, highlighted()]).toEqual([0, 0, 0, []]);
	});

	it("draws a node the scene didn't draw before from dark, and one built again in the light it had", () => {
		const { byId, focus, light, after } = mailbox({ eases: true });
		const [first, again] = [visual(), visual()];
		focus.lightBuilt({ ...byId("a"), __visual: undefined }, first);
		expect(first.opacity).toBe(0);
		after(EFFECT_MS.light / 2);
		focus.lightBuilt({ ...byId("a"), __visual: first }, again);
		expect(again.opacity).toBe(first.opacity);
		after(EFFECT_MS.light / 2);
		expect([again.opacity, light.running]).toEqual([TIERS.resting, false]);
	});
});

describe("edge label visibility", () => {
	it("shows edge labels by focus tier when edgeLabels is enabled, and hides all of them when disabled", () => {
		const { focus, state, links } = mailbox({ edgeLabels: true });
		const labelOpacities = () => links.map((l) => l.__label?.opacity);
		focus.applyFocus();
		expect(labelOpacities(), "at rest all edge labels show at resting opacity").toEqual([TIERS.resting, TIERS.resting, TIERS.resting]);

		state.selected = "a";
		focus.applyFocus();
		expect(labelOpacities(), "incident edge labels brighten, non-incident dim").toEqual([TIERS.full, TIERS.full, TIERS.dimmed]);

		state.edgeLabels = false;
		focus.applyFocus();
		expect(labelOpacities(), "disabling edgeLabels hides every label even under focus").toEqual([0, 0, 0]);

		state.selected = null;
		focus.applyFocus();
		expect(labelOpacities(), "disabled edgeLabels stays hidden at rest").toEqual([0, 0, 0]);
	});
});
