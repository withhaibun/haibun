/**
 * The read of the staleness of the records a view shows: the invalidation that states each record stale to the call in force, read
 * through `staleInvalidations` over the whole set, so a read of one record and a read of a page of records take the same count of store
 * reads. A store whose domains don't declare invalidations, where no staleness engine runs, holds none, and isn't read.
 */
import type { TRegisteredDomain } from "../../domains/domain-definition.js";
import { getPersistedDomains } from "../../domains/domains.js";
import * as z from "zod";
import { AccessQuery } from "../../domains/access-levels.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { holdsOneOf, pageBound, type TSearchCondition } from "../../steps/domains/quad-types.js";
import { stalenessDeclarations } from "../derivations/dependencies.js";
import { recordOf, unreadRecords } from "./record-reads.js";
import { NODE_KEY, curieOf, referencedIds, referencedNames, type TRecordName } from "../domains/unit.js";
import { INVALIDATION_EDGE, INVALIDATION_LABEL, InvalidationSchema, type TInvalidation } from "../domains/invalidation.js";
import { readIdOf } from "../derivations/record-iri.js";
import { RECORD_CHANGE, STALE_FIELD, stalenessRead, type TRecordChange, type TStaleness } from "../domains/individual-with-edges.js";
import { itemAt } from "../../domains/item-at.js";
import { staleInvalidations, type TStaleReadPorts } from "./staleness.js";

/** The fields of an invalidation that order it and that state how far it is from the write. */
const [AT_TIME, DEPTH] = ["atTime", "depth"] as const;

/** What the read runs with: the store's read function, a read as the instance, and the domains whose declarations state invalidations. */
export type TStaleRecordsPorts = TStaleReadPorts & { readonly domains: Readonly<Record<string, TRegisteredDomain>> };

/** Whether `domains` declare the persisted type `label`. */
export const declaresType = (domains: TStaleRecordsPorts["domains"], label: string): boolean => getPersistedDomains(domains).some(({ topology }) => topology.persistedAs === label);

/** The invalidation that states each record of `records` stale to the call in force, by `curieOf` of the record, in the two reads of
 *  `staleInvalidations`, or none where the store doesn't declare invalidations. */
export async function staleOfRecords(ports: TStaleRecordsPorts, records: readonly TRecordName[]): Promise<ReadonlyMap<string, TInvalidation>> {
	return records.length === 0 || !declaresType(ports.domains, INVALIDATION_LABEL) ? new Map() : await staleInvalidations(ports, records);
}

/** The most changes that the read of a stale record states, the latest of them. */
export const MOST_CHANGES = 50;

/** The staleness of `record` to the call in force, with the changes that made it stale. */
export async function stalenessOfRecord(ports: TStaleRecordsPorts, record: TRecordName): Promise<TStaleness> {
	const stale = (await staleOfRecords(ports, [record])).get(curieOf(record));
	return stale === undefined ? stalenessRead(undefined) : stalenessRead(stale, await new StalenessChanges(ports, record).read());
}

/** An invalidation with the id of the one that informed it. */
type TInformed = TInvalidation & { readonly informedBy: readonly string[] };

/** The changes that made one record stale since it was last written, as the call in force reads them. */
class StalenessChanges {
	constructor(
		private readonly ports: TStaleRecordsPorts,
		private readonly record: TRecordName,
	) {}

	/** Reads the changes, each changed record once, the latest first. A change that the call doesn't read is left out. */
	async read(): Promise<TRecordChange[]> {
		const since = await this.lastWritten();
		const roots = await this.roots(
			await this.invalidations([
				...this.naming(),
				{ predicate: DEPTH, operator: "gt", value: "0" },
				...(since === undefined ? [] : [{ predicate: AT_TIME, operator: "gt" as const, value: since }]),
			]),
		);
		// A record written several times states its latest write.
		const written = roots
			.toSorted((one, other) => one.atTime.localeCompare(other.atTime))
			.map(({ invalidatedType, invalidatedId, atTime }) => ({ label: invalidatedType, id: invalidatedId, atTime }));
		const latest = new Map(written.map((one) => [curieOf(one), one]));
		// A record that the call doesn't read isn't one that was removed.
		const unread = await unreadRecords(this.ports.store, [...latest.values()], this.ports.asInstance);
		const read = [...latest].filter(([key]) => !unread.has(key)).map(([, one]) => this.changeOf(one, one.atTime, since));
		return (await Promise.all(read)).sort((one, other) => other.atTime.localeCompare(one.atTime));
	}

	/** The conditions of an invalidation of the record. */
	private naming(): TSearchCondition[] {
		return [
			{ predicate: "invalidatedType", operator: "eq", value: this.record.label },
			{ predicate: "invalidatedId", operator: "eq", value: this.record.id },
		];
	}

	/** When the record was last written, read as the instance from its own invalidation, or from the record where nothing has made it stale before. */
	private async lastWritten(): Promise<string | undefined> {
		const [own] = await this.ports.asInstance(() => this.invalidations([...this.naming(), { predicate: DEPTH, operator: "eq", value: "0" }], 1));
		if (own !== undefined) return own.atTime;
		const held = await recordOf(this.ports.store, this.record.label, this.record.id, AccessQuery.all);
		return z.iso.datetime().safeParse(held?.[LinkRelations.GENERATED_AT_TIME.rel]).data;
	}

	/** Reads the latest invalidations that `filters` select, the latest first. */
	private async invalidations(filters: TSearchCondition[], limit = MOST_CHANGES): Promise<TInformed[]> {
		const { vertices } = await this.ports.store.readRecords({
			label: INVALIDATION_LABEL,
			filters,
			sortBy: AT_TIME,
			sortOrder: "desc",
			accessLevel: AccessQuery.all,
			bound: pageBound(limit),
			skipCount: true,
		});
		return vertices.map((vertex) => ({ ...InvalidationSchema.parse(vertex), informedBy: referencedIds(vertex[INVALIDATION_EDGE.wasInformedBy]) }));
	}

	/** The invalidations of the written records that `invalidations` follow from, each through the one that informed it. */
	private async roots(invalidations: readonly TInformed[]): Promise<TInformed[]> {
		const roots = invalidations.filter(({ depth }) => depth === 0);
		const informedBy = [...new Set(invalidations.filter(({ depth }) => depth > 0).flatMap(({ informedBy }) => informedBy))];
		return informedBy.length === 0 ? roots : [...roots, ...(await this.roots(await this.invalidations([holdsOneOf("id", informedBy)], informedBy.length)))];
	}

	/** What became of the record `name` by the write at `atTime`. */
	private async changeOf(name: TRecordName, atTime: string, since: string | undefined): Promise<TRecordChange> {
		const record = { persistedAs: name.label, id: name.id };
		const held = await recordOf(this.ports.store, name.label, name.id, AccessQuery.all);
		if (held === undefined || held[LinkRelations.INVALIDATED_AT_TIME.rel] !== undefined) return { record, ...this.annotated(held), change: RECORD_CHANGE.removed, atTime };
		const generated = z.iso.datetime().safeParse(held[LinkRelations.GENERATED_AT_TIME.rel]).data;
		const added = since !== undefined && generated !== undefined && generated > since && stalenessDeclarations(this.ports.domains).addsTo(name.label).length > 0;
		return { record, ...this.annotated(held), change: added ? RECORD_CHANGE.added : RECORD_CHANGE.changed, atTime };
	}

	/** The record that `held` annotates, where it is an annotation of one. */
	private annotated(held: Readonly<Record<string, unknown>> | undefined): Pick<TRecordChange, "about"> {
		const [about] = referencedNames(held?.[LinkRelations.TARGET.rel]);
		return about === undefined ? {} : { about: { persistedAs: about.label, id: about.id } };
	}
}

/** `vertices`, a page of records, each with its staleness to the call in force under `STALE_FIELD`. */
export async function rowsWithStale<V extends Record<string, unknown>>(ports: TStaleRecordsPorts, vertices: readonly V[]): Promise<(V & { [STALE_FIELD]: TStaleness })[]> {
	const named = vertices.map((vertex) => ({ label: String(vertex[NODE_KEY.type]), id: readIdOf(vertex) }));
	const stale = await staleOfRecords(ports, named);
	return vertices.map((vertex, n) => {
		return { ...vertex, [STALE_FIELD]: stalenessRead(stale.get(curieOf(itemAt(named, n)))) };
	});
}
