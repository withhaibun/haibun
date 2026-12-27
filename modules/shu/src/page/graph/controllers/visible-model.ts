/**
 * The visible model of the graph scene, built once for each repaint. What is derived from it is held for it (`derivedOnce`): its sequence
 * nodes, for which the layered and sequence modes hold their layout in turn, and what its records state together.
 */
import type { GraphModel } from "../../../domains/graph-model.js";
import { visibleGraph, type TSceneData } from "../derivations/scene-data.js";
import { derivedOnce } from "../derivations/derived-once.js";
import type { TDrawnSummary } from "../derivations/effort-forecast.js";
import { intervalNodesOf, type TIntervalNode } from "../derivations/interval-model.js";

/** What the visible model reads of the scene, each read at the call. */
export type TVisibleModelDeps = {
	/** The inputs the model and its placement read. */
	data: () => TSceneData;
	/** The recorded time of each node. */
	times: () => ReadonlyMap<string, { ms: number }>;
	/** What the records of a model state together. */
	summarise: (model: GraphModel) => TDrawnSummary;
};

export class VisibleModel {
	#model?: GraphModel;
	readonly #intervalNodesOf = derivedOnce((model: GraphModel) => intervalNodesOf(model.nodes, this.deps.times()));
	readonly #summaryOf = derivedOnce((model: GraphModel) => this.deps.summarise(model));
	#pruned = 0;

	constructor(private readonly deps: TVisibleModelDeps) {}

	/** Drops what the last repaint built, so the next read builds the model once. */
	invalidate(): void {
		this.#model = undefined;
	}

	/** The model of the nodes and edges the scene shows. */
	get model(): GraphModel {
		if (this.#model) return this.#model;
		const { model, pruned } = visibleGraph(this.deps.data());
		this.#model = model;
		this.#pruned = pruned;
		return model;
	}

	/** The nodes prune took out of the model. */
	get pruned(): number {
		return this.#pruned;
	}

	/** The model's nodes as the input of the sequence mapper: the id, the type, the role its properties derive and the recorded time. */
	get intervalNodes(): TIntervalNode[] {
		return this.#intervalNodesOf(this.model);
	}

	/** What the model's records state together. */
	get summary(): TDrawnSummary {
		return this.#summaryOf(this.model);
	}
}
