/**
 * Reads who wrote a record from the activity its store links it to. A store states that link itself, and only the engine writes the records of its own instance's activities, so the performer such a
 * record states is who wrote. The record of an activity that another instance recorded, written here through the store this instance serves or by an import, itself links the activity that
 * brought it here, so it is read apart (`isOwnActivity`) and is no evidence of who wrote a record here.
 */
import { actualityOf, parseRecordName, SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../../actuality/domains/seq-path.js";
import { actualityRecordOf } from "../../actuality/domains/step-in-flight.js";
import { runReadingAsTheInstance } from "../../domains/capability-context.js";
import { AccessQuery, LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { curieOf, referencedIds, referencedNames, type TRecordName } from "../domains/unit.js";
import { recordsNamed, type TRecordReader } from "./record-reads.js";

type TActivityRecord = Readonly<Record<string, unknown>>;

const activityName = (id: string): TRecordName => ({ label: SEQ_PATH_LABEL, id });

/** Whether `activity`, the record of an activity, is one this instance recorded. */
const isOwnActivity = (activity: TActivityRecord): boolean => referencedIds(activity[LinkRelations.WAS_GENERATED_BY.rel]).length === 0;

/** Reads the records of the activities `ids` name, by their ids, whatever the call in progress reads. */
async function activitiesNamed(store: TRecordReader, ids: readonly string[]): Promise<(id: string) => TActivityRecord | undefined> {
	const read = await recordsNamed(store, ids.map(activityName), AccessQuery.all);
	return (id) => read.get(curieOf(activityName(id)));
}

/** Returns the record of the activity that wrote the version the store holds of each record of `names`, by the record's typed CURIE, as this instance recorded it. A record whose
 *  writer isn't known is absent: its link names an activity that another instance recorded, that the store doesn't hold, or that hasn't ended. */
export function writingActivities(store: TRecordReader, names: readonly TRecordName[]): Promise<ReadonlyMap<string, TActivityRecord>> {
	return runReadingAsTheInstance(async () => {
		const linked = [...(await recordsNamed(store, names, AccessQuery.all))].flatMap(([curie, record]) => {
			const [writer] = [LinkRelations.WAS_REVISED_BY.rel, LinkRelations.WAS_GENERATED_BY.rel].flatMap((rel) => referencedNames(record[rel]));
			return writer?.label === SEQ_PATH_LABEL ? [{ curie, writer: writer.id }] : [];
		});
		const activity = await activitiesNamed(
			store,
			linked.map(({ writer }) => writer),
		);
		return new Map(
			linked.flatMap(({ curie, writer }) => {
				const record = activity(writer);
				return record !== undefined && isOwnActivity(record) && record[SEQ_PATH_FIELD.endedAtTime] !== undefined ? [[curie, record] as const] : [];
			}),
		);
	});
}

/** Which activities a write that carries another instance's records may write (`allowed`, each with whether the store holds it), and which of those it names the store holds. */
export type TCarriedActivities = { readonly allowed: ReadonlyMap<string, boolean>; readonly held: readonly string[] };

/**
 * Returns which of the activities `ids` name a write that carries another instance's records may write into this store. An activity of an actuality of this instance, the running one `running`
 * names or one the store holds, is none of them, so no carried record takes the name of a step of this instance. One the store doesn't hold may be added. A held one may be changed only by
 * `writer`, the principal who performed the activity that first wrote it here, and by no write that states none.
 */
export function carriedActivities(store: TRecordReader, ids: readonly string[], running: string, writer: string | undefined): Promise<TCarriedActivities> {
	return runReadingAsTheInstance(async () => {
		const named = ids.flatMap((id) => {
			const name = parseRecordName(id);
			return name === undefined ? [] : [{ id, actuality: name.actuality, root: actualityRecordOf(name.actuality) }];
		});
		const read = await activitiesNamed(
			store,
			named.flatMap(({ id, root }) => [id, root]),
		);
		const isOwn = (id: string): boolean => {
			const record = read(id);
			return record !== undefined && isOwnActivity(record);
		};
		const foreign = named
			.filter(({ id, actuality, root }) => actualityOf(actuality) !== actualityOf(running) && !isOwn(id) && !isOwn(root))
			.map(({ id }) => ({ id, broughtBy: referencedIds(read(id)?.[LinkRelations.WAS_GENERATED_BY.rel])[0] }));
		const bringing = await activitiesNamed(
			store,
			foreign.flatMap(({ broughtBy }) => broughtBy ?? []),
		);
		const performedByWriter = (activity: string): boolean => {
			const record = bringing(activity);
			return writer !== undefined && record !== undefined && isOwnActivity(record) && referencedIds(record[SEQ_PATH_EDGE.performedBy]).includes(writer);
		};
		return {
			allowed: new Map(foreign.flatMap(({ id, broughtBy }): [string, boolean][] => (broughtBy === undefined ? [[id, false]] : performedByWriter(broughtBy) ? [[id, true]] : []))),
			held: named.flatMap(({ id }) => (read(id) === undefined ? [] : [id])),
		};
	});
}
