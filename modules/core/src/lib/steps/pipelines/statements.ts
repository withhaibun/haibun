/**
 * Reads the statements the graph holds and the provenance of each.
 *
 * A statement is a subject, a predicate and an object. statementsWith reads the statements of one predicate. It returns
 * each statement with the reading that asserted it, the line that contains the reading's step, and that line's status.
 * Each party in a row is a reference (`@id` + `@type`) and not a copied display string. A view renders each cell as a
 * link: the subject, the passage, the reading and the step of actuality.
 *
 * This module doesn't store a record. It projects what the store holds as RDF reification (`rdf:Statement`, subject,
 * predicate, object) with provenance. A coverage table is this read with the citation predicate and not a separate
 * report. Each row of the table holds a cited requirement and the status of the line that contains the citing step.
 */
import { RDF_STATEMENT } from "../../domains/vocabularies.js";
import { READING_LABEL, ReadingSchema, SEQ_PATH_LABEL, StatedRecordSchema, AccessQuery, type TStatedRecord } from "../../domains/resources.js";
import { individualRemedy, typeCollectionRemedy } from "../../domains/references.js";
import type { TOpenRef } from "../../transport/domains/rpc-wire.js";
import { fromJsonText } from "../../domains/json-text.js";
import { SEQ_PATH_FIELD, SeqPathSchema, formatRecordName, linePathOf, parseRecordName } from "../../actuality/domains/seq-path.js";
import type { IQuadStore } from "../ports.js";
import { readUpTo } from "../../records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";

/** A JSON-LD reference to an individual: its `@id` and its `@type`. */
export type TReference = { "@id": string; "@type": string };

/** One statement and its provenance. `assertedBy` is the line that contains the step of the asserting reading. `outcome`
 *  is that line's status. */
export type TStatementRow = {
	"@type": typeof RDF_STATEMENT;
	subject: TReference;
	predicate: string;
	object: TReference;
	reading?: TReference;
	assertedBy?: TReference;
	outcome?: string;
	unresolved?: TUnresolved;
};

/** What resolves a reference the store holds in place of a record: the remedies that open the record's address, where a write of it
 *  resolves the reference, and the records of its type. */
export type TUnresolved = { remedies: TOpenRef[] };

/** A reference a reading wrote in place of a record the store doesn't hold yet: the record it names, the reading that wrote it, and
 *  what resolves it. */
export type TUnresolvedReference = { reference: TReference; reading: TReference } & TUnresolved;

/** The store methods this read calls: quads by pattern, the version of a record, and the read of records. */
type TStatementStore = Pick<IQuadStore, "query" | "readRecords" | "readRecord" | "versionOf">;

/** Returns what resolves the reference to the `label` record `id`, or undefined where the store holds the record. */
async function unresolvedOf(store: TStatementStore, label: string, id: string): Promise<TUnresolved | undefined> {
	if ((await store.versionOf({ label, id })) !== null) return undefined;
	return { remedies: [individualRemedy({ persistedAs: label, id }), typeCollectionRemedy(label)] };
}

/** Returns each record a reading states with its reading, in the order the store returns the readings. */
async function statedByReadings(store: TStatementStore): Promise<Array<{ reading: string; record: TStatedRecord }>> {
	const readings = await readUpTo(store, { accessLevel: AccessQuery.all, label: READING_LABEL }, MAX_PAGE_ROWS);
	return readings.flatMap((reading) =>
		(Array.isArray(reading.stated) ? (reading.stated as string[]) : []).map((entry) => ({ reading: String(reading.id), record: fromJsonText(StatedRecordSchema).parse(entry) })),
	);
}

/** Maps the subject, predicate and object of each edge a reading states to that reading. It reads the `stated` records
 *  of each reading. */
async function readingsByStatement(store: TStatementStore): Promise<Map<string, string>> {
	const byStatement = new Map<string, string>();
	for (const { reading, record } of await statedByReadings(store)) if (record.kind === "edge") byStatement.set(`${record.s}\u0000${record.rel}\u0000${record.o}`, reading);
	return byStatement;
}

/** Returns each reference a reading wrote that the store still holds in place of its record, with what resolves it. */
export async function unresolvedReferences(store: TStatementStore): Promise<TUnresolvedReference[]> {
	const rows: TUnresolvedReference[] = [];
	for (const { reading, record } of await statedByReadings(store)) {
		if (record.kind !== "reference") continue;
		const unresolved = await unresolvedOf(store, record.label, record.id);
		if (unresolved !== undefined) rows.push({ reference: { "@id": record.id, "@type": record.label }, reading: { "@id": reading, "@type": READING_LABEL }, ...unresolved });
	}
	return rows;
}

/** The line that contains a reading's step, by the record name the reading states, with the line's status where the
 *  store holds its record. Throws where the reading doesn't state a step's record name. */
async function lineOf(store: TStatementStore, readingId: string, seqPath: string): Promise<Pick<TStatementRow, "assertedBy" | "outcome">> {
	const step = parseRecordName(seqPath);
	if (step === undefined)
		throw new Error(
			`the reading ${readingId} gives ${seqPath} as the step that made it, and that isn't a step's record name. Read the reading's passage again, so that a new reading records its step.`,
		);
	const line = formatRecordName({ ...step, path: linePathOf(step.path) });
	const status = (await store.readRecord({ label: SEQ_PATH_LABEL, schema: SeqPathSchema }, line, AccessQuery.all))?.[SEQ_PATH_FIELD.actionStatus];
	return { assertedBy: { "@id": line, "@type": SEQ_PATH_LABEL }, ...(status === undefined ? {} : { outcome: String(status) }) };
}

/**
 * Returns each edge made with `predicate` as a statement, in the order the store returns its quads. A row references
 * the reading that asserted the statement and the line that contains the reading's step. It holds that line's status as
 * `outcome`, and where its object is a reference the store holds in place of a record, what resolves it as `unresolved`. A reading's `stated` records don't hold a statement asserted by hand. That statement is still a row, and the
 * row doesn't reference a reading.
 */
export async function statementsWith(store: TStatementStore, predicate: string): Promise<TStatementRow[]> {
	const quads = await store.query({ predicate });
	const readings = await readingsByStatement(store);
	const rows: TStatementRow[] = [];
	for (const quad of quads) {
		const objectType = quad.objectType;
		// A quad without a target type is a literal property and doesn't relate the subject to another individual.
		if (!objectType) continue;
		const row: TStatementRow = {
			"@type": RDF_STATEMENT,
			subject: { "@id": quad.subject, "@type": quad.namedGraph },
			predicate,
			object: { "@id": String(quad.object), "@type": objectType },
		};
		const unresolved = await unresolvedOf(store, objectType, String(quad.object));
		if (unresolved !== undefined) row.unresolved = unresolved;
		const readingId = readings.get(`${quad.subject}\u0000${predicate}\u0000${String(quad.object)}`);
		if (readingId) {
			row.reading = { "@id": readingId, "@type": READING_LABEL };
			const seqPath = (await store.readRecord({ label: READING_LABEL, schema: ReadingSchema }, readingId, AccessQuery.all))?.seqPath;
			if (seqPath !== undefined) Object.assign(row, await lineOf(store, readingId, seqPath));
		}
		rows.push(row);
	}
	return rows;
}
