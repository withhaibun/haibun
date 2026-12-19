/**
 * Runs an operation on each of a set of items, a stated count of them at once. An item that names a key, such as the host a request
 * is sent to, runs with at most a smaller count of the items of that key at once, so one key's items don't hold every place.
 */
import type { TTogether } from "../domains/pacing.js";

/** The refusal of a bound whose limit on items running at once, overall or for a key, is below one. */
export const limitBelowOneRefusal = (most: number, perKey?: number): string =>
	`the limit on how many items run at once must be at least 1, both overall (${most}) and for each key (${perKey})`;
/** Runs `act` on each of `items` within `bound`, and returns each result in the order of `items`. An item runs once a place is free
 *  in all and for its key, and the earliest item that fits runs first. Throws the first error `act` throws, once the items begun
 *  have settled. */
export async function eachTogether<T, R>(items: readonly T[], act: (item: T) => Promise<R>, bound: TTogether<T>): Promise<R[]> {
	if (bound.most < 1 || (bound.perKey !== undefined && bound.perKey.most < 1)) throw new Error(limitBelowOneRefusal(bound.most, bound.perKey?.most));
	const results = new Array<R>(items.length);
	const keys = items.map((item) => bound.perKey?.of(item));
	const running = new Map<string | undefined, number>(keys.map((key) => [key, 0]));
	/** How many items of `key` run, which `running` holds for each item's key from the start. */
	const runningOf = (key: string | undefined): number => {
		const count = running.get(key);
		if (count === undefined) throw new Error(`no count of running items exists for the key ${key}`);
		return count;
	};
	const waiting = items.map((_, at) => at);
	const failures: unknown[] = [];
	let inFlight = 0;
	return await new Promise<R[]>((resolve, reject) => {
		const fits = (at: number): boolean => {
			const key = keys[at];
			return key === undefined || bound.perKey === undefined || runningOf(key) < bound.perKey.most;
		};
		const next = (): void => {
			while (inFlight < bound.most && failures.length === 0) {
				const index = waiting.findIndex(fits);
				if (index === -1) break;
				const [at] = waiting.splice(index, 1) as [number];
				const key = keys[at];
				running.set(key, runningOf(key) + 1);
				inFlight++;
				void act(items[at] as T).then(
					(result) => settle(key, () => (results[at] = result)),
					(error: unknown) => settle(key, () => failures.push(error)),
				);
			}
			if (inFlight > 0) return;
			if (failures.length > 0) reject(failures[0]);
			else resolve(results);
		};
		const settle = (key: string | undefined, record: () => unknown): void => {
			record();
			running.set(key, runningOf(key) - 1);
			inFlight--;
			next();
		};
		next();
	});
}
