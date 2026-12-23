/** Work that is done once and whose result every later caller reads. */

/**
 * Returns the promise `held` holds under `key`, or holds and returns the one `start` starts. A promise that rejects isn't held, so a
 * later caller starts the work again and one failure isn't every later caller's.
 */
export function heldPromise<TKey, T>(held: Map<TKey, Promise<T>>, key: TKey, start: () => Promise<T>): Promise<T> {
	const found = held.get(key);
	if (found !== undefined) return found;
	const started = start();
	held.set(key, started);
	started.catch(() => held.get(key) === started && held.delete(key));
	return started;
}
