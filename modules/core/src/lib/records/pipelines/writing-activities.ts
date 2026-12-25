/**
 * Reads who wrote a record from the activity its store links it to. A store states that link itself, and only the engine writes the records of its own instance's activities, so the performer such a
 * record states is who wrote. The record of an activity that another instance recorded, written here through the store this instance serves or by an import, itself links the activity that
 * brought it here, so it is read apart (`isOwnActivity`) and is no evidence of who wrote a record here.
 */
import { actualityOf, parseRecordName, SEQ_PATH_EDGE } from "../../actuality/domains/seq-path.js";
import { actualityRecordOf } from "../../actuality/domains/step-in-flight.js";
import { runReadingAsTheInstance } from "../../domains/capability-context.js";
import { AccessQuery, INFLUENCE_LABEL, LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { curieOf, referencedIds, type TRecordName } from "../domains/unit.js";
import { recordsNamed, type TRecordReader } from "./record-reads.js";

type TActivityRecord = Readonly<Record<string, unknown>>;

const activityName = (id: string): TRecordName => ({ label: SEQ_PATH_LABEL, id });

/** Whether `activity`, the record of an activity, is one this instance recorded. */
const isOwnActivity = (activity: TActivityRecord): boolean => referencedIds(activity[LinkRelations.WAS_GENERATED_BY.rel]).length === 0;

/** What a write that carries another instance's records may write of what wrote them, by its typed CURIE (`allowed`, each with whether the store holds it), and which of those it names the store
 *  holds (`held`). */
export type TCarriedProvenance = { readonly allowed: ReadonlyMap<string, boolean>; readonly held: readonly string[] };

/** The types of the records that state what wrote a record. */
export const PROVENANCE_LABELS: ReadonlySet<string> = new Set([SEQ_PATH_LABEL, INFLUENCE_LABEL]);

/**
 * Returns which of `names`, records of activities and influences, a write that carries another instance's records may write into this store. One the store doesn't hold may be added. A held influence
 * may not be changed. An activity of an actuality of this instance, the running one `running` names or one the store holds, is none of them, so no carried record takes the name of a step of
 * this instance, and a held activity may be changed only by `writer`, the principal who performed the activity that first wrote it here, and by no write that states none.
 */
export function carriedProvenance(store: TRecordReader, names: readonly TRecordName[], running: string, writer: string | undefined): Promise<TCarriedProvenance> {
	return runReadingAsTheInstance(async () => {
		const activities = names.flatMap(({ label, id }) => {
			const name = label === SEQ_PATH_LABEL ? parseRecordName(id) : undefined;
			return name === undefined ? [] : [{ id, actuality: name.actuality, root: actualityRecordOf(name.actuality) }];
		});
		const influences = names.filter(({ label }) => label === INFLUENCE_LABEL);
		const read = await recordsNamed(store, [...activities.flatMap(({ id, root }) => [id, root]).map(activityName), ...influences], AccessQuery.all);
		const activity = (id: string) => read.get(curieOf(activityName(id)));
		const isOwn = (id: string): boolean => {
			const record = activity(id);
			return record !== undefined && isOwnActivity(record);
		};
		const foreign = activities
			.filter(({ id, actuality, root }) => actualityOf(actuality) !== actualityOf(running) && !isOwn(id) && !isOwn(root))
			.map(({ id }) => ({ name: curieOf(activityName(id)), broughtBy: referencedIds(activity(id)?.[LinkRelations.WAS_GENERATED_BY.rel])[0] }));
		const bringing = await recordsNamed(
			store,
			foreign.flatMap(({ broughtBy }) => (broughtBy === undefined ? [] : [activityName(broughtBy)])),
			AccessQuery.all,
		);
		const performedByWriter = (broughtBy: string): boolean => {
			const record = bringing.get(curieOf(activityName(broughtBy)));
			return writer !== undefined && record !== undefined && isOwnActivity(record) && referencedIds(record[SEQ_PATH_EDGE.performedBy]).includes(writer);
		};
		const named = [...activities.map(({ id }) => activityName(id)), ...influences].map(curieOf);
		return {
			allowed: new Map([
				...foreign.flatMap(({ name, broughtBy }): [string, boolean][] => (broughtBy === undefined ? [[name, false]] : performedByWriter(broughtBy) ? [[name, true]] : [])),
				...influences.map(curieOf).flatMap((name): [string, boolean][] => (read.has(name) ? [] : [[name, false]])),
			]),
			held: named.filter((name) => read.has(name)),
		};
	});
}
