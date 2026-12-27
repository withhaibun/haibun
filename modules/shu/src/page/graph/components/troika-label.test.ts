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

import { configureLabelFonts, makeTroikaText, plateGeometry, type PlateThree } from "./troika-label.js";
import { carriedLabelFont } from "../../../derivations/carried-label-font.js";
import { TASK_STATE_MARKS } from "../../derivations/status-mark.js";

/** A scene object as the plate builds one; a constructor returning an object makes `new` return it. */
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
const three = { Mesh: part, PlaneGeometry: part, MeshBasicMaterial: material } as unknown as PlateThree;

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
				} as unknown as PlateThree,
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
