/** Updates the records of a layer of quads that is kept from one process to the next, such as a SQLite file, to the shapes this version declares, before anything else reads it. */
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { marksReference } from "../../steps/pipelines/own-layer-store.js";
import { LinkRelations, type TRegisteredDomain } from "../../domains/resources.js";
import { runEngineCopy, runEngineWrite } from "../domains/engine-writes.js";
import {
	afterPage,
	afterRename,
	endedElsewhere,
	heldElsewhere,
	takenNameRefusal,
	UPDATE_PAGE,
	type THeldShape,
	type TRewrite,
	type TStartingUpdate,
	type TUpdateRun,
} from "../domains/record-updates.js";
import { curieOf, NODE_KEY, type TNode, type TRecordName } from "../domains/unit.js";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { canReach, edgesReaching, identifiesBy } from "../derivations/edge-declarations.js";
import { readDeclarationsOf, recordsOfQuads, type TReadDeclarations } from "../derivations/read-records.js";
import type { IUpdatedLayer, IUpdatedStore } from "../ports.js";
import { RecordRewrites, runNow, type IRewrittenRecords, type THeldFields } from "./record-rewrites.js";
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

	begin(starting: readonly TStartingUpdate[]): Promise<TUpdateRun[]> {
		const begun = ({ run, renames }: TStartingUpdate): TUpdateRun => {
			const held = heldElsewhere(run, this.layer.heldShape(run.label));
			if (held !== undefined) return held;
			const started = renames === undefined ? run : afterRename(run, renames, this.layer.renameValues(run.label, renames));
			this.layer.holdUpdate(started);
			return started;
		};
		return Promise.resolve(this.atomically(() => starting.map(begun)));
	}

	// biome-ignore lint/suspicious/useAwait: a page that refuses a record rejects rather than throws, as a store's write does
	async page(begun: TUpdateRun, rewrite: TRewrite): Promise<TUpdateRun> {
		return this.atomically(() => {
			const { label } = begun;
			const run = this.layer.heldShape(label).run ?? endedElsewhere(begun);
			if (run.ended) return run;
			const ids = this.layer.subjectsAfter(label, run.after, UPDATE_PAGE);
			const rewrites = new RecordRewrites(this.rewritten);
			const next = afterPage(
				run,
				ids,
				runEngineCopy(() => ids.flatMap((id) => runNow(rewrites.rewritten(label, [id], rewrite)))),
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

	private recordHeld(name: TRecordName) {
		return this.holds(name) ? recordsOfQuads([...this.quads.ofSubject(name.label, name.id)].filter((quad) => !marksReference(quad)))[0] : undefined;
	}

	/** What the rewriting of the layer's records reads and writes, each at once. */
	private get rewritten(): IRewrittenRecords<THeldFields> {
		return {
			declarationOf: (label) => this.partDeclaration(label),
			held: (names) =>
				new Map(
					names.flatMap((name) => {
						const held = this.recordHeld(name);
						return held === undefined ? [] : [[curieOf(name), held]];
					}),
				),
			owners: (names) => names.flatMap((to) => this.ownersOf(to).map(({ owner: { part } }) => ({ from: { label: part.label, id: part.id }, to }))),
			parts: (names) =>
				names.flatMap((from) => {
					const edges = this.partDeclaration(from.label)?.edges;
					return [...this.quads.ofSubject(from.label, from.id)].flatMap(({ predicate, object, objectType }) =>
						objectType === undefined || edges?.[predicate]?.owns !== true ? [] : [{ from, to: { label: objectType, id: String(object) } }],
					);
				}),
			identified: (names) =>
				names.flatMap((to) => {
					const identifying = edgesReaching(to.label, this.declarations?.().types ?? [], (label) => this.partDeclaration(label), identifiesBy);
					if (identifying.length === 0) return [];
					const reaching = [...this.quads.edgesTo(to)].filter(({ namedGraph, predicate }) => identifying.some(({ label, rel }) => label === namedGraph && rel === predicate));
					return reaching.map(({ namedGraph, subject }) => ({ from: { label: namedGraph, id: subject }, to }));
				}),
			create: (nodes) => {
				for (const node of nodes) {
					const unit = this.rewrittenUnitOf(node);
					if (!this.holds(unit.record)) this.applyOwnWhole(unit, new Map());
				}
			},
			replace: (replacements) => {
				for (const { name, node } of replacements) {
					this.removeQuads([...this.quads.ofSubject(name.label, name.id)]);
					this.applyOwnWhole(this.rewrittenUnitOf(node), new Map());
				}
			},
			retype: (replacements) => {
				for (const { name, node } of replacements) this.retype(name, node);
			},
			leave: (owner, part, by) => this.leave(owner, part, by),
			move: (moves) => {
				for (const { name, id } of moves) this.move(name, id);
			},
		};
	}

	/** Writes `node` as the record of its type in place of the record `name`, with each edge that can reach the type. */
	private retype(name: TRecordName, node: TNode): void {
		const label = String(node[NODE_KEY.type]);
		if (this.holds({ label, id: name.id })) throw new Error(takenNameRefusal(label, name.id));
		const { own } = this.ownedClosure(name);
		for (const removed of own) this.removeQuads([...this.quads.ofSubject(removed.label, removed.id)]);
		this.applyOwnWhole(this.rewrittenUnitOf(node), new Map());
		const moved = [...this.quads.edgesTo(name)].filter(({ namedGraph, predicate }) => canReach(this.partDeclaration(namedGraph)?.edges, predicate, label));
		this.removeQuads(moved);
		for (const quad of moved) this.quads.add({ ...quad, objectType: label });
		this.linkEarlier({ label, id: name.id }, name);
	}

	/** Has the held record `name` state the name `earlier` that it had. */
	private linkEarlier({ label, id }: TRecordName, earlier: TRecordName): void {
		const [first] = this.quads.ofSubject(label, id);
		if (first !== undefined) this.quads.add({ ...first, predicate: LinkRelations.WAS_RENAMED_FROM.rel, object: earlier.id, objectType: earlier.label });
	}

	/** Removes the edges by which `owner` owns `part`, and links the activity `by`, which did so. */
	private leave(owner: TRecordName, part: TRecordName, by: TRecordName): void {
		const held = [...this.quads.ofSubject(owner.label, owner.id)];
		const edges = this.partDeclaration(owner.label)?.edges;
		this.removeQuads(held.filter(({ predicate, objectType, object }) => edges?.[predicate]?.owns === true && objectType === part.label && object === part.id));
		const [first] = held;
		if (first !== undefined && owner.label !== by.label) this.quads.add({ ...first, predicate: LinkRelations.WAS_RESHAPED_BY.rel, object: by.id, objectType: by.label });
	}

	/** Gives a held record the id `id` in its own quads, in each that reaches it, and in each field that holds the ids an edge of the same name reaches. */
	private move(name: TRecordName, id: string): void {
		const { label } = name;
		if (this.holds({ label, id })) throw new Error(takenNameRefusal(label, id));
		this.removeQuads([...this.quads.ofSubject(label, id)].filter(marksReference));
		const [idField, held] = [this.idField(label), [...this.quads.ofSubject(label, name.id)]];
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
		this.linkEarlier({ label, id }, name);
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
