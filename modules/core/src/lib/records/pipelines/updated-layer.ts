/** Updates the records of a layer of quads that is kept from one process to the next, such as a SQLite file, to the shapes this version declares, before anything else reads it. */
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { marksReference } from "../../steps/pipelines/own-layer-store.js";
import { LinkRelations, type TRegisteredDomain } from "../../domains/resources.js";
import { runEngineCopy, runEngineWrite } from "../domains/engine-writes.js";
import {
	afterPage,
	endedElsewhere,
	heldElsewhere,
	RecordNotUpdated,
	takenNameRefusal,
	UPDATE_PAGE,
	type THeldShape,
	type TRewrite,
	type TRewritten,
	type TUpdateRun,
} from "../domains/record-updates.js";
import { curieOf, type TNode, type TRecordName } from "../domains/unit.js";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { formsByKind, partIdOf } from "../derivations/bodies.js";
import { edgesReaching, identifiesBy } from "../derivations/edge-declarations.js";
import { idOnceRenamed } from "../derivations/record-id.js";
import { edgesAsNode, heldNodeOf } from "../derivations/unit-parts.js";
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
				runEngineCopy(() => ids.flatMap((id) => this.rewritten({ label, id }, rewrite))),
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

	/** Rewrites one record, and returns what it became, or nothing where it is left as it is: a subject that isn't a held record, such as a reference, or a record this update made so already.
	 *  A record of the type that still has the id this one takes is rewritten first, and takes its own. */
	private rewritten(name: TRecordName, rewrite: TRewrite): TRewritten[] {
		const { label, id } = name;
		const quads = [...this.quads.ofSubject(label, id)];
		const held = this.recordHeld(name);
		if (held === undefined) return [];
		try {
			const owners = rewrite.readsOwners
				? new Map(this.ownersOf(name).map(({ owner: { part } }) => [curieOf(part), { label: part.label, id: part.id }]))
				: new Map<string, TRecordName>();
			const next = rewrite.of(heldNodeOf(label, held.fields, held.edges, held.level), [...owners.values()]);
			if (next === undefined) return [];
			this.removeQuads(quads);
			this.applyOwnWhole(this.rewrittenUnitOf(next.node), new Map());
			if (next.leaves !== undefined) for (const owner of next.leaves.owners) this.leave(owner, name, next.leaves.by);
			if (next.id === id) return [next];
			const before = this.rewritten({ label, id: next.id }, rewrite);
			this.rename(name, next.id);
			return [...before, next];
		} catch (cause) {
			throw cause instanceof RecordNotUpdated ? cause : new RecordNotUpdated(name, cause);
		}
	}

	private recordHeld(name: TRecordName) {
		return this.holds(name) ? recordsOfQuads([...this.quads.ofSubject(name.label, name.id)].filter((quad) => !marksReference(quad)))[0] : undefined;
	}

	/** Returns the records that the record `name` identifies, by what their types declare, each with the id it takes once that record is named `id`. */
	private identifiedByRenamed(name: TRecordName, id: string): [TRecordName, string][] {
		const identifying = edgesReaching(name.label, this.declarations?.().types ?? [], (label) => this.partDeclaration(label), identifiesBy);
		if (identifying.length === 0) return [];
		const reaching = [...this.quads.edgesTo(name)].filter(({ namedGraph, predicate }) => identifying.some(({ label, rel }) => label === namedGraph && rel === predicate));
		return [...new Map(reaching.map((quad) => [quad.subject, { label: quad.namedGraph, id: quad.subject }])).values()].flatMap((other): [TRecordName, string][] => {
			const [held, identity] = [this.recordHeld(other), this.partDeclaration(other.label)?.identity];
			const next =
				held === undefined || identity === undefined
					? undefined
					: idOnceRenamed(heldNodeOf(other.label, held.fields, held.edges, held.level), edgesAsNode(held.edges), other.id, identity, name, id);
			return next === undefined || next === other.id ? [] : [[other, next]];
		});
	}

	/** Removes the edges by which `owner` owns `part`, and links the activity `by`, which did so. */
	private leave(owner: TRecordName, part: TRecordName, by: TRecordName): void {
		const held = [...this.quads.ofSubject(owner.label, owner.id)];
		const edges = this.partDeclaration(owner.label)?.edges;
		this.removeQuads(held.filter(({ predicate, objectType, object }) => edges?.[predicate]?.owns === true && objectType === part.label && object === part.id));
		const [first] = held;
		if (first !== undefined && owner.label !== by.label) this.quads.add({ ...first, predicate: LinkRelations.WAS_RESHAPED_BY.rel, object: by.id, objectType: by.label });
	}

	/** Names a held record `id`, in the record itself, in each edge that reaches it, and in the id of each record that is made from the record's: its parts, and those it
	 *  identifies. The record states the id it had. A reference
	 *  that has the id, which a record that names this one can state first, becomes the record. */
	private rename(name: TRecordName, id: string): void {
		const { label } = name;
		if (this.holds({ label, id })) throw new Error(takenNameRefusal(label, id));
		this.removeQuads([...this.quads.ofSubject(label, id)].filter(marksReference));
		const [idField, held, identified] = [this.idField(label), [...this.quads.ofSubject(label, name.id)], this.identifiedByRenamed(name, id)];
		const reaching = [...this.quads.edgesTo(name)];
		// A field of a type's schema can hold the ids that an edge of the same name reaches, beside the edge.
		const fields = new Set(
			reaching.flatMap(({ namedGraph, subject, predicate }) =>
				[...this.quads.ofSubject(namedGraph, subject)].filter((quad) => quad.predicate === predicate && quad.objectType === undefined),
			),
		);
		const renamed = (value: unknown) => (value === name.id ? id : value);
		const objectOf = (quad: TQuad) => {
			const names =
				quad.objectType === label || fields.has(quad) || (quad.objectType === undefined && quad.predicate === idField && quad.namedGraph === label && quad.subject === name.id);
			return !names ? quad.object : Array.isArray(quad.object) ? quad.object.map(renamed) : renamed(quad.object);
		};
		const naming = new Set([...held, ...reaching, ...fields]);
		this.removeQuads([...naming]);
		for (const quad of naming) this.quads.add({ ...quad, subject: quad.namedGraph === label && quad.subject === name.id ? id : quad.subject, object: objectOf(quad) });
		const [first] = held;
		if (first !== undefined) this.quads.add({ ...first, subject: id, predicate: LinkRelations.WAS_RENAMED_FROM.rel, object: name.id, objectType: label });
		const declared = this.partDeclaration(label);
		const kinds = [...formsByKind(label, declared?.contents ?? []).keys()];
		for (const { predicate, object, objectType } of held) {
			if (objectType === undefined || declared?.edges[predicate]?.owns !== true) continue;
			const part = { label: objectType, id: String(object) };
			const partId = partIdOf(part, name, id, kinds);
			if (partId !== part.id) this.rename(part, partId);
		}
		for (const [other, next] of identified) this.rename(other, next);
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
