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
		children: unknown[] = [];
		add(child: unknown) {
			this.children.push(child);
		}
		sync(landed?: () => void) {
			if (landed) landings.push(landed);
		}
		dispose() {
			return undefined;
		}
	},
}));

import {
	compactChipGeometry,
	configureLabelFonts,
	fittedLength,
	LABEL_ELLIPSIS,
	leastLength,
	makeTroikaChip,
	makeTroikaText,
	plateGeometry,
	type ChipThree,
	CHIP_ANCHOR,
} from "./troika-label.js";
import { carriedLabelFont } from "../../../derivations/carried-label-font.js";
import { slowOver } from "@haibun/core/lib/test/linear-time.js";
import { TASK_STATE_MARKS } from "../../derivations/status-mark.js";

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
const deps = {
	fontSize: 10,
	renderOrder: 0,
	textColor: "#000",
	borderColor: "#000",
	badge: { surface: "#fff", text: "#000" },
	highlightColor: "#fc0",
	highlighted: undefined,
	showLabel: true,
	anchor: CHIP_ANCHOR,
};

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

	it("draws its halo in the colour set, so recoloured text stays apart from the fill it stands on, and a label drawn without a halo refuses one", () => {
		const base = { fontSize: 2, color: "#000", renderOrder: 15, anchor: { x: "center", y: "middle" }, emphasis: false, laidOut: () => undefined } as const;
		const label = makeTroikaText("Stage 3", { ...base, halo: "#fff" });
		const drawn = label.object as unknown as { outlineColor: string };
		expect(drawn.outlineColor).toBe("#fff");
		label.color = "#fff";
		label.halo = "#000";
		expect([label.halo, drawn.outlineColor]).toEqual(["#000", "#000"]);
		const plain = makeTroikaText("predicate", base);
		expect(plain.halo).toBeUndefined();
		expect(() => {
			plain.halo = "#000";
		}).toThrow(/without a halo/);
	});
});

/** Lays out the text `t` as troika would in a font where each character is 1 unit wide and the ellipsis is 2. */
const laidOutByCharacter = (t: { text: string }) => {
	const widths = Array.from(t.text, (c) => (c === LABEL_ELLIPSIS ? 2 : 1));
	const ends = widths.map((_, i) => widths.slice(0, i + 1).reduce((a, b) => a + b, 0));
	return { blockBounds: [0, -1, ends.at(-1) ?? 0, 0], caretPositions: Float32Array.from(ends.flatMap((end, i) => [end - (widths[i] ?? 0), end, -1, 0])) };
};
const cutLabel = (content: string, fit: number) => {
	landings.length = 0;
	const label = makeTroikaText(content, { fontSize: 1, color: "#fff", renderOrder: 15, anchor: { x: "left", y: "middle" }, emphasis: false, laidOut: () => undefined, fit });
	Object.defineProperty(label.object, "textRenderInfo", {
		get: function (this: { text: string }) {
			return laidOutByCharacter(this);
		},
	});
	for (const landed of landings) landed();
	return { label, drawn: (label.object as unknown as { text: string }).text };
};

describe("a label cut to its mark's width", () => {
	it("keeps the characters whose end, with the ellipsis after them, is within the width", () => {
		expect(fittedLength([1, 2, 3, 4, 5], 4, 1)).toBe(3);
		expect(fittedLength([1, 2, 3], 10, 1)).toBe(3);
		expect(fittedLength([1, 2, 3], 0.5, 1)).toBe(0);
	});

	it("is drawn whole where it fits", () => {
		expect(cutLabel("abcdef", 6).drawn).toBe("abcdef");
	});

	it("ends with an ellipsis within the width, measured again until it fits, and still holds its whole text", () => {
		const { label, drawn } = cutLabel("ab cd ef ghij", 12);
		expect(drawn).toBe(`ab cd ef g${LABEL_ELLIPSIS}`);
		expect(label.bounds?.[2]).toBe(12);
		expect(label.text).toBe("ab cd ef ghij");
	});

	it("keeps its first words past a width too narrow for them", () => {
		expect(cutLabel("Write the plan row for labels", 4).drawn).toBe(`Write the plan${LABEL_ELLIPSIS}`);
		expect(cutLabel("Write the plan row for labels", 0).drawn).toBe(`Write the plan${LABEL_ELLIPSIS}`);
	});

	it("reads a long name in linear time, whatever marks it holds", () => {
		expect(slowOver(leastLength, ["=", "- ", "a", " "])).toEqual([]);
	});

	it("doesn't count a mark before the name as a word", () => {
		expect(cutLabel("\u25B6 Write the plan row", 1).drawn).toBe(`\u25B6 Write the plan${LABEL_ELLIPSIS}`);
	});

	it("draws a name of no more words than that whole, however narrow the width", () => {
		expect(cutLabel("abcdefghij", 1).drawn).toBe("abcdefghij");
		expect(cutLabel("Stage one", 2).drawn).toBe("Stage one");
	});
});

describe("a label's plate", () => {
	it("is sized to the measured text with a margin on every side, and centred on it", () => {
		expect(plateGeometry([0, -1, 4, 0], 10)).toEqual({ w: 4 + 2.4, h: 1 + 2.4, cx: 2, cy: -0.5 });
	});

	it("is drawn behind the text once it is measured, and dims with it", () => {
		landings.length = 0;
		const label = makeTroikaText("bar", {
			fontSize: 10,
			color: "#fff",
			renderOrder: 23,
			anchor: { x: "left", y: "middle" },
			emphasis: false,
			laidOut: () => undefined,
			plate: {
				three: {
					...three,
					Mesh: function (_geometry: unknown, material: unknown) {
						return { ...part(), material };
					},
				} as unknown as ChipThree,
				color: "#000",
				renderOrder: 22,
			},
		});
		const [plate] = (label.object as unknown as { children: (ReturnType<typeof part> & { material: unknown })[] }).children;
		expect(plate?.renderOrder).toBe(22);
		expect(plate?.scaled.at(-1), "held at zero size until measured").toEqual([0, 0, 1]);
		for (const landed of landings) landed();
		expect(plate?.scaled.at(-1)).toEqual([4 + 2.4, 1 + 2.4, 1]);
		label.opacity = 0.25;
		expect(plate?.material).toMatchObject({ opacity: 0.25 });
	});
});

describe("a label on a page that carries its fonts", () => {
	it("draws the symbol of a task's state from the symbols' font, and any other character the fonts lack as the replacement character", () => {
		const symbol = TASK_STATE_MARKS.unblocked.symbol.glyph;
		const fonts = carriedLabelFont(new Uint8Array([1]).buffer, "U+0000-00FF", { font: new Uint8Array([2]).buffer, points: [symbol.codePointAt(0) ?? 0] });
		configureLabelFonts(fonts);
		try {
			const drawn = makeTroikaText(`${symbol} Design → review`, {
				fontSize: 1,
				color: "#fff",
				renderOrder: 15,
				anchor: { x: "left", y: "middle" },
				emphasis: false,
				laidOut: () => undefined,
			});
			expect(drawn.object).toMatchObject({ text: `${symbol} Design \uFFFD review`, styleRanges: { 0: { font: fonts.symbols.font } } });
		} finally {
			configureLabelFonts({ font: "label.woff", fallbacks: "https://site/fallbacks" });
		}
	});
});
