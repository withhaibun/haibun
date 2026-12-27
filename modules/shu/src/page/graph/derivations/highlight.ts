/**
 * The active node's highlight: a soft glow behind the mark.
 *
 * One mechanism for every kind of mark. A glow is one more of a mark's parts, drawn behind the others, so it follows the mark as the layout moves and
 * grows with it when the focus magnifier scales it. Blending is normal, not additive: an additive glow disappears against the light theme's background.
 */
import { EFFECT_MS } from "../domains/effects.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

/** How far the glow reaches past the mark, as a fraction of the mark's own size. */
export const GLOW_SPREAD = 1.0;
/** A glow's alpha: in its middle, at the share `at` of the way out to its edge, and none at its edge, so the glow doesn't have a boundary of its own. */
export const GLOW_FALL = { middle: 0.85, at: 0.45, there: 0.4675 } as const;

/** The breath: one glow cycle, and how far it dips and swells over it. A steady blob reads as part of the drawing;
 *  a slow breath reads as the one live thing on screen, which is what "this is the node you are reading" means.
 *  One cycle carries the size, the intensity and the colour together, so there is a single slow rhythm to read. */
const PULSE_MIN = 0.45; // dimmest point of the breath, as a share of full intensity
const PULSE_SWELL = 0.14; // how much larger the glow grows at its fullest

/** The breath's cadence: how often the glow is redrawn, in wall time rather than frames, so a 120 Hz display or a
 *  headless browser's unthrottled loop breathes at the same rate as a 60 Hz one. Ten times a second reads as smooth
 *  over a four-second cycle. */
export const BREATH_MS = 100;

/** The intensity a glow holds while the breath rests: its fullest, so a held glow reads as the mark at the breath's
 *  fullest and never as a dimmed one. */
export const RESTING_INTENSITY = 1;

/** The breath's intensity (PULSE_MIN..1) at time `nowMs`: a sine, so it doesn't have visible corners. */
export const pulseAt = (nowMs: number): number => PULSE_MIN + (1 - PULSE_MIN) * (0.5 + 0.5 * Math.sin((nowMs / EFFECT_MS.breath) * Math.PI * 2));

/** How much the glow's size swells at a given intensity: full breath is `PULSE_SWELL` larger than the dimmest. */
export const swellAt = (intensity: number): number => 1 + PULSE_SWELL * intensity;

/**
 * The glow's colour cycle: a WARM ramp, not the app accent. The accent is a green that carries meaning elsewhere
 * (a pressed control, a healthy state) and reads as a status rather than as light; a flame does not.
 *
 * One ramp per theme, because a glow is light on a surface: on the dark theme it runs from white through gold to
 * orange, the way something hot looks; on the light theme it starts at gold, since white on white isn't visible.
 * The ramp is walked to its end and back over one breath, so the colour turns with the size and never cuts from the
 * last stop back to the first.
 */
export const GLOW_RAMP = { dark: ["#ffffff", "#ffe9a3", "#ffd24a", "#ffa41c"], light: ["#ffc21c", "#ff9d00", "#f07000", "#c04a00"] } as const;
/** Steps the ramp is precomputed into: a frame then takes an array index, never a colour computation or a new string. */
const RAMP_STEPS = 48;

/** Lerp two "#rrggbb" colours, returning "#rrggbb". Runs only while a ramp table is built, never per frame. */
function mixHex(a: string, b: string, t: number): string {
	const ch = (s: string, i: number) => Number.parseInt(s.slice(1 + i * 2, 3 + i * 2), 16);
	const mix = (i: number) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t);
	return `#${[0, 1, 2].map((i) => mix(i).toString(16).padStart(2, "0")).join("")}`;
}

const rampTables = new WeakMap<readonly string[], string[]>();

/** The ramp as `RAMP_STEPS` colours from its first stop to its last. Built once per ramp. */
function rampTable(ramp: readonly string[]): string[] {
	const cached = rampTables.get(ramp);
	if (cached) return cached;
	const last = ramp.length - 1;
	const table = Array.from({ length: RAMP_STEPS }, (_, i) => {
		const at = (i / (RAMP_STEPS - 1)) * last;
		const from = Math.min(Math.floor(at), last - 1);
		return mixHex(itemAt(ramp, from), itemAt(ramp, from + 1), at - from);
	});
	rampTables.set(ramp, table);
	return table;
}

/**
 * The glow's colour at a given intensity: a table lookup, so the cycle takes the same as a static colour.
 *
 * The intensity is the one `pulseAt` gives and `swellAt` reads, so the colour, the size and the light are one value
 * rather than three readings of the same clock. The ramp's first stop is the dimmest point and its last the fullest,
 * so one cycle takes the colour out and back.
 */
export const glowColorAt = (intensity: number, ramp: readonly string[]): string => {
	const breath = (intensity - PULSE_MIN) / (1 - PULSE_MIN);
	const color = rampTable(ramp)[Math.min(RAMP_STEPS - 1, Math.max(0, Math.round(breath * (RAMP_STEPS - 1))))];
	if (color === undefined) throw new RangeError(`intensity ${intensity} is outside the glow ramp`);
	return color;
};

/** How a mark's glow burns right now: its strength (0..1) and its colour, both driven per frame by the focus pass. */
export type TBurn = { intensity: number; color?: string };

/** A glow at its full strength, in the colour it already wears. */
export const FULL_BURN: TBurn = { intensity: 1 };
