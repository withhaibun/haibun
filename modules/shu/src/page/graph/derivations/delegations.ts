/**
 * What a graph states of the delegations it draws, read from each one's signed document: what each narrowed of the capability it was made from, on the edge to that
 * capability, and which of them allow reading a record, each as an edge to the record.
 */
import { actionUnder, attenuationOf, CAPABILITY_LABEL, type EXCEEDS, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { allowsSaid, narrowedSaid } from "../../../domains/guide.js";
import type { TEdgeNotes } from "./edge-notes.js";
import { edgeKey } from "./focus-policy.js";

/** The signed document of each delegation the page read, by its id. */
export type TDelegationDocuments = ReadonlyMap<string, TDelegation>;

/** What a delegation's record states of whether it holds: whether it was revoked, and the capabilities it rests on. */
export type TRestsOn = { readonly revoked: boolean; readonly restsOn: readonly string[] };

/** A delegation that allows reading a record: its id, and the action it is read by. */
export type TReader = { readonly delegation: string; readonly action: string };

/** Returns what each delegation of `documents` narrowed, on the edge of `quads` that leads to the capability it was made from. `instant` writes a time for the reader. */
export function narrowingNotes(quads: readonly TQuad[], documents: TDelegationDocuments, instant: (at: string) => string): TEdgeNotes {
	const said = (kind: keyof typeof EXCEEDS, value: string | readonly string[]): string =>
		typeof value !== "string" ? value.join(", ") : kind === "expires" && !Number.isNaN(Date.parse(value)) ? instant(value) : value;
	return new Map(
		quads.flatMap(({ subject, predicate, object }): [string, string[]][] => {
			const document = documents.get(subject);
			if (document === undefined || typeof object !== "string" || object !== document.parentCapability) return [];
			const { action, target, expires } = attenuationOf(document);
			const lines = Object.entries({ action, target, expires }).flatMap(([name, change]) => {
				const kind = name as keyof typeof EXCEEDS;
				return change === undefined ? [] : [narrowedSaid(kind, said(kind, change.to), said(kind, change.from))];
			});
			return lines.length === 0 ? [] : [[edgeKey(subject, predicate, object), lines]];
		}),
	);
}

/** Whether neither the capability `id` nor one it rests on is stated as revoked in `records`. */
function unrevoked(id: string, records: ReadonlyMap<string, TRestsOn>): boolean {
	const [waiting, seen] = [[id], new Set<string>()];
	for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
		const record = records.get(at);
		if (seen.has(at) || record === undefined) continue;
		if (record.revoked) return false;
		seen.add(at);
		waiting.push(...record.restsOn);
	}
	return true;
}

/** Returns each delegation of `documents` that allows `action` at `target` at the time `now`, by the rule a call is allowed by (`actionUnder`), where it and what it rests on aren't revoked. */
export const readersAt = (
	documents: TDelegationDocuments,
	records: ReadonlyMap<string, TRestsOn>,
	{ action, target, now }: { action: string; target: string; now: number },
): TReader[] =>
	[...documents].flatMap(([delegation, document]) => (actionUnder(document, action, target, now) !== undefined && unrevoked(delegation, records) ? [{ delegation, action }] : []));

// X-DECISION: a delegation covers a record by its target, so the edge that states it is the target's relation, derived as the graph is drawn and stored by nobody.
/** Returns an edge from each of `readers` to `record`, and what each edge states. */
export function readerEdges(readers: readonly TReader[], record: TRecordName, accessLevel: AccessLevel): { quads: TQuad[]; notes: TEdgeNotes } {
	const predicate = LinkRelations.INVOCATION_TARGET.rel;
	return {
		quads: readers.map(({ delegation }) => ({
			subject: delegation,
			predicate,
			object: record.id,
			objectType: record.label,
			namedGraph: CAPABILITY_LABEL,
			accessLevel,
			timestamp: 0,
		})),
		notes: new Map(readers.map(({ delegation, action }) => [edgeKey(delegation, predicate, record.id), [allowsSaid(action)]])),
	};
}
