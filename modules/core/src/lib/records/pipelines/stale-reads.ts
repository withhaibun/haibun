/**
 * The read of the staleness of the records a view shows: the invalidation that states each record stale to the call in force, read
 * through `staleInvalidations` over the whole set, so a read of one record and a read of a page of records take the same count of store
 * reads. A store whose domains don't declare invalidations, where no staleness engine runs, holds none, and isn't read.
 */
import type { TRegisteredDomain } from "../../domains/domain-definition.js";
import { getPersistedDomains } from "../../domains/domains.js";
import { NODE_KEY, curieOf, type TRecordName } from "../domains/unit.js";
import { INVALIDATION_LABEL, type TInvalidation } from "../domains/invalidation.js";
import { readIdOf } from "../derivations/record-iri.js";
import { STALE_FIELD, stalenessRead, type TStaleness } from "../domains/individual-with-edges.js";
import { itemAt } from "../../domains/item-at.js";
import { staleInvalidations, type TStaleReadPorts } from "./staleness.js";

/** What the read runs with: the store's read function, a read as the instance, and the domains whose declarations state invalidations. */
export type TStaleRecordsPorts = TStaleReadPorts & { readonly domains: Readonly<Record<string, TRegisteredDomain>> };

/** Whether `domains` declare the persisted type `label`. */
export const declaresType = (domains: TStaleRecordsPorts["domains"], label: string): boolean => getPersistedDomains(domains).some(({ topology }) => topology.persistedAs === label);

/** The invalidation that states each record of `records` stale to the call in force, by `curieOf` of the record, in the two reads of
 *  `staleInvalidations`, or none where the store doesn't declare invalidations. */
export async function staleOfRecords(ports: TStaleRecordsPorts, records: readonly TRecordName[]): Promise<ReadonlyMap<string, TInvalidation>> {
	return records.length === 0 || !declaresType(ports.domains, INVALIDATION_LABEL) ? new Map() : await staleInvalidations(ports, records);
}

/** `read`, the read of `record`, with its staleness to the call in force. */
export async function withStale<T extends object>(ports: TStaleRecordsPorts, record: TRecordName, read: T): Promise<T & { stale: TStaleness }> {
	return { ...read, stale: stalenessRead((await staleOfRecords(ports, [record])).get(curieOf(record))) };
}

/** `vertices`, a page of records, each with its staleness to the call in force under `STALE_FIELD`. */
export async function rowsWithStale<V extends Record<string, unknown>>(ports: TStaleRecordsPorts, vertices: readonly V[]): Promise<(V & { [STALE_FIELD]: TStaleness })[]> {
	const named = vertices.map((vertex) => ({ label: String(vertex[NODE_KEY.type]), id: readIdOf(vertex) }));
	const stale = await staleOfRecords(ports, named);
	return vertices.map((vertex, n) => {
		return { ...vertex, [STALE_FIELD]: stalenessRead(stale.get(curieOf(itemAt(named, n)))) };
	});
}
