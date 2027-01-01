/**
 * Brings the records a store holds to the shapes its types declare, as the store opens and before anything else reads it. The store that holds records of
 * another shape is updated a page at a time, each page in one transaction with the update's place, so an instance that stops partway continues from the last
 * page as it next starts. A store that can't be updated is refused before anything in it changes. A record an update changed links the activity that changed
 * it (`hbn:wasReshapedBy`) and keeps the links to its writers. The activity's record states the outcome, the type, the number of records updated, and when the update started and ended.
 */
import { NODE_KEY, referencedIds, referenceTo, type TNode, type TRecordName } from "../domains/unit.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { Access, LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { SEQ_PATH_FIELD } from "../../actuality/domains/seq-path.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { endRecord, type TStepRecord } from "../../actuality/derivations/step-records.js";
import type { IEventLogger } from "../../steps/ports.js";
import { itemAt } from "../../domains/item-at.js";
import {
	otherUpdateRefusal,
	type THeldShape,
	type TMovedFiles,
	type TMoveFile,
	type TListed,
	type TRewrite,
	type TSharedPart,
	type TStatedUpdate,
	type TStoredDeclaration,
	type TUpdateRun,
} from "../domains/record-updates.js";
import { UpdatePlan, type TTypeUpdate } from "../derivations/update-plan.js";
import type { IUpdatedStore } from "../ports.js";

/** What an update reads of the instance that runs it: the types whose records it compares, the updates its modules state, which are loaded only where a store needs one, the
 *  files that the records name, the record of an activity as it starts, the time, and the log. */
export type TUpdateContext = {
	readonly definitions: readonly TStoredDeclaration[];
	readonly updates: () => Promise<readonly TStatedUpdate[]>;
	readonly files: TMovedFiles;
	readonly started: (description: string) => TStepRecord;
	readonly now: () => string;
	readonly logger: Pick<IEventLogger, "info">;
};

/** What the record of an update's activity states of a record that several others owned. */
export const sharedPartSaid = ({ part, owners }: TSharedPart): string =>
	`${part} was a part of ${owners.join(" and ")}, and what it states is of one of them. The store doesn't state which, so it is a part of neither now and is held at ${Access.confidential}. Import each of them again from its source, or state the text again in the record it belongs to`;

/** What the record of an update's activity states of the records that a rename lists for the operator. */
const listedSaid = (label: string, { said, count, ids }: TListed): string =>
	`${count} ${label} records ${said}: ${ids.join(", ")}${count > ids.length ? ` and ${count - ids.length} more` : ""}`;

/** What the record of an update's activity and the log state of an update that ended. */
export const updateEndedSaid = (outcome: string, { label, updated, shared, listed }: Pick<TUpdateRun, "label" | "updated" | "shared" | "listed">): string =>
	[`${outcome}: ${updated} ${label} records updated`, ...listed.map((each) => listedSaid(label, each)), ...shared.map(sharedPartSaid)].join(". ");

const RESHAPED_BY = LinkRelations.WAS_RESHAPED_BY.rel;

/**
 * Returns what an update makes of each record it reads: the record as its type now states it, under the id the type now names it by, with a link to the activity `activity` beside each earlier
 * update of it. A file that the record names is moved in `files`. An activity's own record states who performed it, so it doesn't take the link.
 *
 * A part has one owner. A store that held one as a part of several, since each wrote it under one id, holds the text of whichever wrote last, so an update that names it leaves it to none of
 * them, at the most restricted level: given to each, it would state one record's text in another, for the readers of that one.
 */
// C-DECISION: an update isn't a writer. It states what a record's writers stated in the terms the type declares now, so a read of who wrote the record, which a vote or a model's
// authorship depends on, finds the writers it found before the update.
function rewriteBy({ label, id: idField, rewrite, beside, named }: TTypeUpdate, files: TMovedFiles, activity: string): TRewrite {
	const by = { label: SEQ_PATH_LABEL, id: activity };
	const linked = (node: TNode): TNode =>
		node[NODE_KEY.type] === SEQ_PATH_LABEL ? node : { ...node, [RESHAPED_BY]: [...[node[RESHAPED_BY] ?? []].flat(), referenceTo(by.label, by.id)] };
	return {
		readsOwners: named !== undefined,
		beside,
		of: (record, owners, reached) => {
			if (referencedIds(record[RESHAPED_BY]).includes(activity)) return undefined;
			const [moved, creates]: [string[], TNode[]] = [[], []];
			const move: TMoveFile = (from, to, digest) => {
				const placed = files.place(from, to, digest);
				moved.push(...(placed ?? []));
				return placed !== undefined;
			};
			const [node, name]: [TNode, TRecordName] = [linked(rewrite(record, reached, move, (node) => creates.push(linked(node)))), { label, id: String(record[idField]) }];
			if (owners.length > 1) return { node: { ...node, [LinkRelations.ACCESS_LEVEL.rel]: Access.confidential }, record: name, id: name.id, moved, creates, leaves: { owners, by } };
			const id = named === undefined || node[NODE_KEY.type] !== label ? name.id : named(node, owners[0]);
			return node === record && id === name.id ? undefined : { node, record: name, id, moved, creates };
		},
	};
}

export class StoreUpdate {
	constructor(
		private readonly store: IUpdatedStore,
		private readonly context: TUpdateContext,
	) {}

	/** Updates each type whose records have another shape than it declares, and states the shape of every type. */
	async run(): Promise<void> {
		const shapes = storedShapes(this.context.definitions);
		const held = await this.store.heldShapes(Object.keys(shapes));
		if (held.some(({ label, digest, holds, run }) => run !== undefined || (holds && digest !== shapes[label])))
			await this.update(new UpdatePlan(this.context.definitions, await this.context.updates()), held);
		await this.store.declare(shapes);
	}

	/** Updates each type `plan` finds an update of. Throws before anything changes where the store can't be updated. */
	private async update(plan: UpdatePlan, held: readonly THeldShape[]): Promise<void> {
		const updates = plan.updatesOf(held);
		const begun = await this.store.begin(
			updates.map((update) => ({ run: held.find(({ label }) => label === update.label)?.run ?? this.started(update), renames: update.renames })),
		);
		const other = begun.filter(({ label, to }) => to !== plan.shapes[label]);
		if (other.length > 0) throw new Error(otherUpdateRefusal(other.map(({ label }) => label)));
		// Every type's records are rewritten before the record of an activity is, so an update of the activities' own type reads none in the shape it leads to.
		const ended: { outcome: string; run: TUpdateRun }[] = [];
		for (const [at, update] of updates.entries()) ended.push({ outcome: update.outcome, run: await this.rewritten(update, itemAt(begun, at)) });
		for (const { outcome, run } of ended) await this.finish(outcome, run);
	}

	private started({ label, from, to, outcome, rewrites }: TTypeUpdate): TUpdateRun {
		return { label, from, to, activity: this.context.started(outcome), updated: 0, shared: [], after: null, moved: [], listed: [], ended: !rewrites };
	}

	/** Rewrites the records of one type page by page, removes the files that no record of it states then, and returns its update as the last page left it. */
	private async rewritten(update: TTypeUpdate, begun: TUpdateRun): Promise<TUpdateRun> {
		const { label, outcome } = update;
		this.context.logger.info(`[store-update] ${begun.after === null ? "started" : "continues"} an update of the store's ${label} records: ${outcome}`);
		const rewrite = rewriteBy(update, this.context.files, String(begun.activity[SEQ_PATH_FIELD.id]));
		let run = begun;
		while (!run.ended) run = await this.store.page(run, rewrite);
		this.context.files.remove(run.moved);
		return run;
	}

	/** Writes the record of an update's activity, and states the shape the type's records now have. */
	private async finish(outcome: string, run: TUpdateRun): Promise<void> {
		const said = updateEndedSaid(outcome, run);
		const ended = endRecord({ ...run.activity, [SEQ_PATH_FIELD.stepText]: said }, { status: RECORDED_STATUS.completed }, this.context.now());
		await this.store.finish(run, { ...ended, [NODE_KEY.type]: SEQ_PATH_LABEL });
		this.context.logger.info(`[store-update] ${said}`);
	}
}
