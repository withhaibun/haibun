/**
 * OutcomesController: the records that the record a view shows generated (`prov:generated`), such as the commits that did a task's work. A
 * view follows a record, and the controller reads, in one read of the records the record names through the relation, the first of them as
 * cards with the count the read states. It reads once for each record whose type states the relation, and holds the outcomes or the
 * refusal of the read. A record whose type doesn't state the relation has no outcomes, and no read asks for them.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { outcomesOf, type TOutcomes } from "../derivations/card-model.js";
import { noteReadAgain, type TPageRefusal } from "../domains/refusal.js";
import { concernOfType, getEdgeRanges, getFieldRel } from "./catalog-controller.js";
import { queryRead } from "./read-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

/** The most outcome cards a row shows, before its count states the rest. */
export const OUTCOME_CARDS = 10;

/** Whether a record of `label` names the records it generated: its type states an edge of the relation, as a property can't name a record. */
const generates = (label: string): boolean => Object.keys(getEdgeRanges(label) ?? {}).some((edge) => getFieldRel(label, edge) === LinkRelations.GENERATED.rel);

export class OutcomesController implements ReactiveController {
	/** The outcomes of the record the controller follows, once they are read. */
	outcomes: TOutcomes | undefined = undefined;
	/** Why the read was refused, where it was. */
	refusal: TPageRefusal | undefined = undefined;
	private readonly host: ReactiveControllerHost;
	private followed: string | undefined = undefined;
	private record: TRecordName | undefined = undefined;

	constructor(host: ReactiveControllerHost) {
		this.host = host;
		host.addController(this);
	}

	hostConnected(): void {
		void this.again();
	}

	/** Follows the record `record`, or none where `record` is undefined, and reads its outcomes where it isn't the record the controller
	 *  follows. */
	follow(record: TRecordName | undefined): Promise<void> {
		const key = record === undefined ? undefined : `${record.label}:${record.id}`;
		if (this.followed === key) return Promise.resolve();
		[this.followed, this.record] = [key, record];
		[this.outcomes, this.refusal] = [undefined, undefined];
		return record === undefined || key === undefined || !generates(record.label) ? Promise.resolve() : this.read(key, record);
	}

	/** Reads the outcomes of the record the controller follows again, as a reader asks where the read was refused. */
	again(): Promise<void> {
		const { record } = this;
		this.followed = undefined;
		return this.follow(record);
	}

	private async read(key: string, { label, id }: TRecordName): Promise<void> {
		const outcome = await queryRead({
			referencedBy: { label, id, via: [LinkRelations.GENERATED.rel] },
			accessLevel: appAccessLevel(),
			bound: pageBound(OUTCOME_CARDS),
			offset: 0,
			present: READ_PRESENTATION.card,
		});
		if (this.followed !== key) return;
		if (outcome.ok) this.outcomes = outcomesOf(outcome.value, concernOfType);
		else this.refusal = noteReadAgain(outcome.refusal, () => void this.again());
		this.host.requestUpdate();
	}
}
