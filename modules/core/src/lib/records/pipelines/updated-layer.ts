/** Updates the records of a layer of quads that is kept from one process to the next, such as a SQLite file, to the shapes this version declares, before anything else reads it. */
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { marksReference } from "../../steps/pipelines/own-layer-store.js";
import { statedLevel, type TRegisteredDomain } from "../../domains/resources.js";
import { runEngineCopy, runEngineWrite } from "../domains/engine-writes.js";
import { afterPage, endedElsewhere, heldElsewhere, RecordNotUpdated, UPDATE_PAGE, type THeldShape, type TRewrite, type TUpdateRun } from "../domains/record-updates.js";
import type { TNode } from "../domains/unit.js";
import { nodeOf, recordNode } from "../derivations/unit-parts.js";
import { readDeclarationsOf, recordsOfQuads, type TReadDeclarations } from "../derivations/read-records.js";
import type { IUpdatedLayer, IUpdatedStore } from "../ports.js";
import { StoreUpdate, type TUpdateContext } from "./store-update.js";

/** A layer's records as a store reads and writes them, with the updates the layer holds. */
// C-DECISION: each page reads its update's place in the transaction that writes the page, so two processes that open one layer rewrite each record once, and neither waits for the other.
class UpdatedQuadStore extends QuadStore implements IUpdatedStore {
	constructor(
		private readonly layer: IUpdatedLayer,
		declarations: () => TReadDeclarations,
	) {
		super(newStoreChain(), undefined, declarations, undefined, layer);
	}

	heldShapes(labels: readonly string[]): Promise<THeldShape[]> {
		return Promise.resolve(labels.map((label) => this.layer.heldShape(label)));
	}

	begin(runs: readonly TUpdateRun[]): Promise<TUpdateRun[]> {
		const begun = (run: TUpdateRun): TUpdateRun => {
			const held = heldElsewhere(run, this.layer.heldShape(run.label));
			if (held === undefined) this.layer.holdUpdate(run);
			return held ?? run;
		};
		return Promise.resolve(this.atomically(() => runs.map(begun)));
	}

	// biome-ignore lint/suspicious/useAwait: a page that refuses a record rejects rather than throws, as a store's write does
	async page(begun: TUpdateRun, rewrite: TRewrite): Promise<TUpdateRun> {
		return this.atomically(() => {
			const { label } = begun;
			const run = this.layer.heldShape(label).run ?? endedElsewhere(begun);
			if (run.ended) return run;
			const ids = this.layer.subjectsAfter(label, run.after, UPDATE_PAGE);
			const next = afterPage(
				run,
				ids,
				runEngineCopy(() => ids.filter((id) => this.rewritten(label, id, rewrite)).length),
			);
			this.layer.holdUpdate(next);
			return next;
		});
	}

	async finish(run: TUpdateRun, activity: TNode): Promise<void> {
		if (this.layer.heldShape(run.label).run === undefined) return;
		await runEngineWrite(() => this.merge(activity));
		this.layer.endUpdate(run);
	}

	declare(): Promise<void> {
		this.layer.declareShapes();
		return Promise.resolve();
	}

	/** Rewrites one record in place, and returns whether it did: a subject that isn't a held record, such as a reference, is left as it is. */
	private rewritten(label: string, id: string, rewrite: TRewrite): boolean {
		const quads = [...this.quads.ofSubject(label, id)];
		const [held] = this.holds({ label, id }) ? recordsOfQuads(quads.filter((quad) => !marksReference(quad))) : [];
		if (held === undefined) return false;
		try {
			const next = rewrite(nodeOf(label, { ...recordNode(held.fields, held.edges), accessLevel: statedLevel(held.level) }));
			this.removeQuads(quads);
			this.applyOwnWhole(this.rewrittenUnitOf(next), new Map());
			return true;
		} catch (cause) {
			throw new RecordNotUpdated({ label, id }, cause);
		}
	}
}

/** Updates the records of `layer`, which opened for it, to the shapes `context` declares, and returns the layer, or closes it where it can't be updated. `domains` declares every type the
 *  layer holds. */
export async function updatedLayer<L extends IUpdatedLayer>(layer: L, domains: Record<string, TRegisteredDomain>, context: TUpdateContext): Promise<L> {
	try {
		await new StoreUpdate(new UpdatedQuadStore(layer, () => readDeclarationsOf(domains)), context).run();
		return layer;
	} catch (refused) {
		layer.close();
		throw refused;
	}
}
