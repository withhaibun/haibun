/**
 * The glow a freshly-streamed node wears: seeded at arrival, breathing on the shared rhythm, gone after its first
 * moments: unless the reader made the newcomer the active node, whose glow the selection owns for as long as it is
 * active. Driven through updateHighlight, the same per-frame pass the active node's breath rides.
 */
import { EFFECT_MS } from "../domains/effects.js";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { PolymorphicFocus, type FocusDeps } from "./focus-controller.js";
import { FULL_BURN } from "../derivations/highlight.js";
import { LightTween } from "../machines/light-tween.js";
import type { FGNode } from "../domains/graph-types.js";
import type { NodeVisual } from "../domains/graph-types.js";
import type { TGraphPreview } from "../derivations/focus-policy.js";

/** The light of marks that take their aim at once. */
const still = (): LightTween =>
	new LightTween(
		() => 0,
		() => false,
	);

function stubVisual(): NodeVisual & { burns: number } {
	const v = {
		object: {} as never,
		onLanes: false,
		covers: () => false,
		hasHighlight: false,
		labels: [],
		burns: 0,
		opacity: 1,
		setHighlighted(on: boolean, glow?: unknown) {
			v.hasHighlight = on;
			if (on && glow) v.burns++;
		},
		faceCamera: () => undefined,
		drawn: () => ({ right: [0, 0] as const, up: [0, 0] as const }),
	};
	return v as NodeVisual & { burns: number };
}

function harness(selected: string | null = null, decorates = true) {
	const visual = stubVisual();
	const n: FGNode = { id: "n1", name: "n1", type: "Note", __visual: visual };
	const deps = {
		now: () => performance.now(),
		selectedId: () => selected,
		nodeMap: () => new Map([[n.id, n]]),
		glowRamp: () => ["#ffffff", "#ffcc88"],
		decorates: () => decorates,
	} as unknown as FocusDeps;
	return { focus: new PolymorphicFocus(deps), n, visual };
}

describe("the glow a newcomer wears", () => {
	beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
	afterEach(() => vi.useRealTimers());

	it("burns from arrival, breathing on the shared rhythm, and keeps the loop drawing", () => {
		const { focus, n, visual } = harness();
		focus.seedNewcomerPop(n);
		expect(focus.updateHighlight(true), "a breathing glow keeps the render loop awake").toBe(true);
		expect(visual.hasHighlight).toBe(true);
		expect(visual.burns).toBeGreaterThan(0);
	});

	it("ends with the welcome: after its first moments the glow is taken off in one drawn frame, then the scene doesn't keep drawing for it", () => {
		const { focus, n, visual } = harness();
		focus.seedNewcomerPop(n);
		focus.updateHighlight(true);
		vi.advanceTimersByTime(EFFECT_MS.welcome + 100);
		expect(focus.updateHighlight(true), "the beat that ends the welcome draws the glow off").toBe(true);
		expect(visual.hasHighlight).toBe(false);
		expect(focus.updateHighlight(true), "an expired welcome doesn't breathe").toBe(false);
	});

	it("hands the glow to the selection where the reader chose the newcomer: expiry never strips the active node", () => {
		const { focus, n, visual } = harness("n1");
		focus.seedNewcomerPop(n);
		focus.updateHighlight(true);
		vi.advanceTimersByTime(EFFECT_MS.welcome + 100);
		expect(focus.updateHighlight(true), "the active node's breath goes on").toBe(true);
		expect(visual.hasHighlight).toBe(true);
	});
});

describe("a newcomer's grow-in", () => {
	it("runs where decoration runs, and the scene draws it until it lands", () => {
		const { focus, n } = harness();
		focus.seedNewcomerPop(n);
		expect(n.__k, "it starts small").toBe(0.25);
		expect(focus.magnifying).toBe(true);
	});

	it("rests with the breath: the newcomer lands at its natural size, wearing its glow, and a frame isn't left to draw", () => {
		const { focus, n, visual } = harness(null, false);
		focus.seedNewcomerPop(n);
		expect(n.__k, "the node doesn't start shrunk").toBeUndefined();
		expect(focus.magnifying, "an easing doesn't keep the scene drawing").toBe(false);
		expect(focus.updateHighlight(false), "the glow is drawn once").toBe(true);
		expect(visual.hasHighlight).toBe(true);
	});
});

describe("the focus magnify", () => {
	/** A focused chip a camera sees too far away to read, so it magnifies to be read. */
	function focused(decorates: () => boolean) {
		const scaled: number[][] = [];
		const n = {
			id: "n1",
			type: "Note",
			x: 0,
			y: 0,
			z: 0,
			__k: 1,
			__baseScale: { x: 1, y: 1 },
			__visual: { object: { renderOrder: 0, scale: { set: (...xyz: number[]) => scaled.push(xyz) } } },
		} as unknown as FGNode;
		const deps = {
			now: () => performance.now(),
			focusId: () => "n1",
			nodeMap: () => new Map([[n.id, n]]),
			worldPerPx: () => () => 1,
			focusTextPx: () => 20,
			decorates,
		} as unknown as FocusDeps;
		return { focus: new PolymorphicFocus(deps), n, scaled };
	}

	it("eases the focused chip to its readable size where decoration runs", () => {
		const { focus, n } = focused(() => true);
		focus.retargetMagnify();
		expect(focus.magnifying, "the scene draws the easing").toBe(true);
		expect(n.__k, "not there yet").toBe(1);
	});

	it("gives the focused chip its readable size at once where decoration rests, without a frame to draw after", () => {
		const { focus, n, scaled } = focused(() => false);
		focus.retargetMagnify();
		expect(focus.magnifying).toBe(false);
		expect(n.__k).toBeGreaterThan(1);
		expect(scaled.at(-1), "the sprite takes the size").toEqual([n.__k, n.__k, 1]);
	});

	it("finishes an active size change when decorative motion is disabled", () => {
		let decorates = true;
		const { focus, n, scaled } = focused(() => decorates);
		focus.retargetMagnify();
		decorates = false;
		focus.updateMagnify();
		expect(focus.magnifying).toBe(false);
		expect(n.__k).toBeGreaterThan(1);
		expect(scaled.at(-1)).toEqual([n.__k, n.__k, 1]);
	});
});

describe("the breath at rest", () => {
	beforeEach(() => vi.useFakeTimers({ toFake: ["performance"] }));
	afterEach(() => vi.useRealTimers());

	function active() {
		const h = harness("n1");
		h.visual.setHighlighted(true, FULL_BURN); // applyFocus gave the active node its glow
		h.visual.burns = 0;
		return h;
	}

	it("draws the active node's glow once, held at its fullest, and doesn't request further frames", () => {
		const { focus, visual } = active();
		expect(focus.updateHighlight(false), "the beat that holds the glow draws it").toBe(true);
		expect(visual.burns).toBe(1);
		for (let beat = 0; beat < 20; beat++) {
			vi.advanceTimersByTime(100);
			expect(focus.updateHighlight(false), "a held glow doesn't take a frame").toBe(false);
		}
		expect(visual.burns, "written once").toBe(1);
	});

	it("breathes again when the pulse returns, and holds again when it rests", () => {
		const { focus, visual } = active();
		focus.updateHighlight(false);
		expect(focus.updateHighlight(true), "breathing requests a frame each beat").toBe(true);
		expect(focus.updateHighlight(true)).toBe(true);
		expect(visual.burns).toBe(3);
		expect(focus.updateHighlight(false), "resting again draws the held glow once").toBe(true);
		expect(focus.updateHighlight(false)).toBe(false);
	});

	it("at rest, a newcomer's glow is drawn when it arrives and drawn off when its welcome ends, and isn't drawn between", () => {
		const { focus, n, visual } = harness();
		focus.seedNewcomerPop(n);
		expect(focus.updateHighlight(false), "the arrival draws the glow").toBe(true);
		expect(visual.burns).toBe(1);
		vi.advanceTimersByTime(EFFECT_MS.welcome / 2);
		expect(focus.updateHighlight(false), "held").toBe(false);
		vi.advanceTimersByTime(EFFECT_MS.welcome);
		expect(focus.updateHighlight(false), "the welcome's end draws the glow off").toBe(true);
		expect(visual.hasHighlight).toBe(false);
		expect(focus.updateHighlight(false)).toBe(false);
	});
});

describe("the groups a preview lights", () => {
	/** Two nodes grouped by the party they are attributed to, each group's enclosure dimming as the nodes do. */
	function grouped() {
		const nodes = [
			{ id: "a", name: "a", type: "Email", properties: { party: "alice" } },
			{ id: "b", name: "b", type: "Person", properties: { party: "bob" } },
		] as unknown as FGNode[];
		const enclosure = () => ({ boxMat: { opacity: 1 }, edgeMat: { opacity: 1 }, label: {} });
		const enclosures = new Map([
			["alice", enclosure()],
			["bob", enclosure()],
		]);
		let preview: TGraphPreview | null = null;
		const tiers = { full: 1, dimmed: 0.1, resting: 0.5 };
		const deps = {
			focusId: () => null,
			preview: () => preview,
			groupOf: (n: FGNode) => String(n.properties?.party),
			nodeMap: () => new Map(nodes.map((n) => [n.id, n])),
			enclosures: () => enclosures,
			light: still(),
			enclosureLabelTiers: tiers,
			enclosureFillTiers: tiers,
			enclosureEdgeTiers: tiers,
		} as unknown as FocusDeps;
		const focus = new PolymorphicFocus(deps);
		const lit = (next: TGraphPreview): string[] => {
			preview = next;
			focus.applyEnclosureFocus();
			return [...enclosures].filter(([, e]) => e.boxMat.opacity === tiers.full).map(([group]) => group);
		};
		return { lit };
	}

	it("lights the group holding a previewed node, whether the preview names a type or the nodes, under any grouping", () => {
		const { lit } = grouped();
		expect(lit({ type: "Person" }), "a type preview, grouped by party").toEqual(["bob"]);
		expect(lit({ subjects: new Set(["a"]) }), "a preview of nodes").toEqual(["alice"]);
	});
});
