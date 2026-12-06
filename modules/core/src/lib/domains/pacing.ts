/** How repeated work is paced: the wait before an attempt that follows failed ones, and how many items run at once. */

/** The first wait after a failure, which doubles at each further failure, and the longest wait. */
export type TBackoff = { readonly firstMs: number; readonly mostMs: number };

/** How many items run at once: in all, and for the items of one key, which `of` returns. */
export type TTogether<T> = { readonly most: number; readonly perKey?: { readonly of: (item: T) => string; readonly most: number } };

/** The delay, in ms, before a broken event stream connects again, as the product reads a host's stream. */
export const RECONNECT_DELAY_MS = 2000;

/** The wait after `failures` failures in a row: `firstMs` after the first, twice that after the second, and at most `mostMs`. */
export const backoffMs = ({ firstMs, mostMs }: TBackoff, failures: number): number => Math.min(mostMs, firstMs * 2 ** Math.max(0, failures - 1));

/** The share of a tick's limit within which a tick starts its rounds, so a round doesn't start as the next tick begins. */
const ROUNDS_START_WITHIN = 0.5;

/** The time after which a tick that reads `now` and runs every `intervalMs` milliseconds doesn't start another round. Each queue of
 *  records a ticker attempts reads it. */
export const roundsUntil = (now: () => Date, intervalMs: number): Date => new Date(now().getTime() + intervalMs * ROUNDS_START_WITHIN);
