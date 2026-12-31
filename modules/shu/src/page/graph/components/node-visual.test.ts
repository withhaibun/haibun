/** What a node's visual states for the scene to draw: its flat parts, as numbers, and its labels. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { NodeMark } from "../domains/graph-scene.js";
import type { MarkLabel } from "../domains/graph-types.js";
import { GANTT_BAR_H, GANTT_LABEL_INSET, GANTT_MIN_BAR_W } from "../derivations/gantt-layout.js";
import { FULL_BURN } from "../derivations/highlight.js";
import type { TInstancedMark } from "./instanced-marks.js";
import { LANE_PLANE, nodeVisualOf, type NodeThree, type TNodeLook, unimplementedMarkRefusal } from "./node-visual.js";
import { type SceneLabel, SceneLabels } from "./scene-labels.js";
import type { InstancedVisual } from "./scene-marks.js";
import { INITIAL_PALETTE, markColors } from "./scene-theme.js";

const PALETTE = { ...INITIAL_PALETTE, sceneText: "#eee" };
const HIGHLIGHTED = { fill: "#000", text: "#fff", outline: "#f00" };
const COLORS = markColors(PALETTE, "colour:Task");
const chipMark = (over: Partial<NodeMark> = {}): NodeMark => ({ id: "a", type: "Task", kind: "chip", label: "Alice", color: "colour:Task", ...over });
const barMark = (zExtent: number, over: Partial<NodeMark> = {}): NodeMark => chipMark({ kind: "box", label: "Design the row", zExtent, ...over });
const visualOf = (mark: NodeMark, over: Partial<TNodeLook> = {}) =>
	nodeVisualOf(mark, mark.label, THREE as unknown as NodeThree, {
		palette: PALETTE,
		highlightColor: "#fc0",
		showLabel: true,
		headerLabel: false,
		flat: false,
		centred: false,
		labels: new SceneLabels(
			(text) => ({ w: text.length / 2, h: 1 }),
			() => undefined,
		),
		...over,
	});
/** The parts of a visual, each with its order in the scene. */
const partsOf = ({ parts }: InstancedVisual) => parts.map(({ mark, order }) => ({ ...(mark as Required<TInstancedMark>), order }));
const labelsOf = ({ labels }: { labels: readonly MarkLabel[] }) => labels as readonly SceneLabel[];
const FRONT = { x: 0, y: 0, z: -1 };

describe("a chip", () => {
	it("draws its edge, then its body, then its badge, under its texts, and all in the order the focus gives the chip", () => {
		const chip = visualOf(chipMark());
		const [edge, body, badge] = partsOf(chip);
		expect([edge?.color, body?.color, badge?.color]).toEqual([COLORS.outline, COLORS.fill, PALETTE.badgeOf("colour:Task").surface]);
		chip.object.renderOrder = 22;
		expect(chip.changes(FRONT)).toBe("batches");
		expect(partsOf(chip).map(({ order }) => order)).toEqual([21, 21, 21].map((within) => ({ group: 22, within })));
		expect(labelsOf(chip).map(({ text, look }) => [text, look.renderOrder])).toEqual([
			["T", 23],
			["Alice", 22],
		]);
		expect(edge?.scale.x, "the edge shows past the body").toBeGreaterThan(body?.scale.x ?? Number.NaN);
	});

	it("is sized by what its text takes, whether or not the picture draws the text", () => {
		const reach = (label: string) => {
			const chip = visualOf(chipMark({ label }));
			return [chip.drawn().right[1], labelsOf(chip).at(-1)?.bounds[2] ?? Number.NaN] as const;
		};
		const [short, long] = [reach("Al"), reach("Alice of the long name")];
		expect(long[0] - short[0]).toBeCloseTo(long[1] - short[1]);
		expect(long[0]).toBeGreaterThan(short[0]);
	});

	it("stands with its middle on its point where a layout places boxes, its texts moved with it", () => {
		const label = "Alice\nof the long name\nand her role";
		const [chip, centred] = [visualOf(chipMark({ label })), visualOf(chipMark({ label }), { centred: true })];
		const { right, up } = centred.drawn();
		expect([right[0] + right[1], up[0] + up[1]].map((middle) => Math.abs(middle))).toEqual([expect.closeTo(0), expect.closeTo(0)]);
		const within = (visual: typeof chip) => (labelsOf(visual).at(-1)?.at.x ?? Number.NaN) - visual.drawn().right[0];
		expect(within(centred)).toBeCloseTo(within(chip));
	});

	it("without labels keeps its centred type initials badge, and drops labels for a lozenge", () => {
		const chip = visualOf(chipMark(), { showLabel: false });
		const [edge, fill] = partsOf(chip);
		const [initials] = labelsOf(chip);
		expect([labelsOf(chip).length, partsOf(chip).length]).toEqual([1, 2]);
		expect(partsOf(chip).every(({ offset }) => offset.x === 0 && offset.y === 0)).toBe(true);
		expect([edge?.color, fill?.color]).toEqual([COLORS.outline, PALETTE.badgeOf("colour:Task").surface]);
		expect([initials?.text, initials?.at, initials?.look.anchor, initials?.color]).toEqual([
			"T",
			{ x: 0, y: 0, z: 0 },
			{ x: "center", y: "middle" },
			PALETTE.badgeOf("colour:Task").text,
		]);
		const highlighted = visualOf(chipMark(), { showLabel: false, palette: { ...PALETTE, highlighted: HIGHLIGHTED } });
		highlighted.setHighlighted(true, FULL_BURN);
		expect([partsOf(highlighted)[1]?.color, partsOf(highlighted)[2]?.color, labelsOf(highlighted)[0]?.color]).toEqual([HIGHLIGHTED.outline, HIGHLIGHTED.fill, HIGHLIGHTED.text]);
		highlighted.setHighlighted(false, FULL_BURN);
		expect([partsOf(highlighted)[0]?.color, partsOf(highlighted)[1]?.color, labelsOf(highlighted)[0]?.color]).toEqual([
			COLORS.outline,
			PALETTE.badgeOf("colour:Task").surface,
			PALETTE.badgeOf("colour:Task").text,
		]);
		const lozenge = visualOf(chipMark({ kind: "lozenge" }), { showLabel: false });
		expect(labelsOf(lozenge).length).toBe(0);
	});

	it("takes its place, its size and the camera's turn from its object, so what moves the object moves its parts", () => {
		const chip = visualOf(chipMark(), { showLabel: false });
		expect(chip.changes(FRONT)).toBe("batches");
		expect(chip.changes(FRONT)).toBe("none");
		chip.object.position.set(5, 6, 0);
		expect(chip.changes(FRONT), "it moves across the picture").toBe("parts");
		chip.object.position.set(5, 6, 9);
		expect(chip.changes(FRONT), "it comes nearer, so it may be drawn over others").toBe("batches");
		chip.object.scale.set(2, 2, 1);
		expect(chip.changes(FRONT)).toBe("parts");
		chip.faceCamera(new THREE.Quaternion(0, 1, 0, 0));
		expect(chip.changes(FRONT)).toBe("parts");
		const [part] = partsOf(chip);
		expect([{ ...part?.position }, part?.k, part?.quaternion.y]).toMatchObject([{ x: 5, y: 6, z: 9 }, { x: 2, y: 2 }, 1]);
	});

	it("is covered on its body, at the size it is picked at", () => {
		const chip = visualOf(chipMark(), { showLabel: false });
		const half = (partsOf(chip)[1]?.scale.x ?? Number.NaN) / 2;
		expect([chip.covers(half - 0.01, 0, 1), chip.covers(half + 0.01, 0, 1), chip.covers(half + 0.01, 0, 2)]).toEqual([true, false, true]);
	});

	it("dims every part and text together", () => {
		const chip = visualOf(chipMark());
		chip.opacity = 0.25;
		expect([...partsOf(chip).map(({ light }) => light), ...labelsOf(chip).map(({ opacity }) => opacity)]).toEqual([0.25, 0.25, 0.25, 0.25, 0.25]);
	});
});

describe("a lozenge", () => {
	it("is centred on its point with pointed ends, outlined by a line on it, and faded alone where it is faint, its name whole in the scene's text colour", () => {
		for (const faint of [false, true]) {
			const lozenge = visualOf(chipMark({ kind: "lozenge", faint }));
			const [body, edge] = partsOf(lozenge);
			expect([body?.offset, body?.cap, edge?.cap]).toEqual([{ x: 0, y: 0 }, edge?.cap, body?.cap]);
			expect(body?.cap).toBeGreaterThan(0);
			expect(edge?.line).toBeGreaterThan(0);
			expect((body?.light ?? 1) < 1).toBe(faint);
			const [name] = labelsOf(lozenge);
			expect([labelsOf(lozenge).length, name?.text, name?.color, name?.opacity ?? 1]).toEqual([1, "Alice", faint ? PALETTE.sceneText : COLORS.text, 1]);
		}
	});
});

describe("a bar", () => {
	it("spans its time on the plane of the lanes, outlined one pixel wide, with its name from its start over its fill and its outline", () => {
		const bar = visualOf(barMark(40));
		const [fill, edge] = partsOf(bar);
		for (const part of [fill, edge]) expect(part).toMatchObject({ scale: { x: 40, y: GANTT_BAR_H, z: 1 }, quaternion: LANE_PLANE });
		expect([fill?.color, edge?.color, edge?.line]).toEqual([COLORS.fill, COLORS.outline, -1]);
		const right = new THREE.Vector3(1, 0, 0).applyQuaternion(new THREE.Quaternion(LANE_PLANE.x, LANE_PLANE.y, LANE_PLANE.z, LANE_PLANE.w));
		expect(right.z, "the plane's right is later time").toBeCloseTo(1);
		const [name] = labelsOf(bar);
		expect([name?.at.z, name?.look.anchor.x, name?.color, name?.halo]).toEqual([-20 + GANTT_LABEL_INSET, "left", COLORS.text, COLORS.fill]);
		expect(name?.look.renderOrder).toBeGreaterThan(edge?.order.within ?? Number.NaN);
	});

	it("is drawn at each place its mark repeats, each with its name, and is covered at each", () => {
		const bar = visualOf(barMark(40, { repeats: [{ dy: -14, dz: 80, zExtent: 20 }] }));
		expect(partsOf(bar).map(({ offset, scale }) => [offset.x, offset.y, scale.x])).toEqual([
			[0, 0, 40],
			[0, 0, 40],
			[80, -14, 20],
			[80, -14, 20],
		]);
		expect(labelsOf(bar).map(({ at }) => [at.y, at.z])).toEqual([
			[0, -20 + GANTT_LABEL_INSET],
			[-14, 70 + GANTT_LABEL_INSET],
		]);
		expect([bar.covers(85, -14, 1), bar.covers(85, 0, 1)]).toEqual([true, false]);
		expect(bar.drawn()).toMatchObject({ up: [-14 - GANTT_BAR_H / 2, GANTT_BAR_H / 2] });
	});

	it("is never shorter than the least a reader can press, and draws no name where the labels are hidden", () => {
		const bar = visualOf(barMark(0), { showLabel: false });
		expect([partsOf(bar)[0]?.scale.x, labelsOf(bar)]).toEqual([GANTT_MIN_BAR_W, []]);
	});

	it("heads a lifeline with an upright name centred over its start", () => {
		const [name] = labelsOf(visualOf(barMark(40), { headerLabel: true }));
		expect([name?.look.anchor, name?.at.z]).toEqual([{ x: "center", y: "bottom" }, -20]);
	});

	it("stands on its lane whichever way the camera looks, and grows with its focus across its lane, never along its time", () => {
		const bar = visualOf(barMark(40));
		bar.changes(FRONT);
		bar.object.scale.set(1.4, 1.4, 1);
		bar.object.renderOrder = 22;
		bar.changes(FRONT);
		expect(partsOf(bar).map(({ k, quaternion, order }) => [k, quaternion, order])).toEqual([
			[{ x: 1, y: 1.4 }, LANE_PLANE, { group: 0, within: 22 }],
			[{ x: 1, y: 1.4 }, LANE_PLANE, { group: 0, within: 21 }],
		]);
	});
});

describe("a highlighted mark", () => {
	it.each([
		["a chip", chipMark()],
		["a bar", barMark(40)],
		["a lozenge", chipMark({ kind: "lozenge" })],
	])("%s wears a glow behind it that reaches past it on every side alike, burns in the colour stated, and goes", (_kind, mark) => {
		const visual = visualOf(mark);
		visual.setHighlighted(true, FULL_BURN);
		const [glow, face] = partsOf(visual);
		expect(glow).toMatchObject({ soft: true, color: "#fc0", light: 1, order: { within: 19 } });
		expect(glow?.scale.x).toBeGreaterThan(face?.scale.x ?? Number.NaN);
		visual.changes(FRONT);
		visual.setHighlighted(true, { intensity: 0.5, color: "#abc" });
		expect(visual.changes(FRONT), "a breath writes the glow where it stands").toBe("parts");
		expect([partsOf(visual)[0]?.color, partsOf(visual)[0]?.light]).toEqual(["#abc", 0.5]);
		visual.setHighlighted(false, FULL_BURN);
		expect([visual.hasHighlight, partsOf(visual).some(({ soft }) => soft)]).toEqual([false, false]);
	});

	it("is drawn in the colours the palette states for it, and in its own again after", () => {
		for (const mark of [chipMark(), barMark(40)]) {
			const visual = visualOf(mark, { palette: { ...PALETTE, highlighted: HIGHLIGHTED } });
			const colors = () => [new Set(partsOf(visual).flatMap(({ color, soft }) => (soft ? [] : [color]))), labelsOf(visual).at(-1)?.color];
			const own = colors();
			visual.setHighlighted(true, FULL_BURN);
			const [shapes, text] = colors() as [Set<string>, string];
			expect([shapes.has(HIGHLIGHTED.fill), shapes.has(HIGHLIGHTED.outline), text]).toEqual([true, true, HIGHLIGHTED.text]);
			visual.setHighlighted(false, FULL_BURN);
			expect(colors()).toEqual(own);
		}
	});
});

it("refuses a kind of mark it doesn't draw", () => {
	expect(() => visualOf(chipMark({ kind: "mesh" }))).toThrow(unimplementedMarkRefusal("mesh"));
});
