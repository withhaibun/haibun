/**
 * The presence of something the graph shows for a while: it fades in, holds still, shimmers while it is about to go, and fades out. The shimmer
 * tells the reader that what they see leaves soon, and that pointing at it keeps it. A change of direction starts from where the presence is at
 * that instant, so it never jumps. For a reader who prefers reduced motion (`moves` false) it is there and gone at once. A presence is a value, read at a time: what draws it draws while it moves (`presenceEnded`) and rests after.
 */
import { EFFECT_MS, easeInOutCubic } from "../domains/effects.js";

/** The share of its light that a presence loses at the shimmer's dimmest. */
export const SHIMMER_DEPTH = 0.55;

/** A move of a presence: the share it starts from, the end it moves toward, when it starts, and from when until then it shimmers. */
export type TPresence = { from: number; to: 0 | 1; at: number; shimmersFrom?: number };

/** The presence of what isn't shown. */
export const ABSENT: TPresence = { from: 0, to: 0, at: 0 };

/** Returns how far `presence` is present at `now`, from 0 to 1. */
export function shareAt({ from, to, at }: TPresence, now: number, moves: boolean): number {
	if (!moves) return now >= at ? to : from;
	const share = Math.min(1, Math.max(0, (now - at) / (to === 1 ? EFFECT_MS.comes : EFFECT_MS.goes)));
	return from + (to - from) * easeInOutCubic(share);
}

/** Returns the light `presence` is drawn in at `now`, from 1 - `SHIMMER_DEPTH` to 1. Where decoration rests (`decorates` false), a presence about to go
 *  is dimmed and holds still. */
export function lightAt({ at, shimmersFrom }: TPresence, now: number, decorates: boolean): number {
	if (shimmersFrom === undefined || now >= at) return 1;
	return 1 - SHIMMER_DEPTH * (decorates ? (1 - Math.cos(((now - shimmersFrom) / EFFECT_MS.shimmer) * 2 * Math.PI)) / 2 : 1);
}

/** Returns `presence` as it fades in from what it is at `now`; one that fades in already is left as it is. */
export const entering = (presence: TPresence, now: number, moves: boolean): TPresence => (presence.to === 1 ? presence : { from: shareAt(presence, now, moves), to: 1, at: now });

/** Returns `presence` as it shimmers for `EFFECT_MS.leaves` and then fades out; one that is going already is left as it is. */
export const leaving = (presence: TPresence, now: number, moves: boolean): TPresence =>
	presence.to === 0 ? presence : { from: shareAt(presence, now, moves), to: 0, at: now + EFFECT_MS.leaves, shimmersFrom: now };

/** Returns `presence` as it fades out from what it is at `now`, without a shimmer to wait for. */
export const going = (presence: TPresence, now: number, moves: boolean): TPresence =>
	presence.to === 0 && now >= presence.at ? presence : { from: shareAt(presence, now, moves), to: 0, at: now };

/** Whether `presence` fades out without a shimmer. */
export const goes = ({ to, shimmersFrom }: TPresence): boolean => to === 0 && shimmersFrom === undefined;

/** Whether `presence` has reached its end at `now`. */
export const presenceEnded = (presence: TPresence, now: number, moves: boolean): boolean => shareAt(presence, now, moves) === presence.to;
