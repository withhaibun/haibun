/**
 * The read of what names a record the store holds as a reference, which each place that states an unheld record states the same way:
 * each record that reaches it through a declared edge, with the relation; the document the link that named it names, from the entry of the
 * reference in the Reading of the text that holds the link; whether the store holds that document; and whether the feature that read the
 * text still runs, so a later step of it may read the document. Each read states its bound (`declared-edge-reads.ts`).
 */
import { itemAt } from "../../domains/item-at.js";
import { READING_LABEL, SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { ReadingSchema, StatedRecordSchema } from "../../domains/record-history.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { REFUSAL_CAUSE, type TUnheldCause } from "../../domains/refusal.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { SYNTHETIC_FEATURE_NUM } from "../../domains/host-id.js";
import { fromJsonText } from "../../domains/json-text.js";
import { SEQ_PATH_FIELD, formatRecordName, levelPath, parseRecordName } from "../../actuality/domains/seq-path.js";
import { PAGE_ROWS } from "../../steps/domains/quad-types.js";
import { REFERENCE_MARK } from "../domains/unit.js";
import type { TTaskEdge, TTaskReadRefusal } from "../domains/task-state.js";
import { declaresType } from "./stale-reads.js";
import { declaringTexts, readingIdFor } from "./discourse-writes.js";
import { DECLARED_READ_BOUND, addressKey, declaredEdges, exceeded, firstReaching, reaching, readNamed, type TDeclaredReadPorts, type TRead } from "./declared-edge-reads.js";

/** What the read reads of a Reading: the statements it made and the step that read its text. */
const ReadingStatedSchema = ReadingSchema.pick({ stated: true, seqPath: true });

/** Each address of `addresses` once, in the order they are first stated. */
const distinct = (addresses: readonly TIndividualAddress[]): TIndividualAddress[] => [...new Map(addresses.map((address) => [addressKey(address), address])).values()];

/** Returns the record of the feature whose step `seqPath` names, or undefined where it names a call no feature makes. A step's record name
 *  is its feature's actuality and `[hostId, featureNum, scenario, step]`, and the feature's record is at `[hostId, featureNum, 0]`. */
function featureOf(seqPath: string): TIndividualAddress | undefined {
	const step = parseRecordName(seqPath);
	if (step === undefined)
		throw new Error(
			`a Reading gives ${seqPath} as the step that made it, and that isn't a step's record name. Read the Reading's text again, so that a new Reading records its step.`,
		);
	const [hostId, featureNum] = step.path;
	if (hostId === undefined || featureNum === undefined || featureNum === SYNTHETIC_FEATURE_NUM) return undefined;
	return { persistedAs: SEQ_PATH_LABEL, id: formatRecordName({ actuality: step.actuality, path: levelPath(hostId, featureNum, 0) }) };
}

/** Returns the document a Reading's entry of `reference` names, where its link named one. */
function definedIn(stated: readonly string[], reference: TIndividualAddress): TIndividualAddress | undefined {
	for (const entry of stated) {
		const record = fromJsonText(StatedRecordSchema).parse(entry);
		if (record.kind !== "reference" || record.label !== reference.persistedAs || record.id !== reference.id) continue;
		const document = record[LinkRelations.IS_DEFINED_BY.rel];
		return document === undefined ? undefined : { persistedAs: document.label, id: document.id };
	}
	return undefined;
}

/** Whether a read returned a record, and not a reference in its place. */
const holdsRecord = ({ vertex }: TRead): boolean => vertex[REFERENCE_MARK] !== true;

/**
 * Returns the `unheld` cause of each record of `references`, by its typed CURIE: each record that reaches it through a declared edge with
 * the relation, and, where the Reading of the text that holds such a link states a document in its entry of the reference, that document,
 * whether the store holds it, and whether the feature that read the text still runs. A record's Reading is the Reading that declared it, or
 * its own where the record is the text that holds the link. Refuses more than `DECLARED_READ_BOUND` references, and any read past it.
 */
export async function readReferenceNamings(ports: TDeclaredReadPorts, references: readonly TIndividualAddress[]): Promise<ReadonlyMap<string, TUnheldCause> | TTaskReadRefusal> {
	if (references.length === 0) return new Map();
	if (references.length > DECLARED_READ_BOUND) return exceeded(itemAt(references, 0).persistedAs, references.length);
	const named = await reaching(ports, declaredEdges(ports.domains), references);
	return "refused" in named ? named : await namingsOf(ports, references, named);
}

/** Returns the `unheld` cause of the one record `reference`, with the first records that name it, a page of them for each declared edge, and
 *  whether there are others. A reader may ask for any id, so what one such read reads doesn't grow with how many records name it. */
export async function readReferenceNaming(ports: TDeclaredReadPorts, reference: TIndividualAddress): Promise<TUnheldCause | TTaskReadRefusal> {
	const { edges, more } = await firstReaching(ports, declaredEdges(ports.domains), reference, PAGE_ROWS);
	const namings = await namingsOf(ports, [reference], edges);
	if ("refused" in namings) return namings;
	const cause = namings.get(addressKey(reference));
	if (cause === undefined) throw new Error(`the read of what names ${addressKey(reference)} returned no cause for it`);
	return more ? { ...cause, namedByMore: true } : cause;
}

/** Returns the `unheld` cause of each record of `references`, given the edges `named` that reach them. */
async function namingsOf(
	ports: TDeclaredReadPorts,
	references: readonly TIndividualAddress[],
	named: readonly TTaskEdge[],
): Promise<ReadonlyMap<string, TUnheldCause> | TTaskReadRefusal> {
	const namers = distinct(named.map(({ subject }) => subject));
	const namedOf = (reference: TIndividualAddress) => named.filter(({ object }) => addressKey(object) === addressKey(reference));
	const causeOf = (reference: TIndividualAddress): TUnheldCause => {
		const namedBy = namedOf(reference).map(({ subject, rel }) => ({ record: subject, rel }));
		return { cause: REFUSAL_CAUSE.unheld, ref: reference, ...(namedBy.length === 0 ? {} : { namedBy }) };
	};
	// A store that doesn't declare Readings holds no text whose link names a document.
	if (!declaresType(ports.domains, READING_LABEL)) return new Map(references.map((reference) => [addressKey(reference), causeOf(reference)]));
	const declaring = await declaringTexts(
		ports.store,
		namers.map(({ persistedAs, id }) => ({ label: persistedAs, id })),
	);
	const readingOf = (namer: TIndividualAddress): string => declaring.get(addressKey(namer))?.reading ?? readingIdFor(namer.persistedAs, namer.id);
	const readingReads = await readNamed(
		ports,
		[...new Set(namers.map(readingOf))].map((id) => ({ persistedAs: READING_LABEL, id })),
	);
	if ("refused" in readingReads) return readingReads;
	const readings = new Map(readingReads.map(({ address, vertex }) => [address.id, ReadingStatedSchema.parse(vertex)]));
	// X-DECISION: a reference two texts name by two documents states the document of the first record that names it, since one document
	// declares a record.
	const definitions = new Map(
		references.flatMap((reference) => {
			for (const { subject } of namedOf(reference)) {
				const reading = readings.get(readingOf(subject));
				const document = reading === undefined ? undefined : definedIn(reading.stated, reference);
				if (reading !== undefined && document !== undefined)
					return [[addressKey(reference), { document, feature: reading.seqPath === undefined ? undefined : featureOf(reading.seqPath) }] as const];
			}
			return [];
		}),
	);
	const definitionList = [...definitions.values()];
	const documents = await readNamed(ports, distinct(definitionList.map(({ document }) => document)));
	if ("refused" in documents) return documents;
	// A store that doesn't declare actuality's records holds no feature that runs.
	const featureReads = declaresType(ports.domains, SEQ_PATH_LABEL) ? definitionList.flatMap(({ feature }) => (feature === undefined ? [] : [feature])) : [];
	const features = await readNamed(ports, distinct(featureReads));
	if ("refused" in features) return features;
	const held = new Set(documents.filter(holdsRecord).map(({ address }) => addressKey(address)));
	const running = new Set(features.filter(({ vertex }) => vertex[SEQ_PATH_FIELD.actionStatus] === RECORDED_STATUS.running).map(({ address }) => addressKey(address)));
	return new Map(
		references.map((reference) => {
			const definition = definitions.get(addressKey(reference));
			const cause = causeOf(reference);
			if (definition === undefined) return [addressKey(reference), cause] as const;
			const { document, feature } = definition;
			const definedBy = { record: document, held: held.has(addressKey(document)), featureRuns: feature !== undefined && running.has(addressKey(feature)) };
			return [addressKey(reference), { ...cause, definedBy }] as const;
		}),
	);
}
