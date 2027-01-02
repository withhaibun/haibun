/**
 * The ports of the records area that a store implements: a queue a written record joins within the transaction that writes it, the
 * store the staleness engine reads and writes, with the store keys a run of work read, and the store whose records are updated as it opens.
 */
import type { THeldShape, TRenamed, TRenamedFields, TRewrite, TStartingUpdate, TUpdateRun } from "./domains/record-updates.js";
import type { TStoredShapes } from "./domains/stored-shapes.js";
import type { TNode, TRemoval } from "./domains/unit.js";
import type { IQuadLayer } from "../steps/ports.js";
import type { TStatedUnit } from "./derivations/unit-parts.js";
import type { TQueueStore } from "./pipelines/queue.js";

/** Writes one record within the transaction that wrote the unit, so the queue's entry commits with the record it names or not at
 *  all. A record the store holds already is left as it is. */
export type TQueueWrite = (node: TNode) => Promise<void>;

/** A queue's port: `needed` determines what a unit joins the queue with, and `neededOfRemoval` what a removal does, each outside any transaction, since it reads what the store holds;
 *  `write` writes each entry as the registering stepper's own act, inside the transaction that writes the unit, so the step that wrote
 *  the unit isn't held to the queue's record. A store calls them in that order, and only where a record was returned. */
export type TWriteQueuePort = {
	needed(unit: TStatedUnit): Promise<readonly TNode[]>;
	/** A queue without it takes no removal. */
	neededOfRemoval?(removal: TRemoval): Promise<readonly TNode[]>;
	write(node: TNode, write: TQueueWrite): Promise<void>;
};

/** The store the staleness engine runs over, which a store that writes the queues within its transactions states: the store each tick
 *  reads and writes, and `readingKeys`, which runs work and returns its value with the keys of the store's reads while it ran, held apart
 *  from the trace of the feature that runs beside it. */
export type TStalenessStore = { readonly store: TQueueStore; readingKeys<T>(within: () => Promise<T>): Promise<{ readonly value: T; readonly readKeys: readonly string[] }> };

/** A store whose records are updated to the shapes its types declare, as it opens and before anything else reads it (`StoreUpdate`). */
export interface IUpdatedStore {
	/** Returns what the store holds of each type `labels` names, and changes nothing. */
	heldShapes(labels: readonly string[]): Promise<THeldShape[]>;
	/** States each of `starting` whose type's records have the shape it leads from, and stops stating that shape, so a version that declares it refuses the store. It renames the values that the update
	 *  renames in the same transaction. The store then holds a table of each type an updated record may reach. Returns the update of each type, in the order of `starting`: as the store holds it where the update
	 *  hasn't ended, and as ended where another process ended it. */
	begin(starting: readonly TStartingUpdate[]): Promise<readonly TUpdateRun[]>;
	/** Rewrites the next records after the place of the update `run`, a page at most, in one transaction with that place, and returns the update as the page
	 *  leaves it. An update that another process ended is returned as ended. Throws `RecordNotUpdated` for a record that can't be updated,
	 *  and the page then changes nothing. */
	page(run: TUpdateRun, rewrite: TRewrite): Promise<TUpdateRun>;
	/** Writes the record `activity` of an update that ended, states the shape its type's records have, and drops the update. Changes nothing where another process did. */
	finish(run: TUpdateRun, activity: TNode): Promise<void>;
	/** States the shape of each type of `shapes`, whose records the store holds in that shape or holds none of. */
	declare(shapes: TStoredShapes): Promise<void>;
}

/** A layer of quads kept from one process to the next, which opened so its records can be updated. It holds each type's shape and the updates that haven't ended. */
export interface IUpdatedLayer extends IQuadLayer {
	heldShape(label: string): THeldShape;
	/** Returns the update of the records of the type `label` that hasn't ended, or undefined where the layer holds none. */
	updateOf(label: string): TUpdateRun | undefined;
	/** Holds an update of the records of a type as it stands, during which the layer states no shape of them. */
	holdUpdate(run: TUpdateRun): void;
	/** Renames the values of the fields of every record of the type `label`, and of every reference to one, and returns what it renamed. */
	renameValues(label: string, renames: TRenamedFields): TRenamed;
	/** Drops an update that ended, and states the shape its records have. */
	endUpdate(run: TUpdateRun): void;
	/** Returns the next `limit` subjects of a graph after `after` in the order of their names, or from the first where it is null. */
	subjectsAfter(namedGraph: string, after: string | null, limit: number): string[];
	/** States the shape of each type, and refuses a layer that holds records of another shape. */
	declareShapes(): void;
	close(): void;
}
