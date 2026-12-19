/**
 * The queues a written record joins and the store the staleness engine runs over, each held for one runtime. A stepper registers its
 * queue as its world is set. A store that writes the queues within its transactions reads them on each write, and states itself as the
 * engine's store as it opens. Where no queue is registered, a write leaves every record as it was.
 */
import type { TRuntime, TWorld } from "../../actuality/domains/world.js";
import type { TStalenessStore, TWriteQueuePort } from "../ports.js";

/** The queues each world's steppers register, by the stepper that registers each. */
const heldQueues = new WeakMap<TRuntime, Map<string, TWriteQueuePort>>();
/** The store each runtime's staleness engine runs over. */
const heldStores = new WeakMap<TRuntime, TStalenessStore>();

/** Registers the queue `stepperName` places written records in. A stepper registers one queue, and registering again replaces it. */
export function holdWriteQueue(world: TWorld, stepperName: string, queue: TWriteQueuePort): void {
	const held = heldQueues.get(world.runtime);
	if (held === undefined) heldQueues.set(world.runtime, new Map([[stepperName, queue]]));
	else held.set(stepperName, queue);
}

/** Returns the queues the world's steppers registered, in the order they registered them. */
export function writeQueuesOf(world: TWorld): readonly TWriteQueuePort[] {
	const held = heldQueues.get(world.runtime);
	return held === undefined ? [] : [...held.values()];
}

/** States `store` as the store the staleness engine of `world` runs over. A store that opens again states itself again. */
export function holdStalenessStore(world: TWorld, store: TStalenessStore): void {
	heldStores.set(world.runtime, store);
}

/** Returns the store the staleness engine of `world` runs over. Throws where no store stated itself, naming what states one. */
export function stalenessStoreOf(world: TWorld): TStalenessStore {
	const store = heldStores.get(world.runtime);
	if (store === undefined)
		throw new Error(
			"the staleness engine has no store to use. A store that writes each registered queue in the same transaction as a write registers itself with holdStalenessStore when it opens. Load a stepper whose store does that, and read staleness within a feature.",
		);
	return store;
}
