/**
 * The page's ring of blips: a fixed number of the latest occurrences, held in constant memory however long the page stays
 * open.
 */
import type { TBlipRing, TClientBlip } from "../ports.js";

/** Returns a ring that holds the latest `capacity` blips. */
export function blipRing(capacity: number): TBlipRing {
	let ring: TClientBlip[] = [];
	let next = 0;
	let dropped = 0;
	return {
		record: (blip) => {
			if (ring.length < capacity) ring.push(blip);
			else {
				ring[next] = blip;
				next = (next + 1) % capacity;
				dropped++;
			}
		},
		take: () => {
			const taken = { blips: [...ring.slice(next), ...ring.slice(0, next)], dropped };
			ring = [];
			next = 0;
			dropped = 0;
			return taken;
		},
	};
}
