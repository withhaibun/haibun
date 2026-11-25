/**
 * Writes and removes a batch of units through a store's verbs, one unit after another. A store without transactions writes and
 * removes a batch this way, and each unit it refuses is reported in its place while the others are written or removed.
 */
import { errorDetail } from "../../domains/util.js";
import { isWritten, NODE_KEY, unitRefusal, WRITE_VERB, type TRemoval, type TUnitRemoved, type TUnitWrite, type TUnitWritten, type TWritePort } from "../domains/unit.js";

/** The verbs that write a unit of a batch. */
type TUnitVerbs = Pick<TWritePort, "create" | "update" | "merge">;

/** Writes one unit of a batch through its verb, and returns the id of its record. */
const writeUnitOf = (port: TUnitVerbs, unit: TUnitWrite): Promise<string> => (unit.verb === WRITE_VERB.update ? port.update(unit.node, unit.version) : port[unit.verb](unit.node));

/** Writes each unit in order, and returns the id of each unit's record, or why the store didn't write it. */
export async function writeEach(port: TUnitVerbs, units: readonly TUnitWrite[]): Promise<TUnitWritten[]> {
	const written: TUnitWritten[] = [];
	for (const unit of units)
		written.push(
			await writeUnitOf(port, unit).then(
				(id) => ({ id }),
				(caught: unknown) => unitRefusal(caught, errorDetail(caught)),
			),
		);
	return written;
}

/** Makes each removal in order, and returns the record each removed, or why the store didn't make it. */
export async function removeEach(port: Pick<TWritePort, "remove">, removals: readonly TRemoval[]): Promise<TUnitRemoved[]> {
	const removed: TUnitRemoved[] = [];
	for (const removal of removals)
		removed.push(
			await port.remove(removal).then(
				() => ({ removed: { label: removal.label, id: removal.id } }),
				(caught: unknown) => ({ refused: errorDetail(caught) }),
			),
		);
	return removed;
}

/** Writes `units` through `store.writeMany` and returns the id of each unit's record, in their order. Throws where the store refuses a
 *  unit, with the refusal of each unit it refused. */
export async function writeAll(store: Pick<TWritePort, "writeMany">, units: readonly TUnitWrite[]): Promise<string[]> {
	if (units.length === 0) return [];
	const outcomes = await store.writeMany(units);
	const refused = outcomes.flatMap((outcome, at) => (isWritten(outcome) ? [] : [`unit ${at + 1}: ${outcome.refused}`]));
	if (refused.length > 0) throw new Error(`the store refused ${refused.length} of ${units.length} units: ${refused.join("; ")}`);
	return outcomes.filter(isWritten).map(({ id }) => id);
}

/** The type and the id of the record `unit` writes, as a refusal names it. */
const unitName = (unit: TUnitWrite | undefined): string =>
	unit === undefined ? "a unit the batch doesn't hold" : `${String(unit.node[NODE_KEY.type])} ${String(unit.node.id ?? unit.node[NODE_KEY.id])}`;

/** Writes `units` through `store.writeMany` and returns, in their order, whether the store wrote each: false for a unit it refused because
 *  its record changed since its caller's read, or, for a create, because it holds the record, as a compare-and-swap another writer won.
 *  Throws where the store refuses a unit for another cause, with the refusal of each such unit. */
export async function writeUnlessChanged(store: Pick<TWritePort, "writeMany">, units: readonly TUnitWrite[]): Promise<boolean[]> {
	if (units.length === 0) return [];
	const outcomes = await store.writeMany(units);
	if (outcomes.length !== units.length) throw new Error(`the store returned ${outcomes.length} outcomes of ${units.length} units`);
	const refused = outcomes.flatMap((outcome, at) => (isWritten(outcome) || outcome.changedSinceRead === true ? [] : [`the write of ${unitName(units[at])}: ${outcome.refused}`]));
	if (refused.length > 0) throw new Error(`the store refused ${refused.join("; ")}`);
	return outcomes.map(isWritten);
}
