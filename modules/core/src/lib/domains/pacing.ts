/** How repeated work is paced: the wait before an attempt that follows failed ones, and how many items run at once. */

/** The first wait after a failure, which doubles at each further failure, and the longest wait. */
export type TBackoff = { readonly firstMs: number; readonly mostMs: number };

/** How many items run at once: in all, and for the items of one key, which `of` returns. */
export type TTogether<T> = { readonly most: number; readonly perKey?: { readonly of: (item: T) => string; readonly most: number } };

/** The wait after `failures` failures in a row: `firstMs` after the first, twice that after the second, and at most `mostMs`. */
export const backoffMs = ({ firstMs, mostMs }: TBackoff, failures: number): number => Math.min(mostMs, firstMs * 2 ** Math.max(0, failures - 1));

/** Clock port for bounded polling: current epoch ms and a wait for `ms` milliseconds. */
export type TPacingClock = { now(): number; wait(ms: number): Promise<void> };

/** Polls `check` every `everyMs` until it returns a defined value or `withinMs` elapses, returning `undefined` on timeout. */
export async function waitUntil<T>(clock: TPacingClock, withinMs: number, everyMs: number, check: () => Promise<T | undefined>): Promise<T | undefined> {
	const deadline = clock.now() + withinMs;
	for (;;) {
		const value = await check();
		if (value !== undefined) return value;
		if (clock.now() >= deadline) return undefined;
		await clock.wait(everyMs);
	}
}
