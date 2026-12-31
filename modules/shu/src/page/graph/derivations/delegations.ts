/**
 * What a graph states of the delegations it draws: which of them no longer hold because one they rest on was withdrawn, and which allow reading a record, each as an edge to the record.
 */
import { actionUnder, CAPABILITY_LABEL, chainLinksOf, type TDelegation } from "@haibun/core/lib/domains/actions.js";
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { allowsSaid, type TReaderVerdict } from "../../../domains/guide.js";
import type { TEdgeNotes } from "./edge-notes.js";
import { edgeKey } from "./focus-policy.js";

/** The signed document of each delegation the page read, by its id. */
export type TDelegationDocuments = ReadonlyMap<string, TDelegation>;

/** What a delegation's record states of whether it holds: whether it was revoked, and the capabilities it rests on. */
export type TRestsOn = { readonly revoked: boolean; readonly restsOn: readonly string[] };

/** A delegation that allows reading a record: its id, the action it is read by, and whether it is known to hold. */
export type TReader = { readonly delegation: string; readonly action: string; readonly holds: TReaderVerdict };

/** Returns the ids of the capabilities that the signed `document` states it descends through. */
export const chainIdsOf = (document: TDelegation): string[] =>
	[document.parentCapability, ...chainLinksOf(document).map((link) => (typeof link === "object" && link !== null && "id" in link ? link.id : link))].filter(
		(id) => typeof id === "string",
	);

// X-DECISION: a delegation is proved to hold where each capability it rests on was read and none was revoked. A record leaves out a link its reader may not read, so what the
// signed document descends through is read beside the record's links, and a page that may not read every delegation doesn't prove one.
/** Whether each capability `ids` name holds, by the revocations `records` states: refuted where one, or one it rests on, was revoked, and unknown where one wasn't read. */
function holding(ids: readonly string[], records: ReadonlyMap<string, TRestsOn>, readsEvery: boolean): TReaderVerdict | typeof VERDICT.refuted {
	const waiting = [...ids];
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

/** Returns the capabilities of `quads` that no longer hold because one they rest on was revoked, by the links `quads` state. One that was itself revoked states so in its own record. */
export function withdrawnBeneath(quads: readonly TQuad[]): ReadonlySet<string> {
	const capabilities = Map.groupBy(
		quads.filter(({ namedGraph }) => namedGraph === CAPABILITY_LABEL),
		({ subject }) => subject,
	);
	const records = new Map(
		[...capabilities].map(([id, stated]): [string, TRestsOn] => [
			id,
			{
				revoked: stated.some(({ predicate }) => predicate === LinkRelations.REVOKED.rel),
				restsOn: stated.flatMap(({ object, objectType }) => (objectType === CAPABILITY_LABEL ? [String(object)] : [])),
			},
		]),
	);
	return new Set([...records].flatMap(([id, { revoked }]) => (!revoked && holding([id], records, true) === VERDICT.refuted ? [id] : [])));
}

/** Returns `record` and each record that a delegation over covers it by, as a store reads a bound that names records (`TReadBound`): `aboveOf` returns the collections a record is in and
 *  the records that own it, and those of each are followed in turn. */
export async function coveringRecords(record: TRecordName, aboveOf: (name: TRecordName) => Promise<readonly TRecordName[]>): Promise<TRecordName[]> {
	const covering = new Map<string, TRecordName>();
	for (let next = [record]; next.length > 0; next = (await Promise.all(next.map(aboveOf))).flat()) {
		next = next.filter((name) => !covering.has(curieOf(name)));
		for (const name of next) covering.set(curieOf(name), name);
	}
	return [...covering.values()];
}

/** Returns the delegations of `documents` that state they allow `action` at one of `targets`, the addresses that cover a record, at the time `now`, by the rule a call is allowed by
 *  (`actionUnder`). */
export const allowingAt = (documents: TDelegationDocuments, { action, targets, now }: { action: string; targets: readonly string[]; now: number }): TDelegationDocuments =>
	new Map([...documents].filter(([, document]) => targets.some((target) => actionUnder(document, action, target, now) !== undefined)));

/** Returns each delegation of `allowing` as one that allows `action`, with whether it is known to hold, and none that was revoked or rests on one that was. `records` states those and
 *  what they rest on, and `readsEvery` whether the page may read every delegation. */
export const readersAt = (allowing: TDelegationDocuments, records: ReadonlyMap<string, TRestsOn>, { action, readsEvery }: { action: string; readsEvery: boolean }): TReader[] =>
	[...allowing].flatMap(([delegation, document]) => {
		const holds = holding([delegation, ...chainIdsOf(document)], records, readsEvery);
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
