/**
 * IncomingGroupsController: the records that reach the record a view shows, in one group for each relation that points at its type. A
 * view follows a record, and the controller reads, for each edge the catalog declares with the record's type in its range, the first
 * records whose edge reaches the record, as cards, with the count the read states.
 */
import type { ReactiveControllerHost } from "lit";
import { READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { incomingGroupOf, type TIncomingGroup } from "../derivations/card-model.js";
import { refusalAmong, type TPageRefusal } from "../domains/refusal.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { concernOfType, incomingRelationsOf, type TIncomingRelation } from "./catalog-controller.js";
import { FollowedReadController } from "./followed-read-controller.js";
import { queryRead } from "./read-controller.js";

/** The most cards one group shows, before its count and the link to every record that reaches the record state the rest. */
export const INCOMING_GROUP_CARDS = 5;

/** Reads the group of the records that reach the record `label` `id` through `relation`, undefined where none does. */
async function groupRead({ label, id }: TRecordName, relation: TIncomingRelation): Promise<TCallOutcome<TIncomingGroup | undefined>> {
	const read = await queryRead({
		label: relation.from,
		references: { label, id, via: [relation.edge] },
		accessLevel: AccessQuery.all,
		bound: pageBound(INCOMING_GROUP_CARDS),
		offset: 0,
		present: READ_PRESENTATION.card,
	});
	return read.ok ? { ok: true, value: incomingGroupOf(relation, read.value, concernOfType(relation.from)) } : read;
}

/** The read of each relation's group. One refused read leaves the other groups shown. */
export class IncomingGroupsController extends FollowedReadController<TRecordName, readonly TCallOutcome<TIncomingGroup | undefined>[]> {
	constructor(host: ReactiveControllerHost) {
		super(host, async (record) => ({ ok: true, value: await Promise.all(incomingRelationsOf(record.label).map((relation) => groupRead(record, relation))) }));
	}

	/** The groups of the record the view follows that hold a record, in the order the catalog declares their edges. */
	get groups(): readonly TIncomingGroup[] {
		return (this.page ?? []).flatMap((read) => (read.ok && read.value !== undefined ? [read.value] : []));
	}

	/** Why a group's read was refused, where one was. */
	get refusal(): TPageRefusal | undefined {
		return refusalAmong(this.page ?? [], () => void this.refresh());
	}
}
