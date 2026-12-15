/**
 * The visible model of the graph scene, built once for each repaint. The layered and sequence render types cache their layout on the
 * array reference of the sequence nodes and expect a fresh array only per repaint, so the model and its sequence nodes are held until
 * the repaint that invalidates them.
 */
import type { GraphModel } from "../../../domains/graph-model.js";
import { visibleGraph, type TSceneData } from "../derivations/scene-data.js";
import { intervalNodesOf, type TIntervalNode } from "../derivations/interval-model.js";

/** What the visible model reads of the scene, each read at the call. */
export type TVisibleModelDeps = {
	/** The inputs the model and its placement read. */
	data: () => TSceneData;
	/** The recorded time of each node. */
	times: () => ReadonlyMap<string, { ms: number }>;
};

export class VisibleModel {
	#model?: GraphModel;
	#intervalNodes?: TIntervalNode[];
	#pruned = 0;

	constructor(private readonly deps: TVisibleModelDeps) {}

	/** Drops what the last repaint built, so the next read builds the model and its sequence nodes once. */
	invalidate(): void {
		this.#model = undefined;
		this.#intervalNodes = undefined;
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
		if (this.#intervalNodes) return this.#intervalNodes;
		this.#intervalNodes = intervalNodesOf(this.model.nodes, this.deps.times());
		return this.#intervalNodes;
	}
}
