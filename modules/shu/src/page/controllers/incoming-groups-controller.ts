/**
 * IncomingGroupsController: the records that reach the record a view shows, in one group for each relation that points at its type. A
 * view follows a record, and the controller reads, for each edge the catalog declares with the record's type in its range, the first
 * records whose edge reaches the record, as cards, with the count the read states. It reads once for each record, and holds the groups
 * that hold a record and the refusal of the first read the site refused.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import { pageBound } from "@haibun/core/lib/steps/domains/quad-types.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { incomingGroupOf, type TIncomingGroup } from "../derivations/card-model.js";
import { noteReadAgain, type TPageRefusal } from "../domains/refusal.js";
import { concernOfType, incomingRelationsOf } from "./catalog-controller.js";
import { queryRead } from "./read-controller.js";

/** The most cards one group shows, before its count and the link to every record that reaches the record state the rest. */
export const INCOMING_GROUP_CARDS = 5;

export class IncomingGroupsController implements ReactiveController {
	/** The groups of the record the controller follows that hold a record, in the order the catalog declares their edges. */
	groups: readonly TIncomingGroup[] = [];
	/** Why a group's read was refused, where one was. */
	refusal: TPageRefusal | undefined = undefined;
	private readonly host: ReactiveControllerHost;
	private followed: string | undefined = undefined;
	private record: TRecordName | undefined = undefined;

	constructor(host: ReactiveControllerHost) {
		this.host = host;
		host.addController(this);
	}

	/** A view that is attached again reads the groups of the record it follows again, since a read that finished while it was detached
	 *  didn't request its update. */
	hostConnected(): void {
		void this.again();
	}

	/** Follows the record `record`, or none where `record` is undefined, and reads its groups where it isn't the record the controller
	 *  follows. A record that nothing reaches doesn't read. */
	follow(record: TRecordName | undefined): Promise<void> {
		const key = record === undefined ? undefined : `${record.label}:${record.id}`;
		if (this.followed === key) return Promise.resolve();
		[this.followed, this.record] = [key, record];
		[this.groups, this.refusal] = [[], undefined];
		return record === undefined || key === undefined ? Promise.resolve() : this.read(key, record);
	}

	/** Reads the groups of the record the controller follows again, as a reader asks where a read was refused. */
	again(): Promise<void> {
		const { record } = this;
		this.followed = undefined;
		return this.follow(record);
	}

	/** Reads the first records of each relation that reaches the record, and requests the host's update with them where the controller
	 *  still follows the record. */
	private async read(key: string, { label, id }: TRecordName): Promise<void> {
		const reads = await Promise.all(
			incomingRelationsOf(label).map(async (relation) => {
				const outcome = await queryRead({
					label: relation.from,
					references: { label, id, via: [relation.edge] },
					accessLevel: AccessQuery.all,
					bound: pageBound(INCOMING_GROUP_CARDS),
					offset: 0,
					present: READ_PRESENTATION.card,
				});
				return outcome.ok ? { group: incomingGroupOf(relation, outcome.value, concernOfType(relation.from)) } : { refusal: outcome.refusal };
			}),
		);
		if (this.followed !== key) return;
		this.groups = reads.flatMap((read) => ("group" in read && read.group !== undefined ? [read.group] : []));
		const firstRefusal = reads.find((read): read is { refusal: TPageRefusal } => "refusal" in read)?.refusal;
		this.refusal = firstRefusal === undefined ? undefined : noteReadAgain(firstRefusal, () => void this.again());
		this.host.requestUpdate();
	}
}
