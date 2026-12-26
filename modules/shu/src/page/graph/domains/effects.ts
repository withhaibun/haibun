/**
 * The effects by which the graph tells a reader what happens: how long each lasts and how it eases. Every motion and change of light of the graph reads
 * its time here, so one meaning has one effect wherever it shows.
 */

/** How long each effect lasts. */
export const EFFECT_MS = {
	/** A mark's light changes: it dims, stands out, comes or goes. */
	light: 180,
	/** Marks that show for a while come, shimmer before they go, and go; and one shimmer of theirs. */
	comes: 360,
	leaves: 1200,
	goes: 220,
	shimmer: 400,
	/** Every node glides to its place in a new layout. */
	move: 700,
	/** A chip grows to the size it is read at, or back. */
	magnify: 500,
	/** One breath of the active node's glow: slow, since it is the one live thing on a resting picture. */
	breath: 4200,
	/** A node that has just arrived wears the glow: long enough to be found, and short enough that a busy stream doesn't read as a field of alarms. */
	welcome: 2000,
} as const;

/** Slow in and slow out: a calm change that is easy to follow. */
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Goes a little past its end and settles there. */
export const easeOutBack = (t: number): number => {
	const c1 = 1.2;
	const c3 = c1 + 1;
	return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
};
