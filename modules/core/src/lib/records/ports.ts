/**
 * The ports of the records area that a store implements: a queue a written record joins within the transaction that writes it, and the
 * store the staleness engine reads and writes, with the store keys a run of work read, and the files of a suite whose records an
 * actuality reads.
 */
import type { IQuadLayer } from "../steps/ports.js";
import type { TNode } from "./domains/unit.js";
import type { TUnitParts } from "./derivations/unit-parts.js";
import type { TQueueStore } from "./pipelines/queue.js";

/** Writes one record within the transaction that wrote the unit, so the queue's entry commits with the record it names or not at
 *  all. A record the store holds already is left as it is. */
export type TQueueWrite = (node: TNode) => Promise<void>;

/** A queue's port: `needed` determines what a unit joins the queue with, outside any transaction, since it reads what the store holds;
 *  `write` writes each entry as the registering stepper's own act, inside the transaction that writes the unit, so the step that wrote
 *  the unit isn't held to the queue's record. A store calls them in that order, and only where `needed` returned a record. */
export type TWriteQueuePort = { needed(unit: TUnitParts): Promise<readonly TNode[]>; write(node: TNode, write: TQueueWrite): Promise<void> };

/** The store the staleness engine runs over, which a store that writes the queues within its transactions states: the store each tick
 *  reads and writes, and `readingKeys`, which runs work and returns its value with the keys of the store's reads while it ran, held apart
 *  from the trace of the feature that runs beside it. */
export type TStalenessStore = { readonly store: TQueueStore; readingKeys<T>(within: () => Promise<T>): Promise<{ readonly value: T; readonly readKeys: readonly string[] }> };

/** The files of a suite whose records an actuality reads: where the file a setting names is, a file of a package by the package's place
 *  as a config names its base, then the text of the suite's file and its store opened read-only. Each of the two is undefined where the
 *  file isn't there. */
export type TSuiteFiles = { located(named: string): string; text(file: string): string | undefined; store(file: string, quads: number): IQuadLayer | undefined };
