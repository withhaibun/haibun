/**
 * What a graph states of the delegations it draws, read from each one's signed document: what each narrowed of the capability it was made from, on the edge to that
 * capability, and which of them allow reading a record, each as an edge to the record.
 */
import { actionUnder, attenuationOf, CAPABILITY_LABEL, chainLinksOf, type EXCEEDS, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { allowsSaid, narrowedSaid, type TReaderVerdict } from "../../../domains/guide.js";
import type { TEdgeNotes } from "./edge-notes.js";
import { edgeKey } from "./focus-policy.js";

/** The signed document of each delegation the page read, by its id. */
export type TDelegationDocuments = ReadonlyMap<string, TDelegation>;

/** What a delegation's record states of whether it holds: whether it was revoked, and the capabilities it rests on. */
export type TRestsOn = { readonly revoked: boolean; readonly restsOn: readonly string[] };

/** A delegation that allows reading a record: its id, the action it is read by, and whether it is known to hold. */
export type TReader = { readonly delegation: string; readonly action: string; readonly holds: TReaderVerdict };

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

/** Returns the ids of the capabilities that the signed `document` states it descends through. */
export const chainIdsOf = (document: TDelegation): string[] =>
	[document.parentCapability, ...chainLinksOf(document).map((link) => (typeof link === "object" && link !== null && "id" in link ? link.id : link))].filter(
		(id) => typeof id === "string",
	);

// X-DECISION: a delegation is proved to hold where each capability it rests on was read and none was revoked. A record leaves out a link its reader may not read, so what the
// signed document descends through is read beside the record's links, and a page that may not read every delegation doesn't prove one.
/** Whether the delegation `id` holds, by the revocations `records` states: refuted where it or one it rests on was revoked, and unknown where one wasn't read. */
function holding(id: string, document: TDelegation, records: ReadonlyMap<string, TRestsOn>, readsEvery: boolean): TReaderVerdict | typeof VERDICT.refuted {
	const waiting = [id, ...chainIdsOf(document)];
	const seen = new Set<string>();
	let read = readsEvery;
	for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
		if (seen.has(at)) continue;
		seen.add(at);
		const record = records.get(at);
		if (record?.revoked) return VERDICT.refuted;
		read &&= record !== undefined;
		waiting.push(...(record?.restsOn ?? []));
	}
	return read ? VERDICT.proved : VERDICT.unknown;
}

/** Returns the delegations of `documents` that state they allow `action` at `target` at the time `now`, by the rule a call is allowed by (`actionUnder`). */
export const allowingAt = (documents: TDelegationDocuments, { action, target, now }: { action: string; target: string; now: number }): TDelegationDocuments =>
	new Map([...documents].filter(([, document]) => actionUnder(document, action, target, now) !== undefined));

/** Returns each delegation of `allowing` as one that allows `action`, with whether it is known to hold, and none that was revoked or rests on one that was. `records` states those and
 *  what they rest on, and `readsEvery` whether the page may read every delegation. */
export const readersAt = (allowing: TDelegationDocuments, records: ReadonlyMap<string, TRestsOn>, { action, readsEvery }: { action: string; readsEvery: boolean }): TReader[] =>
	[...allowing].flatMap(([delegation, document]) => {
		const holds = holding(delegation, document, records, readsEvery);
		return holds === VERDICT.refuted ? [] : [{ delegation, action, holds }];
	});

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
		notes: new Map(readers.map(({ delegation, action, holds }) => [edgeKey(delegation, predicate, record.id), [allowsSaid(action, holds)]])),
	};
}
