import { describe, expect, it, vi } from "vitest";

/** The measurements requested of troika's worker, landed by the test in the order it chooses. */
const landings: (() => void)[] = [];
vi.mock("troika-three-text", () => ({
	configureTextBuilder: () => undefined,
	Text: class {
		material = {};
		position = { x: 0 };
		quaternion = { copy: () => undefined };
		fillOpacity = 1;
		outlineOpacity = 1;
		visible = true;
		textRenderInfo = { blockBounds: [0, -1, 4, 0] };
		sync(landed?: () => void) {
			if (landed) landings.push(landed);
		}
		dispose() {
			return undefined;
		}
	},
}));

import { compactChipGeometry, makeTroikaChip, makeTroikaText, type ChipThree } from "./troika-label.js";

/** A scene object as the chip builds one; a constructor returning an object makes `new` return it. */
function part() {
	const scaled: number[][] = [];
	const positioned: number[][] = [];
	return {
		renderOrder: 0,
		scale: { set: (...v: number[]) => scaled.push(v) },
		position: { x: 0, set: (...v: number[]) => positioned.push(v) },
		add: () => undefined,
		scaled,
		positioned,
	};
}
function material() {
	return { opacity: 1, transparent: true };
}
const three = { Group: part, Mesh: part, PlaneGeometry: part, MeshBasicMaterial: material } as unknown as ChipThree;
const deps = { fontSize: 10, renderOrder: 0, textColor: "#000", borderColor: "#000", badge: { surface: "#fff", text: "#000" }, highlightColor: "#fc0", showLabel: true };

describe("a chip's measured text", () => {
	it("is laying out until its label and its badge have both landed, and each landing requests a frame", () => {
		landings.length = 0;
		const laidOut = vi.fn();
		const chip = makeTroikaChip("label", "#fff", three, { ...deps, avatar: "AB", laidOut });
		expect(landings, "the badge and the label are measured").toHaveLength(2);
		expect(chip.layingOut).toBe(true);
		landings.shift()?.();
		expect(chip.layingOut, "the label is still to land").toBe(true);
		landings.shift()?.();
		expect(chip.layingOut).toBe(false);
		expect(laidOut).toHaveBeenCalledTimes(2);
	});

	it("without a badge, is laid out once its label lands", () => {
		landings.length = 0;
		const chip = makeTroikaChip("label", "#fff", three, { ...deps, laidOut: () => undefined });
		expect(chip.layingOut).toBe(true);
		landings.shift()?.();
		expect(chip.layingOut).toBe(false);
	});

	it("without labels, sizes a compact marker synchronously without queuing troika work", () => {
		landings.length = 0;
		const chip = makeTroikaChip("label", "#fff", three, { ...deps, avatar: "AB", showLabel: false, laidOut: () => undefined });
		expect(landings).toHaveLength(0);
		expect(chip.layingOut).toBe(false);
		const expected = compactChipGeometry(deps.fontSize);
		const pick = chip.pickTarget as unknown as { scaled: number[][]; positioned: number[][] };
		expect(pick.scaled.at(-1)).toEqual([expected.w, expected.h, 1]);
		expect(pick.positioned.at(-1)).toEqual([0, 0, 0]);
		chip.opacity = 0.25;
		expect(chip.opacity).toBe(0.25);
	});
});

describe("a plain text label", () => {
	it("is drawn once its measured text arrives, so a resting scene, as a calendar's headings and ruler, shows it", () => {
		let drawn = 0;
		landings.length = 0;
		makeTroikaText("12-10", { fontSize: 2, color: "#fff", renderOrder: 15, anchor: { x: "center", y: "middle" }, emphasis: false, laidOut: () => drawn++ });
		for (const landed of landings) landed();
		expect(drawn).toBe(1);
	});

	it("hides its mesh at zero opacity and reveals it when opacity turns positive", () => {
		const label = makeTroikaText("predicate", { fontSize: 2, color: "#fff", renderOrder: 15, anchor: { x: "center", y: "middle" }, emphasis: false, laidOut: () => undefined });
		const obj = label.object as unknown as { visible: boolean };
		expect(obj.visible).toBe(true);
		label.opacity = 0;
		expect(label.opacity).toBe(0);
		expect(obj.visible).toBe(false);
		label.opacity = 0.25;
		expect(label.opacity).toBe(0.25);
		expect(obj.visible).toBe(true);
	});
});
