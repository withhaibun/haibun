// The polymorphic's focus subsystem: the whole purely-visual dim/highlight + the focus-chip MAGNIFY pop. It states what is
// focused (the open column's node, else the hovered node), dims every node/edge/label except the focus neighbourhood,
// re-pools the lib's per-link colours so a line's rgba carries its focus-state opacity, and animates the focus node's
// chip up to a readable on-screen size with the cartoon easeOutBack overshoot. This module doesn't move the layout: at rest
// it pins still-free nodes first (via the injected pin sink) so the lib's colour re-pool tick cannot jump an
// under-converged force layout: the engine-settle guard. SELECT/hover-only focus, never a viewType branch.
//
// At rest it also enlarges the labels a fit draws too small to read, as many as stand clear of each other (readable-labels.ts).
//
// Wired like PolymorphicCamera/DataPipeline: constructor-injected accessor deps read at CALL time, so a late-bound graph
// instance, a per-repaint-refreshed nodeMap, or a theme-recoloured colour field is always current; the component still
// OWNS those, this controller only reads them and owns the magnify animation state. (lovely-finding-babbage.)

import { EFFECT_MS, easeOutBack } from "../domains/effects.js";
import type { LightTween } from "../machines/light-tween.js";
import { focusStateFor, opacityFor, isFullContrast, previewLights, previewLightsLink, type FocusState, type KindTiers, type TGraphPreview } from "../derivations/focus-policy.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { type FGNode, type FGLink, type LabelVisual, type NodeVisual, type TEdgeColor, type XYZ, drawnK, isPlaced, linkEndId, neighboursOf } from "../domains/graph-types.js";
import { chipTextHeight } from "../derivations/layout-forces.js";
import { LABEL_NEED, type TLabelNeed } from "../derivations/drawn-labels.js";
import type { TCanvasRect } from "../derivations/project.js";
import { enlargedLabels, LARGEST_LABEL_PX, type TDrawnLabel } from "../derivations/readable-labels.js";
import { FULL_BURN, RESTING_INTENSITY, glowColorAt, pulseAt } from "../derivations/highlight.js";
/** The magnify multiplier of a chip at its natural size. */
const NATURAL_K = 1;

// three-forcegraph forces link objects to renderOrder 10; draw nodes above that (edges draw behind), labels between.
export const NODE_RENDER_ORDER = 20;
/** A label the resting picture enlarges is drawn over the labels too small to read. */
const READABLE_RENDER_ORDER = 21;
export const FOCUS_RENDER_ORDER = 22; // the magnified chip is never occluded by its peers

// Focus magnifier: a focused chip pops UP TO a readable on-screen text size, and ONLY when that's a MODEST step.
// readableK computes `targetPx·worldPerPx/textHeight`: on a zoomed-out graph that's a big multiplier, which would blow the
// connected nodes up to dominate the whole graph ("the hover pops everything huge"). So the pop is bounded to MAX_MAGNIFY:
// a node already at/above readable is left alone, a node a modest step below pops to readable, and a node so small it
// would need MORE than MAX_MAGNIFY to read is LEFT AS-IS (zoom in to read it) rather than enlarged into a huge blob.
const MAX_MAGNIFY = 1.4; // the focus pop never enlarges a chip beyond this, kept low so that, on a z-deep graph (camera backed off, so readableK computes a large multiplier), the focus set pops only gently rather than dominating the view; a chip needing more is left small (zoom in to read it). Tune here.
/** How near the size a focused chip is aimed at counts as that size, so a chip that reads already is acknowledged with a pulse. */
const FOCUS_SIZE_NEAR = 0.05;
/** The same for a label the resting picture enlarges, whose size is the least it is read at. */
const READABLE_SIZE_NEAR = 0.001;
const PULSE_AMP = 0.1; // already readable → it doesn't resize, just an acknowledgement pop up and back

/** A group enclosure's adjustable materials + label: the focus dim touches these exactly as it dims a node. */
type FocusEnclosure = { boxMat: { opacity: number }; edgeMat: { opacity: number }; label: LabelVisual };

/** Accessors the component supplies; every getter is read at CALL time so a late-bound graph ref, a per-repaint
 *  nodeMap, or a theme-recoloured colour field is always current, never copied. */
export type FocusDeps = {
	focusId: () => string | null; // selected (sticky, column open) else hover (transient)
	selectedId: () => string | null; // the ACTIVE node alone (never a hover): the one that wears the glow
	hidden: () => { types: readonly string[]; predicates: readonly string[] }; // what the reader put away, whose marks go dark before the next repaint leaves them out
	preview: () => TGraphPreview | null; // what a preview lights (a type hovered in the filter legend, a path a host points at): dim the rest
	groupOf: (n: FGNode) => string; // the group a node is drawn in, under the grouping the view uses
	nodeMap: () => Map<string, FGNode>;
	now: () => number; // the scene's clock
	light: LightTween; // the light of every mark a focus dims
	decorates: () => boolean; // whether decorative motion may run now: the scene's regulator rests it when a frame takes more than decoration may take
	currentLinks: () => FGLink[];
	enclosures: () => Map<string, FocusEnclosure>;
	worldPerPx: () => (pos: XYZ) => number | null; // as the camera stands at the call: the zoom signal readableK scales from
	focusEdgeColor: () => string; // full-contrast foreground a focused edge/label brightens to
	disjointEdgeColor: () => string; // a disjointness a vocabulary states between two classes, in the theme's error colour
	edgeLineColor: () => string; // resting line colour
	edgeLabelColor: () => string; // resting edge-label colour
	edgeLabels: () => boolean; // whether edge predicate labels are drawn on screen
	limitsLabels: () => boolean; // whether the view draws its labels no larger than LARGEST_LABEL_PX, since they stand over a map
	focusTextPx: () => number; // the on-screen target size the focus chip pops to
	/** The labels of the marks at their natural size, and the canvas they are drawn on: undefined where it draws none a reader would enlarge. */
	drawnLabels: () => { labels: TDrawnLabel[]; canvas: TCanvasRect } | undefined;
	glowRamp: () => readonly string[]; // the active node's glow colours, cycled per frame (theme-chosen)
	// Per-kind opacity for each focus tier (see focus-policy). Injected so the enclosure/line/label tier values stay
	// the component's single source (they reference the enclosure resting opacities the component also paints with).
	nodeTiers: KindTiers;
	lineTiers: KindTiers;
	edgeLabelTiers: KindTiers;
	enclosureFillTiers: KindTiers;
	enclosureEdgeTiers: KindTiers;
	enclosureLabelTiers: KindTiers;
};

export class PolymorphicFocus {
	private lastMagnifiedFocus: string | null = null; // the node whose chip last popped: a re-assert with the same focus must not re-fire the attention pop
	private magnifyAnims = new Map<FGNode, { from: number; to: number; start: number; pulse?: boolean }>();
	private freshGlows = new Map<FGNode, number>(); // freshly-streamed node → when it arrived; it wears the glow until EFFECT_MS.welcome
	private heldGlows: Set<FGNode> | undefined; // the glows drawn once and held while the breath rests; undefined while it breathes

	private enlarged: ReadonlyMap<string, number> = new Map(); // the height in px of the text of each label the resting picture enlarges, by its node

	constructor(private deps: FocusDeps) {}

	/** Lights the visual the scene builds for the node `n`, before the node holds it: one drawn in place of another takes its light, and one the scene
	 *  didn't draw comes in where decoration runs, since its glow states its arrival anyway and a stream of them isn't to hold a slow page. */
	lightBuilt(n: FGNode, visual: NodeVisual): void {
		const { light, decorates, focusId, preview, nodeTiers } = this.deps;
		const to = this.putAway().node(n) ? 0 : nodeTiers.resting;
		if (n.__visual !== undefined) {
			light.replace(n.__visual, visual);
			if (focusId() === null && preview() === null) light.aim(visual, to);
		} else if (decorates()) light.comeIn(visual, to);
		else visual.opacity = to;
	}

	/** Which of the drawn marks the reader has put away: a node of a hidden type, and an edge to one or of a hidden predicate. */
	private putAway(): { node: (n: FGNode) => boolean; link: (l: FGLink) => boolean } {
		const { types, predicates } = this.deps.hidden();
		const [hiddenTypes, hiddenPredicates, nodeMap] = [new Set(types), new Set(predicates), this.deps.nodeMap()];
		const node = (n: FGNode | undefined): boolean => n !== undefined && hiddenTypes.has(n.type);
		return { node, link: (l) => hiddenPredicates.has(l.predicate) || node(nodeMap.get(linkEndId(l.source))) || node(nodeMap.get(linkEndId(l.target))) };
	}

	/** Draws a new edge and its label in the light of their focus tier at once: a layout change builds every edge again, and the reader sees the same edges. */
	lightEdge(l: FGLink): void {
		const state = this.linkTierOf()(l);
		const gone = this.putAway().link(l);
		const { color, opacity } = this.lineColorFor(l, state);
		if (l.__edge) {
			l.__edge.paint(color);
			l.__edge.opacity = gone ? 0 : opacity;
		}
		if (l.__label) l.__label.opacity = gone ? 0 : this.labelLight(state);
	}

	private labelLight(state: FocusState): number {
		return this.deps.edgeLabels() ? opacityFor(state, this.deps.edgeLabelTiers) : 0;
	}

	/** Register the arrival of a freshly-streamed node: the glow it wears for its first moments, so the eye finds where
	 *  the new record landed, and the cartoon grow-in, whose easing the magnify owns. The grow-in is decorative motion and
	 *  rests with the breath, so a newcomer then lands at its natural size. */
	seedNewcomerPop(n: FGNode): void {
		this.freshGlows.set(n, this.deps.now());
		if (!this.deps.decorates()) return;
		n.__k = 0.25;
		this.magnifyAnims.set(n, { from: 0.25, to: 1, start: this.deps.now() });
	}

	/** What is focused, while the graph draws it: a focus on a node that left the graph dims nothing. */
	private get focus(): string | null {
		const id = this.deps.focusId();
		return id !== null && this.deps.nodeMap().has(id) ? id : null;
	}

	/** What is previewed, while the graph draws a node it lights: the preview of a type the reader hides, with the pointer still on its chip,
	 *  leaves the graph as it is rather than dimming the whole of it. */
	private get preview(): TGraphPreview | null {
		const preview = this.deps.preview();
		if (preview !== null) for (const n of this.deps.nodeMap().values()) if (previewLights(preview, n)) return preview;
		return null;
	}

	/** How much a person needs each label now: of what is selected or hovered the most, and of what a preview, a search or a focus lights, or of an edge of what is chosen, more than of any other. */
	labelNeeds(): { node: (n: FGNode) => TLabelNeed; link: (l: FGLink) => TLabelNeed } {
		const [chosen, tierOf] = [new Set([this.deps.focusId(), this.deps.selectedId()]), this.tierOf()];
		return {
			node: (n) => (chosen.has(n.id) ? LABEL_NEED.chosen : isFullContrast(tierOf(n)) ? LABEL_NEED.lit : LABEL_NEED.none),
			link: (l) => (chosen.has(linkEndId(l.source)) || chosen.has(linkEndId(l.target)) ? LABEL_NEED.lit : LABEL_NEED.none),
		};
	}

	/** Each link's focus tier: incident edges go full, everything else dims; preview overrides (see focus-policy.ts). */
	private linkTierOf(): (l: FGLink) => FocusState {
		const { focus, preview } = this;
		const nodeMap = this.deps.nodeMap();
		const lit = (id: string): boolean => {
			const n = nodeMap.get(id);
			return preview !== null && n !== undefined && previewLights(preview, n);
		};
		return (l) =>
			focusStateFor({
				focusActive: focus !== null,
				isInFocus: linkEndId(l.source) === focus || linkEndId(l.target) === focus,
				previewActive: preview !== null,
				matchesPreview: previewLightsLink(l, lit),
			});
	}

	/** The colour and opacity an edge's line and arrowhead are drawn in: the full-contrast foreground when focused, the resting line
	 *  colour otherwise, at the opacity of the edge's focus tier. */
	lineColorFor(l: FGLink, state = this.linkTierOf()(l)): TEdgeColor {
		// A disjointness stands apart from every other edge, focused or not, since a claim it contradicts is refuted.
		const color = l.predicate === LinkRelations.DISJOINT_WITH.rel ? this.deps.disjointEdgeColor() : isFullContrast(state) ? this.deps.focusEdgeColor() : this.deps.edgeLineColor();
		return { color, opacity: opacityFor(state, this.deps.lineTiers) };
	}

	/** Each node's focus tier: under a preview what it lights is full and the rest dimmed, under a focus the focused node and
	 *  its neighbours are full and the rest dimmed, and without either every node rests. The drawn nodes and the reading of
	 *  the graph both read it. */
	tierOf(): (n: { id: string; type: string }) => FocusState {
		const { focus, preview } = this;
		const neighbours = focus === null ? null : neighboursOf(focus, this.deps.currentLinks());
		return (n) =>
			focusStateFor({
				focusActive: focus !== null,
				isInFocus: neighbours !== null && neighbours.has(n.id),
				previewActive: preview !== null,
				matchesPreview: preview !== null && previewLights(preview, n),
			});
	}

	/**
	 * Dim every node/edge/label except the focus node and its immediate neighbours, which stay lit. Sizing is scoped
	 * tightly: ONLY the focus node's chip pops, to a readable on-screen size, with an attention-getting overshoot:
	 * while neighbour chips and every edge label keep the size they rest at. So pointing at a hub dims the rest but never
	 * rescales the neighbourhood. Everything returns to full opacity and its resting scale without a focus.
	 */
	applyFocus(): void {
		const { focus, preview } = this;
		const nodeMap = this.deps.nodeMap();
		// One pass over links paints each edge's line and arrowhead and dims its label. It writes materials alone, so the layout doesn't move.
		const showEdgeLabels = this.deps.edgeLabels();
		const linkTierOf = this.linkTierOf();
		const away = this.putAway();
		for (const l of this.deps.currentLinks()) {
			const [state, gone] = [linkTierOf(l), away.link(l)];
			const { color, opacity } = this.lineColorFor(l, state);
			if (l.__edge) {
				l.__edge.paint(color);
				this.deps.light.aim(l.__edge, gone ? 0 : opacity);
			}
			const label = l.__label;
			if (label) {
				this.deps.light.aim(label, gone ? 0 : this.labelLight(state));
				if (showEdgeLabels) {
					const wantColor = isFullContrast(state) ? this.deps.focusEdgeColor() : this.deps.edgeLabelColor();
					if (label.color !== wantColor) label.color = wantColor;
				}
			}
		}
		const freshFocus = focus !== this.lastMagnifiedFocus; // a NEW focus fires the attention pop; a re-assert (theme/camera, same focus) does not
		this.lastMagnifiedFocus = focus;
		const selected = this.deps.selectedId(); // hoisted: it cannot change during the pass, and reading it takes a map lookup
		const tierOf = this.tierOf();
		for (const n of nodeMap.values()) {
			const state = tierOf(n);
			const gone = away.node(n);
			if (gone) this.freshGlows.delete(n); // its welcome ends with its light
			if (n.__visual) this.deps.light.aim(n.__visual, gone ? 0 : opacityFor(state, this.deps.nodeTiers)); // the visual owns how its concrete object dims (a chip's text fill, a sprite's material)
			n.__visual?.setHighlighted(!gone && (n.id === selected || this.freshGlows.has(n) || (preview !== null && previewLights(preview, n))), FULL_BURN); // the glow: the ACTIVE node, a newcomer, and a search's found nodes wear it
			const isFocus = n.id === focus;
			this.aimMagnify(n, isFocus, isFocus && freshFocus);
		}
		this.applyEnclosureFocus();
	}

	/** Group enclosures follow the node dimming: only a group holding a previewed node (or the focused node) stays lit. */
	applyEnclosureFocus(): void {
		const enclosures = this.deps.enclosures();
		if (enclosures.size === 0) return;
		const nodeMap = this.deps.nodeMap();
		const { focus, preview } = this;
		const focusNode = focus === null ? undefined : nodeMap.get(focus);
		const focusGroup = focusNode ? this.deps.groupOf(focusNode) : null;
		const litGroups = new Set(preview === null ? [] : [...nodeMap.values()].filter((n) => previewLights(preview, n)).map((n) => this.deps.groupOf(n)));
		for (const [key, e] of enclosures) {
			const state = focusStateFor({ focusActive: focusGroup !== null, isInFocus: key === focusGroup, previewActive: preview !== null, matchesPreview: litGroups.has(key) });
			this.deps.light.aim(e.label, opacityFor(state, this.deps.enclosureLabelTiers));
			this.deps.light.aim(e.boxMat, opacityFor(state, this.deps.enclosureFillTiers));
			this.deps.light.aim(e.edgeMat, opacityFor(state, this.deps.enclosureEdgeTiers));
		}
	}

	/** Aims a node's chip at the size it is drawn at now: a label the resting picture enlarges at the height it is read at, the focused node's
	 *  chip at the readable size it pops to, never below the size it rests at, and every other node's at its natural size. Returns whether its size is to change. */
	private aimMagnify(n: FGNode, isFocus: boolean, freshlyFocused: boolean): boolean {
		const readableAt = (targetPx: number): number => (isPlaced(n) ? this.readableK(n, chipTextHeight(n), targetPx) : NATURAL_K);
		const enlargedTo = this.enlarged.get(n.id);
		const resting = enlargedTo === undefined ? NATURAL_K : readableAt(enlargedTo);
		n.__restK = resting;
		const to = isFocus ? Math.max(resting, Math.min(readableAt(this.deps.focusTextPx()), MAX_MAGNIFY)) : resting;
		return this.setMagnifyTarget(n, to, isFocus, freshlyFocused);
	}

	/** The multiplier that renders text of `baseTextHeight` world units at targetPx on screen, from the camera
	 * distance at `pos` (via the camera's worldPerPx). Never below natural size, so an already-readable chip stays put. */
	private readableK(pos: XYZ, baseTextHeight: number, targetPx: number): number {
		const worldPerPx = this.deps.worldPerPx()(pos);
		if (worldPerPx === null) return NATURAL_K; // camera not ready: it doesn't pop (never a blind enlargement)
		return Math.max((targetPx * worldPerPx) / baseTextHeight, NATURAL_K);
	}

	/** Selects the labels the picture enlarges now that its marks rest, and aims each one it enlarges or no longer does. Returns whether one's size
	 *  is to change, which the scene draws. */
	enlargeReadable(): boolean {
		const was = this.enlarged;
		const drawn = this.deps.drawnLabels();
		this.enlarged = drawn === undefined ? new Map() : enlargedLabels(drawn.labels, drawn.canvas);
		return this.reaim(new Set([...was.keys(), ...this.enlarged.keys()]));
	}

	/** Holds each mark to the size at which its label's text is LARGEST_LABEL_PX high, from where the camera stands now, where the view limits its labels. */
	limitLabels(): void {
		const [limits, worldPerPxAt] = [this.deps.limitsLabels(), this.deps.worldPerPx()];
		for (const n of this.deps.nodeMap().values()) {
			const worldPerPx = limits && isPlaced(n) ? worldPerPxAt(n) : null;
			const most = worldPerPx === null ? undefined : (LARGEST_LABEL_PX * worldPerPx) / chipTextHeight(n);
			if (most === n.__mostK) continue;
			n.__mostK = most;
			this.drawSize(n);
		}
	}

	/** Draws the mark of `n` at its size now. */
	private drawSize(n: FGNode): void {
		const [mark, built, k] = [n.__visual?.object, n.__baseScale, drawnK(n)];
		if (mark && built) mark.scale.set(built.x * k, built.y * k, 1);
	}

	/** Re-aims the enlarged labels and the focus chip as the camera moves, so "readable" holds while zooming. Sampled from the rAF tick. */
	retargetMagnify(): void {
		const { focus } = this;
		this.reaim(new Set([...this.enlarged.keys(), ...(focus === null ? [] : [focus])]));
	}

	/** Aims each node `ids` names that the graph draws, and returns whether the size of one is to change. */
	private reaim(ids: ReadonlySet<string>): boolean {
		const { focus } = this;
		const nodeMap = this.deps.nodeMap();
		const changes = [...ids].map((id) => {
			const n = nodeMap.get(id);
			return n !== undefined && this.aimMagnify(n, id === focus, false);
		});
		return changes.includes(true);
	}

	/** Aims a node's magnify multiplier, which the rAF tick animates toward, and returns whether its size is to change. The text is an SDF, so it stays crisp at any scale. */
	private setMagnifyTarget(n: FGNode, to: number, focused: boolean, freshlyFocused: boolean): boolean {
		const sprite = n.__visual?.object;
		if (!sprite || !n.__baseScale) return false;
		sprite.renderOrder = focused ? FOCUS_RENDER_ORDER : this.enlarged.has(n.id) ? READABLE_RENDER_ORDER : NODE_RENDER_ORDER;
		const current = n.__k === undefined ? NATURAL_K : n.__k;
		const pending = this.magnifyAnims.get(n);
		const aimed = pending === undefined ? current : pending.to;
		const decorates = this.deps.decorates();
		if (Math.abs(aimed - to) < (focused ? FOCUS_SIZE_NEAR : READABLE_SIZE_NEAR)) {
			// Already at readable size: acknowledge focus with a pop up-and-back instead of a resize, where decoration runs.
			if (freshlyFocused && decorates) this.magnifyAnims.set(n, { from: current, to: current, start: this.deps.now(), pulse: true });
			return false;
		}
		if (!decorates) {
			// The size is what makes the chip readable; the easing to it is decoration. At rest the chip takes the size at
			// once, in the frame that draws the change.
			this.magnifyAnims.delete(n);
			n.__k = to;
			this.drawSize(n);
			return true;
		}
		this.magnifyAnims.set(n, { from: current, to, start: this.deps.now() });
		return true;
	}

	/** Breathe every worn glow each beat: the active node's for as long as it is active, each newcomer's until its
	 *  first moments end, one rhythm, one colour, one write per glowing node. Returns whether a frame is needed, so the
	 *  render loop draws it (a paused scene would freeze the breath mid-cycle, and an expiry the loop doesn't draw never
	 *  ends). With `pulsing` false the breath rests: each glow is drawn once at its fullest and held, and a frame is
	 *  needed only on the beat the set of worn glows changes. The scene's regulator selects which, from what a frame takes. */
	updateHighlight(pulsing: boolean): boolean {
		const now = this.deps.now();
		const id = this.deps.selectedId();
		const glowing = new Set<FGNode>();
		let ended = false;
		for (const [n, born] of this.freshGlows) {
			if (now - born > EFFECT_MS.welcome) {
				this.freshGlows.delete(n);
				if (n.id !== id) {
					n.__visual?.setHighlighted(false, FULL_BURN); // the glow ends with the welcome, unless the reader made it the active node
					ended = true;
				}
				continue;
			}
			if (n.__visual) glowing.add(n);
		}
		const selected = id ? this.deps.nodeMap().get(id) : undefined;
		if (selected?.__visual?.hasHighlight) glowing.add(selected);
		if (pulsing) {
			this.heldGlows = undefined;
			if (glowing.size === 0) return ended;
			const intensity = pulseAt(now);
			const color = glowColorAt(intensity, this.deps.glowRamp());
			for (const n of glowing) n.__visual?.setHighlighted(true, { intensity, color });
			return true;
		}
		const held = this.heldGlows;
		if (held && held.size === glowing.size && [...glowing].every((n) => held.has(n))) return ended;
		this.heldGlows = glowing;
		const color = glowColorAt(RESTING_INTENSITY, this.deps.glowRamp());
		for (const n of glowing) n.__visual?.setHighlighted(true, { intensity: RESTING_INTENSITY, color });
		return true;
	}

	/** How many newcomers still wear their welcome glow: each is drawn once more, when its welcome ends. */
	get welcoming(): number {
		return this.freshGlows.size;
	}

	/** Whether a magnify is easing, which the scene draws until it lands. */
	get magnifying(): boolean {
		return this.magnifyAnims.size > 0;
	}

	/** Animate magnify multipliers each frame: easeOutBack overshoots past the target and settles: the cartoon pop. */
	updateMagnify(): void {
		if (this.magnifyAnims.size === 0) return;
		const now = this.deps.now();
		const decorates = this.deps.decorates();
		for (const [n, a] of this.magnifyAnims) {
			if (!n.__visual?.object || !n.__baseScale) {
				// A grow-in is seeded before the lib builds the sprite, wait briefly; drop only if it never appears.
				if (now - a.start > 2000) this.magnifyAnims.delete(n);
				continue;
			}
			const t = decorates ? Math.min((now - a.start) / EFFECT_MS.magnify, 1) : 1;
			let k = a.from + (a.to - a.from) * easeOutBack(t);
			if (a.pulse) k += PULSE_AMP * Math.sin(Math.PI * t); // up and back, acknowledgement without a resize
			n.__k = k;
			this.drawSize(n);
			if (t >= 1) {
				n.__k = a.to;
				this.magnifyAnims.delete(n);
			}
		}
	}
}
