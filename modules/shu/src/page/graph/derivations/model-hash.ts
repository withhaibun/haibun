/**
 * A stable hash of the visible graph model: the "unchanged-model skip" that lets a data merge avoid reheating the
 * layout when it didn't bring a new node or link. Node identity + the text of its chip + link endpoints. In a mode that places each node
 * by its record, that place is mixed in too, so a reschedule, which leaves the node/link set untouched but moves bars along the time axis,
 * registers as a genuine model change and repaints.
 * `extra` mixes in a non-model scalar that nonetheless reshapes the rendering: the scrub time cursor, which re-places
 * every node's depth without touching the node/link set; without it, a scrub would hit the unchanged-model skip and the
 * view would only refresh on an incidental resize. Pure arithmetic, unit-tested without a scene.
 */
import type { TNodeNote } from "../../../domains/graph-model.js";
import { chipText } from "./layout-forces.js";
import type { TModePlace } from "../domains/scene-mode.js";

export type HashNode = { id: string; name: string; note?: TNodeNote };
export type HashLink = { source: string | { id: string }; target: string | { id: string }; predicate: string };

const SEP = String.fromCharCode(0); // NUL: can't appear in an id/predicate, so distinct links never collide
const endId = (e: string | { id: string }): string => (typeof e === "string" ? e : e.id);
/** One identity for a link: the unchanged-model skip and the fresh-link detection both read it. */
export const linkKey = (l: HashLink): string => `${endId(l.source)}${SEP}${l.predicate}${SEP}${endId(l.target)}`;

/** A stable 53-bit hash of the strings `write` mixes, each a field: ("ab","c") hashes apart from ("a","bc"). */
export function stableHash(write: (mix: (s: string) => void) => void): number {
	let h1 = 0xdeadbeef;
	let h2 = 0x41c6ce57;
	write((s) => {
		for (let i = 0; i < s.length; i++) {
			const ch = s.charCodeAt(i);
			h1 = Math.imul(h1 ^ ch, 2654435761);
			h2 = Math.imul(h2 ^ ch, 1597334677);
		}
		h1 = Math.imul(h1 ^ 0x1f, 2654435761); // the field's terminator
	});
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

export function hashModel(nodes: HashNode[], links: HashLink[], placeOf: ((id: string) => TModePlace | undefined) | undefined, extra: number | null): number {
	return stableHash((mix) => {
		for (const n of nodes) {
			mix(n.id);
			mix(chipText(n.name, n.note));
			for (const { whole } of n.note?.lines ?? []) mix(whole); // the accessible reading states it
			if (placeOf === undefined) continue;
			const place = placeOf(n.id); // the place a record states is part of the model, and an unplaced node differs from one at 0
			mix(place === undefined ? "" : [place.x, place.y, place.z ?? 0].map(Math.round).join(" "));
		}
		for (const l of links) mix(linkKey(l));
		if (extra !== null) mix(String(extra)); // the scrub cursor (live/null doesn't mix a value, so live streaming is unaffected)
	});
}
