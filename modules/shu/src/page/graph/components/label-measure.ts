/**
 * What a text takes in the font of the graph's labels, measured on a canvas as it is asked. So a mark knows its size as it is built, whether or not its text is drawn.
 * troika lays a text out with the advances and the kerning of the same font. A character that none of the fonts holds is measured in a font of the system, and troika draws it as
 * the missing glyph, so a name in a script the label font lacks is given the room its own letters would take.
 */

/** What a text takes, in shares of its font size. */
export type TLabelMeasure = (text: string) => { w: number; h: number };

/** The height the text is measured at, large enough that a rounding to whole pixels doesn't show. */
const MEASURED_PX = 1_000;

const measures = new Map<string, Promise<TLabelMeasure>>();

/** Returns what measures a text in the fonts at the addresses `fonts`, each of which draws what those before it lack, once they are loaded. Fonts that can't be read are read again at the next call. */
export function labelMeasure(fonts: readonly string[]): Promise<TLabelMeasure> {
	const key = fonts.join(" ");
	const held = measures.get(key) ?? measureIn(fonts);
	measures.set(key, held);
	held.catch(() => measures.delete(key));
	return held;
}

async function measureIn(fonts: readonly string[]): Promise<TLabelMeasure> {
	const families = await Promise.all(
		fonts.map(async (font, i) => {
			const face = new FontFace(`shu-graph-label-${i}`, `url(${JSON.stringify(font)})`);
			const loaded = await face.load().catch((cause: unknown) => {
				throw new Error(`the font of the graph's labels can't be read from ${font.slice(0, 80)}`, { cause });
			});
			document.fonts.add(loaded);
			return loaded.family;
		}),
	);
	const context = document.createElement("canvas").getContext("2d");
	if (context === null) throw new Error("the browser gives no 2D canvas, so the graph's labels can't be measured");
	context.font = `${MEASURED_PX}px ${[...families, "sans-serif"].join(", ")}`;
	const { fontBoundingBoxAscent, fontBoundingBoxDescent } = context.measureText("");
	const line = (fontBoundingBoxAscent + fontBoundingBoxDescent) / MEASURED_PX;
	return (text) => {
		const lines = text.split("\n");
		return { w: Math.max(...lines.map((written) => context.measureText(written).width)) / MEASURED_PX, h: lines.length * line };
	};
}
