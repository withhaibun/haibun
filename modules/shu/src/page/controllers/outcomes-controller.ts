/**
 * OutcomesController: the records that the record a view shows generated (`prov:generated`), such as the commits that did a task's work. A
 * view follows a record, and the controller reads, in one read of the records the record names through the relation, the first of them as
 * cards with the count the read states. A record whose type doesn't state the relation has no outcomes, and no read asks for them.
 */
import type { ReactiveControllerHost } from "lit";
import { READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { outcomesOf, type TOutcomes } from "../derivations/card-model.js";
import { concernOfType, getEdgeRanges, getFieldRel } from "./catalog-controller.js";
import { FollowedReadController } from "./followed-read-controller.js";
import { queryRead } from "./read-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

/** The most outcome cards a row shows, before its count states the rest. */
export const OUTCOME_CARDS = 10;

/** Whether a record of `label` names the records it generated: its type states an edge of the relation, as a property can't name a record. */
const generates = (label: string): boolean => Object.keys(getEdgeRanges(label) ?? {}).some((edge) => getFieldRel(label, edge) === LinkRelations.GENERATED.rel);

export class OutcomesController extends FollowedReadController<TRecordName, TOutcomes> {
	constructor(host: ReactiveControllerHost) {
		super(host, async ({ label, id }) => {
			const read = await queryRead({
				referencedBy: { label, id, via: [LinkRelations.GENERATED.rel] },
				accessLevel: appAccessLevel(),
				bound: pageBound(OUTCOME_CARDS),
				offset: 0,
				present: READ_PRESENTATION.card,
			});
			return read.ok ? { ok: true, value: outcomesOf(read.value, concernOfType) } : read;
		});
	}

	override follow(record: TRecordName | undefined): Promise<void> {
		return super.follow(record !== undefined && generates(record.label) ? record : undefined);
	}
}
