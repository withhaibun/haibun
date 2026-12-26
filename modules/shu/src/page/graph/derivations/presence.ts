/**
 * The presence of something the graph shows for a while: it fades in, holds still, shimmers while it is about to go, and fades out. The shimmer
 * tells the reader that what they see leaves soon, and that pointing at it keeps it. A change of direction starts from where the presence is at
 * that instant, so it never jumps. A presence is a value, read at a time: what draws it draws while it moves (`presenceEnded`) and rests after.
 */
import { easeInOutCubic } from "./grouping.js";

/** How long a presence takes to fade in, shimmers before it goes, and takes to fade out. */
export const PRESENCE_MS = { in: 360, leaving: 1200, out: 220 } as const;
/** One shimmer, and the share of its light that a presence loses at the shimmer's dimmest. */
const SHIMMER_MS = 400;
export const SHIMMER_DEPTH = 0.55;

/** A move of a presence: the share it starts from, the end it moves toward, when it starts, and from when until then it shimmers. */
export type TPresence = { from: number; to: 0 | 1; at: number; shimmersFrom?: number };

/** The presence of what isn't shown. */
export const ABSENT: TPresence = { from: 0, to: 0, at: 0 };

/** Returns how far `presence` is present at `now`, from 0 to 1. */
export function shareAt({ from, to, at }: TPresence, now: number): number {
	const share = Math.min(1, Math.max(0, (now - at) / (to === 1 ? PRESENCE_MS.in : PRESENCE_MS.out)));
	return from + (to - from) * easeInOutCubic(share);
}

/** Returns the light `presence` is drawn in at `now`, from 1 - `SHIMMER_DEPTH` to 1. Where decoration rests (`moves` false), a presence about to go
 *  is dimmed and holds still. */
export function lightAt({ at, shimmersFrom }: TPresence, now: number, moves: boolean): number {
	if (shimmersFrom === undefined || now >= at) return 1;
	return 1 - SHIMMER_DEPTH * (moves ? (1 - Math.cos(((now - shimmersFrom) / SHIMMER_MS) * 2 * Math.PI)) / 2 : 1);
}

/** Returns `presence` as it fades in from what it is at `now`; one that fades in already is left as it is. */
export const entering = (presence: TPresence, now: number): TPresence => (presence.to === 1 ? presence : { from: shareAt(presence, now), to: 1, at: now });

/** Returns `presence` as it shimmers for `PRESENCE_MS.leaving` and then fades out; one that is going already is left as it is. */
export const leaving = (presence: TPresence, now: number): TPresence =>
	presence.to === 0 ? presence : { from: shareAt(presence, now), to: 0, at: now + PRESENCE_MS.leaving, shimmersFrom: now };

/** Returns `presence` as it fades out from what it is at `now`, without a shimmer to wait for. */
export const going = (presence: TPresence, now: number): TPresence => (presence.to === 0 && now >= presence.at ? presence : { from: shareAt(presence, now), to: 0, at: now });

/** Whether `presence` has reached its end at `now`. */
export const presenceEnded = (presence: TPresence, now: number): boolean => shareAt(presence, now) === presence.to;
