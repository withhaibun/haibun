/**
 * The logic engine's reads and writes of the store, the only code of the module that reads it. A reader serves one proof: it
 * reads the facts that hold a pattern's constants once, and a later read of the same constants returns them again.
 */
import type { TClaimAssertion } from "@haibun/core/lib/records/domains/correction.js";
import { latestAssertionOfTests } from "@haibun/core/lib/records/pipelines/corrections.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TQuadPattern, TRecordsPage } from "@haibun/core/lib/steps/domains/quad-types.js";
import { AccessQuery, type AccessLevel, type AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import { actualityFeatureOf, calledParts, compareSeqPath, factSeqPath, SEQ_PATH_FIELD, seqPathDomainDefinition } from "@haibun/core/lib/actuality/domains/seq-path.js";
import type { TDomainMembers } from "@haibun/core/lib/domains/resources.js";
import { equalTo, outgoingEdgesOf, readUpTo, recordMembers, recordsNamed } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { READ_RECORDS, filterableOf, type TReadDeclarations } from "@haibun/core/lib/records/derivations/read-records.js";
import { indexCompiled } from "@haibun/core/lib/records/derivations/compiled-expression.js";
import { anyOf, hasValue } from "@haibun/core/lib/records/domains/class-expression.js";
import { FACT_LABEL } from "@haibun/core/lib/domains/resources.js";
import { FACT_FIELD } from "@haibun/core/lib/records/domains/facts.js";
import { FACT_POSITIONS, type TFact } from "../domains/logic.js";
import type { THeldFact } from "../derivations/goals.js";
import { REASONING_READ_CEILING, type TTypeRead } from "../domains/reasoning.js";
import { MAX_PAGE_ROWS, readInPages } from "@haibun/core/lib/domains/hypermedia.js";
import { GraphQuerySchema, isProjectionKey, pageBound, type TRecordSelection } from "@haibun/core/lib/steps/domains/quad-types.js";
import { recordOfIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { curieOf, NODE_KEY, referenceTo, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { topologyEdges, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { persistedDomainOf } from "@haibun/core/lib/domains/domains.js";
import type { TField } from "@haibun/core/lib/steps/domains/contract.js";

/** A proof's reads: the facts that hold a pattern, a type's records as facts up to the reasoning's ceiling, the facts of the records
 *  `names` names in one read of each type, and the products of steps as typed records, the latest first, those a selection selects. */
type TReader = {
	facts: (pattern: TQuadPattern) => Promise<TFact[]>;
	records: (label: string) => Promise<TTypeRead>;
	named: (names: readonly TRecordName[]) => Promise<TFact[]>;
	products: (feature: string, selection: TRecordSelection) => Promise<THeldFact[]>;
};

/** Whether a value is a structured one, which names no record and isn't a time. */
const isStructured = (value: unknown): boolean => typeof value === "object" && value !== null && !(value instanceof Date) && !(NODE_KEY.id in value);

/** Returns the values a field states, each a fact of its own: each item of a list, and a list of structured values as one value, since
 *  the served context states it as one JSON literal. */
const valuesStated = (value: unknown): unknown[] => (Array.isArray(value) && !value.some(isStructured) ? value : [value]);

/** A record a read returns as the facts of its fields, about the id its record IRI states. */
export function factsOfRecord(namedGraph: string, record: Record<string, unknown>): TFact[] {
	const named = recordOfIri(record["@id"]);
	if (named === undefined) throw new Error(`a ${namedGraph} record a read returned has no record IRI as its @id. Read records through a store that names them.`);
	return Object.entries(record).flatMap(([predicate, value]) =>
		isProjectionKey(predicate) || value === undefined ? [] : valuesStated(value).map((object) => ({ subject: named.id, predicate, object, namedGraph })),
	);
}

/** The feature's step records, as the members of the steps domain: each record's fields, the stepper of the step it called, and
 *  its duration, from its start to its end in milliseconds. */
export const stepMembers: TDomainMembers = recordMembers(
	seqPathDomainDefinition,
	REASONING_READ_CEILING,
	(world) => equalTo({ [SEQ_PATH_FIELD.actuality]: actualityFeatureOf(world.tag) }),
	(record) => {
		const { [SEQ_PATH_FIELD.called]: called, [SEQ_PATH_FIELD.generatedAtTime]: started, [SEQ_PATH_FIELD.endedAtTime]: ended } = record;
		const stepper = typeof called === "string" ? calledParts(called).stepperName : undefined;
		const duration = typeof ended === "string" && typeof started === "string" ? Date.parse(ended) - Date.parse(started) : undefined;
		return { ...record, id: String(record[SEQ_PATH_FIELD.id]), stepper, duration };
	},
);

/** A record a contract's check read: its name and its fields. */
export type TNamedRecord = { readonly name: TRecordName; readonly fields: Readonly<Record<string, unknown>> };

/** The logic engine's store: the reads a proof makes of it and the writes of what the engine concludes. */
export class LogicStore {
	constructor(private readonly store: IQuadStore) {}

	/** A reader of the store for one proof, at every level its caller holds, which the call's scope bounds. Where `asOf` states a step, it
	 *  leaves out a fact about the record or a product of a later step. */
	reader(asOf?: readonly number[]): TReader {
		const store = this.store;
		const accessLevel = AccessQuery.all;
		const held = new Map<string, Promise<TFact[]>>();
		const heldAt = ({ subject }: TFact): boolean => {
			const path = asOf === undefined ? null : factSeqPath(subject);
			return path === null || asOf === undefined || compareSeqPath(path, [...asOf]) <= 0;
		};
		return {
			facts: (pattern) => {
				const key = JSON.stringify(FACT_POSITIONS.map((at) => pattern[at]));
				const read = held.get(key);
				if (read !== undefined) return read;
				const reading = store.query(pattern).then((quads) => quads.filter(heldAt));
				held.set(key, reading);
				return reading;
			},
			// A type's records are read in pages through the store's read of records, which every store serves, up to the ceiling.
			records: async (label) => {
				const read = ({ offset }: { offset: number }, limit: number) =>
					store.readRecords(GraphQuerySchema.parse({ label, offset, bound: pageBound(limit), skipCount: true, accessLevel }));
				const { vertices } = await readInPages(read, { offset: 0 }, REASONING_READ_CEILING + 1, MAX_PAGE_ROWS);
				const facts = vertices.slice(0, REASONING_READ_CEILING).flatMap((record) => factsOfRecord(label, record).filter(heldAt));
				return { facts, truncated: vertices.length > REASONING_READ_CEILING };
			},
			named: async (names) => {
				const held = await recordsNamed(store, names, accessLevel);
				return names.flatMap((name) => [held.get(curieOf(name))].flatMap((record) => (record === undefined ? [] : factsOfRecord(name.label, record).filter(heldAt))));
			},
			// The products of an actuality feature are records of their type, held where the steps' records are, so they are read as
			// records, not as quads, up to the ceiling.
			products: async (feature, selection) =>
				(await readUpTo(store, { label: FACT_LABEL, filters: equalTo({ [FACT_FIELD.actuality]: feature }), ...selection }, REASONING_READ_CEILING))
					.map((record) => ({ id: String(record[FACT_FIELD.id]), domain: String(record[FACT_FIELD.domain]) }))
					.filter(({ id }) => heldAt({ subject: id, predicate: FACT_FIELD.domain, object: "", namedGraph: FACT_LABEL })),
		};
	}

	/** Returns the latest records of `label` the caller reads, up to `most`, those `selection` selects that hold each value of `stated`, with their count unless `skipCount`. */
	latest(label: string, most: number, selection: TRecordSelection, skipCount = false, stated: Readonly<Record<string, string>> = {}): Promise<TRecordsPage> {
		return this.store.readRecords(GraphQuerySchema.parse({ label, bound: pageBound(most), skipCount, filters: equalTo(stated), ...selection }));
	}

	/** Returns those of `names` whose record the caller doesn't read at `accessLevel`. */
	async unread(names: readonly TRecordName[], accessLevel: AccessQueryLevel): Promise<TRecordName[]> {
		const read = await recordsNamed(this.store, names, accessLevel, []);
		return names.filter((name) => !read.has(curieOf(name)));
	}

	/** Returns the records `names` names that the caller reads, by `curieOf` of each, with the fields `fields` names. */
	named(names: readonly TRecordName[], fields: string[]): Promise<ReadonlyMap<string, Record<string, unknown>>> {
		return recordsNamed(this.store, names, AccessQuery.all, fields);
	}

	/** Returns what the latest assertion of each test case of `ids` that the caller reads states, by the test case's id. */
	asserted(ids: readonly string[]): Promise<ReadonlyMap<string, TClaimAssertion>> {
		return latestAssertionOfTests(this.store, ids);
	}

	/** The records of a type whose field holds a value, each as its fields by name, at every level the caller holds. */
	recordsWhere(label: string, field: string, value: string): Promise<Record<string, unknown>[]> {
		return readUpTo(this.store, { label, accessLevel: AccessQuery.all, filters: equalTo({ [field]: value }) }, MAX_PAGE_ROWS);
	}

	/** Returns the records of `label` that state `field` as one of `values`, each as its fields by name, at every level the caller holds.
	 *  Where the type's query surface compares the field, the read carries every value as one filter the store's index runs, so the store
	 *  reads the records that state one of them in one read keyed by the values, and its other records never enter the proof. A type that
	 *  states the field but declares no column over it leaves nothing to read by value, so its records are read whole. Throws where a read
	 *  the store could serve by its index instead needs the reasoner. */
	recordsHoldingValues(declarations: TReadDeclarations, label: string, field: string, values: readonly string[]): Promise<Record<string, unknown>[]> {
		if (values.length === 0) return Promise.resolve([]);
		const filterable = filterableOf(declarations);
		const filters = filterable.fieldsOf(label).includes(field) ? indexCompiled(anyOf(values.map((value) => hasValue(field, value))), label, filterable, READ_RECORDS).filters : [];
		return readUpTo(this.store, { label, accessLevel: AccessQuery.all, filters }, MAX_PAGE_ROWS);
	}

	/** Writes a subject's facts in a graph as one record, each field that holds a value, at `accessLevel`, which its caller states. */
	async writeFacts(subject: string, namedGraph: string, fields: Record<string, unknown>, accessLevel: AccessLevel): Promise<void> {
		const facts = Object.fromEntries(Object.entries(fields).filter(([, object]) => object !== undefined));
		await this.store.merge({ "@type": namedGraph, id: subject, ...facts, accessLevel });
	}

	/** Returns the records the edges `keys` of the record `name` reach, as the store holds the edges: each by the edge's key, its type,
	 *  which the store states of each target, and its id, by the field the type declares its id. */
	private async edgeTargets(domains: Record<string, TRegisteredDomain>, name: TRecordName, keys: readonly string[]): Promise<Array<TRecordName & { key: string }>> {
		return (await outgoingEdgesOf(this.store, name, keys, AccessQuery.all)).map(({ type, target }) => {
			const label = String(target[NODE_KEY.type]);
			const domain = persistedDomainOf(domains, label);
			if (domain === undefined) throw new Error(`a contract follows ${name.label}.${type} to a ${label} record, but none of the loaded steppers declares the type ${label}`);
			return { key: type, label, id: String(target[domain.topology.id]) };
		});
	}

	/** Reads the records a contract's check names: each record of `names`, and each record that an edge among the fields `follows`
	 *  lists reaches from a record read, transitively, as the store holds each edge, with the record each edge reaches as a reference
	 *  among the fields of the record that holds it. Where the store doesn't hold a named record, the read skips it. Throws where a
	 *  name's type isn't declared, or an edge reaches a record of a type that isn't. */
	async namedRecords(domains: Record<string, TRegisteredDomain>, names: readonly TRecordName[], follows: readonly TField[]): Promise<TNamedRecord[]> {
		const accessLevel = AccessQuery.all;
		const visited = new Set<string>();
		const read: TNamedRecord[] = [];
		const visit = async (reaching: readonly TRecordName[]): Promise<void> => {
			const unread = reaching.filter((name) => !visited.has(curieOf(name)));
			unread.forEach((name) => visited.add(curieOf(name)));
			if (unread.length === 0) return;
			const reads = await Promise.all(
				unread.map(async (name) => {
					const domain = persistedDomainOf(domains, name.label);
					if (domain === undefined)
						throw new Error(`a contract's check refers to the ${name.label} record ${name.id}, but none of the loaded steppers declares the type ${name.label}`);
					const record: unknown = await this.store.readRecord({ label: name.label, schema: domain.schema }, name.id, accessLevel);
					return { name, domain, record: record === undefined ? undefined : (record as Record<string, unknown>) };
				}),
			);
			const reached = await Promise.all(
				reads.map(async ({ name, domain, record }) => {
					if (record === undefined) return [];
					// A field the contract states complete is read with the record; an edge is followed to the records it reaches.
					const edges = topologyEdges(domain.topology);
					const followed = follows.filter(({ persistedAs, key }) => persistedAs === name.label && edges[key] !== undefined).map(({ key }) => key);
					const targets = followed.length === 0 ? [] : await this.edgeTargets(domains, name, followed);
					// A record's followed edges are facts of it, each a reference to the record it reaches, as the store holds the edge.
					const reaching = Object.fromEntries(followed.map((key) => [key, targets.filter((target) => target.key === key).map(({ label, id }) => referenceTo(label, id))]));
					read.push({ name, fields: { ...record, ...reaching } });
					return targets.map(({ label, id }) => ({ label, id }));
				}),
			);
			await visit(reached.flat());
		};
		await visit(names);
		return read;
	}
}
