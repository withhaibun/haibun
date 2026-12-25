/**
 * The read of what a record's read states beside its fields and edges: its staleness, its held correction, the models that took part in it and its task states to the
 * call in force, each read in one bounded read over the record, and over the page for a page of records.
 */
import { itemAt } from "../../domains/item-at.js";
import type { TGraphQuery, TGraphQueryResult } from "../../steps/domains/quad-types.js";
import {
	CORRECTED_FIELD,
	correctionRead,
	MODEL_DERIVED_FIELD,
	stalenessRead,
	type TCorrectionRead,
	type TModelDerivation,
	type TStaleness,
} from "../domains/individual-with-edges.js";
import { readIdOf } from "../derivations/record-iri.js";
import { curieOf, NODE_KEY, type TRecordName } from "../domains/unit.js";
import { correctionsOfRecords } from "./corrections.js";
import { Influences } from "./influences.js";
import { rowsWithStale, staleOfRecords, type TStaleRecordsPorts } from "./stale-reads.js";
import { readTaskStates, taskTypes, type TTaskStatesPorts } from "./task-states.js";
import type { TTaskStatesRead } from "../domains/task-state.js";

/** `read`, the read of `record`, with its staleness, its held correction, the models that took part in it and its task states to the call in force. A record of a type
 *  that holds no task states (`taskTypes`) has none in its read. */
export async function withReadStates<T extends object>(
	ports: TTaskStatesPorts,
	record: TRecordName,
	read: T,
): Promise<T & { stale: TStaleness; corrected: TCorrectionRead; modelDerived: TModelDerivation; taskStates: TTaskStatesRead }> {
	const [stale, corrections, derived, taskStates] = await Promise.all([
		staleOfRecords(ports, [record]),
		correctionsOfRecords(ports, [record]),
		new Influences(ports.store).of([record]),
		taskTypes(ports.domains).has(record.label) ? readTaskStates(ports, [{ persistedAs: record.label, id: record.id }]) : { tasks: [] },
	]);
	return { ...read, stale: stalenessRead(stale.get(curieOf(record))), corrected: correctionRead(corrections.get(curieOf(record))), modelDerived: itemAt(derived, 0), taskStates };
}

/** The read states that a page's query asks for, which its records don't state unasked. */
type TReadStatesAsked = Pick<TGraphQuery, "corrections" | "derivations">;

/** Returns a page's query as the read states it asks for, and the query of the records, which a store reads. */
export const readStatesAsked = ({ corrections, derivations, ...records }: TGraphQuery) => ({ asked: { corrections, derivations }, records });

/** Returns `vertices`, the records of a page, each with its staleness to the call in force under `STALE_FIELD`, and with its held correction under `CORRECTED_FIELD` and the models that took part in it
 *  under `MODEL_DERIVED_FIELD` where `asked` asks for them. */
export async function rowsWithReadStates(
	ports: TStaleRecordsPorts,
	vertices: TGraphQueryResult["vertices"],
	{ corrections, derivations }: TReadStatesAsked,
): Promise<TGraphQueryResult["vertices"]> {
	const stale = await rowsWithStale(ports, vertices);
	if (corrections !== true && derivations !== true) return stale;
	const named = vertices.map((vertex) => ({ label: String(vertex[NODE_KEY.type]), id: readIdOf(vertex) }));
	const [held, models] = await Promise.all([
		corrections === true ? correctionsOfRecords(ports, named) : undefined,
		derivations === true ? new Influences(ports.store).of(named) : undefined,
	]);
	return stale.map((vertex, n) => ({
		...vertex,
		...(held === undefined ? {} : { [CORRECTED_FIELD]: correctionRead(held.get(curieOf(itemAt(named, n)))) }),
		...(models === undefined ? {} : { [MODEL_DERIVED_FIELD]: itemAt(models, n) }),
	}));
}
