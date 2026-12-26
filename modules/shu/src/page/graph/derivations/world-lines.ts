/** The coast and the borders of one viewpoint, as the GeoJSON lines that a map and a globe project. */
import type { GeoPermissibleObjects } from "d3-geo";
import { bordersLabel, NO_BORDERS, type TBorderChoice } from "../domains/borders.js";
import { BOUNDARY_LINES_B64, COASTLINE_B64, DIFFERING_LINES, LINE_KIND, WORLD_LINES_ATTRIBUTION, WORLD_LINES_SCALE } from "../domains/world-borders.js";

type TLine = [number, number][];

/** The degrees of a disputed border's dash, and of the gap after it. */
const DASH_DEGREES = 0.9;
const GAP_DEGREES = 0.6;

const multiLine = (coordinates: TLine[]): GeoPermissibleObjects => ({ type: "MultiLineString", coordinates });

/** Returns a function that computes its value at the first call and keeps it. */
function once<T>(compute: () => T): () => T {
	let held: { readonly value: T } | undefined;
	return () => (held ??= { value: compute() }).value;
}

/** Decodes the lines that `generate-world-borders.mjs` packs. Throws where the data ends within a line. */
export function decodedLines(base64: string): TLine[] {
	const bytes = Uint8Array.from(globalThis.atob(base64), (char) => char.charCodeAt(0));
	const view = new DataView(bytes.buffer);
	const lines: TLine[] = [];
	let at = 0;
	const next = (): number => {
		const value = view.getInt16(at, true);
		at += 2;
		return value;
	};
	while (at < view.byteLength) lines.push(Array.from({ length: next() }, (): [number, number] => [next() / WORLD_LINES_SCALE, next() / WORLD_LINES_SCALE]));
	return lines;
}

/** Cuts a line into dashes with gaps between them, so any projection draws it dashed. */
export function dashesOf(line: Readonly<TLine>): TLine[] {
	const [start, ...rest] = line;
	if (start === undefined) return [];
	const dashes: TLine[] = [[start]];
	let [drawing, left, from] = [true, DASH_DEGREES, start];
	for (const to of rest) {
		let length = Math.hypot(to[0] - from[0], to[1] - from[1]);
		while (length > left) {
			const part = left / length;
			from = [from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part];
			length -= left;
			if (drawing) dashes.at(-1)?.push(from);
			else dashes.push([from]);
			drawing = !drawing;
			left = drawing ? DASH_DEGREES : GAP_DEGREES;
		}
		left -= length;
		from = to;
		if (drawing) dashes.at(-1)?.push(to);
	}
	return dashes;
}

export const coastline = once(() => multiLine(decodedLines(COASTLINE_B64)));
const boundaryLines = once(() => decodedLines(BOUNDARY_LINES_B64));

/** Returns the borders as `choice` draws them, with each one it states as disputed cut into dashes, and undefined for the choice that draws none. */
export function bordersOf(choice: TBorderChoice): GeoPermissibleObjects | undefined {
	if (choice === NO_BORDERS) return undefined;
	const lines = boundaryLines();
	const kinds = DIFFERING_LINES[choice];
	const agreed = lines.length - kinds.length;
	return multiLine(
		lines.flatMap((line, at) => {
			const kind = at < agreed ? LINE_KIND.border : kinds[at - agreed];
			return kind === LINE_KIND.border ? [line] : kind === LINE_KIND.disputed ? dashesOf(line) : [];
		}),
	);
}

/** Returns what a map states of its lines: their source, and whose borders it draws. */
export const attributionOf = (choice: TBorderChoice): string =>
	`${WORLD_LINES_ATTRIBUTION}. Borders: ${bordersLabel(choice)}${choice === NO_BORDERS ? "" : ", disputed ones dashed"}`;
