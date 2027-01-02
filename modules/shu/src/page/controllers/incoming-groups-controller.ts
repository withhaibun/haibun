/**
 * IncomingGroupsController: the records that reach the record a view shows, in one group for each relation that points at its type. A
 * view follows a record, and the controller reads, for each edge the catalog declares with the record's type in its range, the first
 * records whose edge reaches the record, as cards, with the count the read states. A record that was recalled is left out, and its count with it.
 * A write of a record a group shows, such as a new name or its recall, reads the groups again. A new record of a group changes the record the view follows, which the view reads again.
 */
import type { ReactiveControllerHost } from "lit";
import { MAX_CARD_PAGE_ROWS, READ_PRESENTATION } from "@haibun/core/lib/steps/domains/card-projection.js";
import { pageBound, subjectKey } from "@haibun/core/lib/steps/domains/quad-types.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { curieOf, recordKey, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { incomingGroupOf, type TIncomingGroup } from "../derivations/card-model.js";
import { refusalAmong, type TPageRefusal } from "../domains/refusal.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { catalog, incomingRelationsOf, type TIncomingRelation } from "./catalog-controller.js";
import { hasEventStream, subscribeBatchedEvents } from "./event-stream-controller.js";
import { FollowedReadController } from "./followed-read-controller.js";
import { queryRead } from "./read-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

/** The most cards one group shows before a reader asks for more, which shows up to `MAX_CARD_PAGE_ROWS`. Its count links to every record past those. */
export const INCOMING_GROUP_CARDS = 5;

/** Names a group by its relation: the type of its records and their edge. */
export const incomingGroupKey = ({ from, edge }: Pick<TIncomingRelation, "from" | "edge">): string => `${from}:${edge}`;

/** Reads the first `cards` of the group of the records that reach the record `label` `id` through `relation`, undefined where none does. */
async function groupRead({ label, id }: TRecordName, relation: TIncomingRelation, cards: number): Promise<TCallOutcome<TIncomingGroup | undefined>> {
	const read = await queryRead({
		label: relation.from,
		references: { label, id, via: [relation.edge] },
		accessLevel: appAccessLevel(),
		bound: pageBound(cards),
		offset: 0,
		present: READ_PRESENTATION.card,
		withoutRecalled: true,
	});
	return read.ok ? { ok: true, value: incomingGroupOf(relation, read.value, catalog().requireType(relation.from)) } : read;
}

/** The read of each relation's group. One refused read leaves the other groups shown. */
export class IncomingGroupsController extends FollowedReadController<TRecordName, readonly TCallOutcome<TIncomingGroup | undefined>[]> {
	/** The groups a reader asked for more of, by their keys, and the record they are of. */
	readonly #opened = new Set<string>();
	#of: string | undefined;
	#unsubscribe: (() => void) | undefined;

	constructor(host: ReactiveControllerHost) {
		super(host, async (record) => {
			const cardsOf = (relation: TIncomingRelation): number => (this.#opened.has(incomingGroupKey(relation)) ? MAX_CARD_PAGE_ROWS : INCOMING_GROUP_CARDS);
			return { ok: true, value: await Promise.all(incomingRelationsOf(record.label).map((relation) => groupRead(record, relation, cardsOf(relation)))) };
		});
	}

	override hostConnected(): void {
		super.hostConnected();
		if (!hasEventStream()) return;
		// The view reads the record it follows again once a broken stream opens again, and the groups are read after it.
		this.#unsubscribe = subscribeBatchedEvents({
			onBatch: (events) => {
				const shown = new Set(this.groups.flatMap(({ cards }) => cards.map(({ address: { persistedAs, id } }) => recordKey({ label: persistedAs, id }))));
				if (shown.size > 0 && extractQuadsFromEvents(events).some((quad) => shown.has(subjectKey(quad)))) this.reread();
			},
			onReconnect: () => undefined,
		});
	}

	override hostDisconnected(): void {
		this.#unsubscribe?.();
		this.#unsubscribe = undefined;
		super.hostDisconnected();
	}

	override follow(followed: TRecordName | undefined, from?: object): Promise<void> {
		const of = followed === undefined ? undefined : curieOf(followed);
		if (of !== this.#of) this.#opened.clear();
		this.#of = of;
		return super.follow(followed, from);
	}

	/** Shows more of `group`'s records, up to `MAX_CARD_PAGE_ROWS`, until the view follows another record. */
	async showMore(group: TIncomingGroup): Promise<void> {
		this.#opened.add(incomingGroupKey(group));
		await this.refresh();
	}

	/** How many more of `group`'s records `showMore` shows. */
	moreOf(group: TIncomingGroup): number {
		return this.#opened.has(incomingGroupKey(group)) ? 0 : Math.min(group.counts.total, MAX_CARD_PAGE_ROWS) - group.cards.length;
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
