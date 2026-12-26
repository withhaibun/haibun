/** The coast and the borders, as the GeoJSON lines that a map and a globe project. */
import type { GeoPermissibleObjects } from "d3-geo";
import { BORDER_LABELS, NO_BORDERS, type TBorderChoice } from "../domains/borders.js";
import { BORDERS_B64, COASTLINE_B64, DISPUTED_BORDERS_B64, WORLD_LINES_ATTRIBUTION, WORLD_LINES_SCALE } from "../domains/world-borders.js";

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

const samePoint = (a: TLine[number] | undefined, b: TLine[number] | undefined): boolean => a?.[0] === b?.[0] && a?.[1] === b?.[1];
/** The positions that a closed ring has at least (https://www.rfc-editor.org/rfc/rfc7946#section-3.1.6). A shorter line encloses nothing. */
const RING_POSITIONS = 4;
const [MERIDIAN, POLE] = [180, 90];

/** Returns `line` with the lines of `left` that meet its end, one after another, joined to it and taken out of `left`. */
function extended(line: TLine, left: TLine[]): TLine {
	const end = line.at(-1);
	const at = samePoint(line[0], end) ? -1 : left.findIndex((other) => samePoint(other[0], end) || samePoint(other.at(-1), end));
	const [next] = at < 0 ? [] : left.splice(at, 1);
	if (next === undefined) return line;
	return extended([...line, ...(samePoint(next[0], end) ? next : [...next].reverse()).slice(1)], left);
}

/** Returns the rings that `lines` outline on a flat map from 180°W to 180°E, joining the lines whose ends meet. A line that crosses the whole map goes round the nearer pole. */
export function ringsOf(lines: readonly TLine[]): TLine[] {
	const left = lines.filter(({ length }) => length >= RING_POSITIONS);
	const rings: TLine[] = [];
	for (let line = left.shift(); line !== undefined; line = left.shift()) {
		const ring = extended(extended(line, left).reverse(), left);
		const [from, to] = [ring[0], ring.at(-1)];
		if (from !== undefined && to !== undefined && Math.abs(from[0] - to[0]) === 2 * MERIDIAN) ring.push([to[0], Math.sign(to[1]) * POLE], [from[0], Math.sign(from[1]) * POLE]);
		rings.push(ring);
	}
	return rings;
}

/** The outlines of the land, which the coast draws. A sea within a continent is a ring within its ring. */
export const landRings = once(() => ringsOf(decodedLines(COASTLINE_B64)));
const isoBorders = once(() => multiLine([...decodedLines(BORDERS_B64), ...decodedLines(DISPUTED_BORDERS_B64).flatMap(dashesOf)]));

/** Returns the borders that `choice` draws, each disputed one cut into dashes, and undefined for the choice that draws none. */
export const bordersOf = (choice: TBorderChoice): GeoPermissibleObjects | undefined => (choice === NO_BORDERS ? undefined : isoBorders());

/** Returns what a map states of its lines: their source, and the borders it draws. */
export const attributionOf = (choice: TBorderChoice): string =>
	`${WORLD_LINES_ATTRIBUTION}. Borders: ${BORDER_LABELS[choice]}${choice === NO_BORDERS ? "" : ", disputed ones dashed"}`;
