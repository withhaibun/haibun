/**
 * The write of a gantt-bar reschedule: each record the drag moves is read, and its fields are written through the call the
 * record states under its `edit` link. A page doesn't name the step that writes a record; the record's read states it, where
 * the reader holds the write.
 */
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { statedLevel } from "@haibun/core/lib/domains/access-levels.js";
import { RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { callsAmongLinksOf } from "../../derivations/card-model.js";
import type { TCallOutcome } from "../../pipelines/call-step.js";

/** One record a reschedule writes: its type, its id and the fields it writes. */
export type TRescheduled = { label: string; id: string; data: Readonly<Record<string, string>> };

/** What a reschedule reads and calls: a record's read, and the call a link names. */
export type TRescheduleScope = { read: (label: string, id: string) => Promise<TCallOutcome<TIndividualWithEdges>>; follow: (link: TCallLink, why: string) => Promise<unknown> };

/** Why each write of a reschedule is called, as the conduit reports it. */
const RESCHEDULE_WHY = "polymorphic: drag gantt bar → reschedule task and its dependents";

/** Writes each record of `updates` through the `edit` call its read states, in order. Throws, naming the record, where a read
 *  is refused or a record doesn't state the call, so the writes after it aren't made; a refused write throws its refusal. Each write
 *  states the level the read stated, which the record is written at. */
export async function writeReschedule(scope: TRescheduleScope, updates: readonly TRescheduled[]): Promise<void> {
	for (const { label, id, data } of updates) {
		const read = await scope.read(label, id);
		if (!read.ok) throw new Error(`the ${label} "${id}" wasn't read, so its reschedule isn't written: ${read.refusal.error}`);
		const edit = callsAmongLinksOf(read.value.vertex)[RECORD_REL.edit];
		if (edit === undefined) throw new Error(`the ${label} "${id}" doesn't offer this page's key its ${RECORD_REL.edit} call, so its reschedule isn't written`);
		await scope.follow(
			{ ...edit, params: { ...edit.params, data: { ...data, [LinkRelations.ACCESS_LEVEL.rel]: statedLevel(read.value.vertex[LinkRelations.ACCESS_LEVEL.rel]) } } },
			RESCHEDULE_WHY,
		);
	}
}
