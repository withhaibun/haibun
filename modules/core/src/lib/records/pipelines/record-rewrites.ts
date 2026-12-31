/**
 * The rewriting of held records by an update, and the naming of them anew, in the one order each store follows: a record that has the id another takes goes first, and a record's parts and the
 * records it identifies are named after it. A store states what it reads and writes (`IRewrittenRecords`), at once or as a promise.
 */
import { LinkRelations } from "../../domains/link-relations.js";
import { valueAt } from "../../domains/item-at.js";
import { formsByKind, partIdOf } from "../derivations/bodies.js";
import type { TPartDeclaration } from "../derivations/edge-declarations.js";
import { idOnceRenamed } from "../derivations/record-id.js";
import { edgesAsNode, heldNodeOf } from "../derivations/unit-parts.js";
import { RecordNotUpdated, type TRewrite, type TRewritten } from "../domains/record-updates.js";
import { curieOf, NODE_KEY, referencedNames, type TNode, type TRecordName } from "../domains/unit.js";

/** A record as a store holds it: its own fields, its edges, and its level where its fields don't state it. */
export type THeldFields = { readonly fields: Readonly<Record<string, unknown>>; readonly edges: ReadonlyArray<TRecordName & { readonly rel: string }>; readonly level?: unknown };
type TGiven<T> = T | Promise<T>;

/** An edge of a record `from` that reaches the record `to`. */
export type TLinked = { readonly from: TRecordName; readonly to: TRecordName };
/** A held record, with the node that takes its place. */
export type TReplacement<H> = { readonly name: TRecordName; readonly held: H; readonly node: TNode };
/** A held record, with the id it takes. */
export type TMove = { readonly name: TRecordName; readonly id: string };

/** What the rewriting of a store's records reads and writes, each of many records at once, so a store states a page of them in a few statements. */
export interface IRewrittenRecords<H extends THeldFields> {
	declarationOf(label: string): Pick<TPartDeclaration, "contents" | "identity"> | undefined;
	/** Returns each record of `names` by its typed CURIE. One that the store doesn't hold, or holds a reference alone of, isn't in it. */
	held(names: readonly TRecordName[]): TGiven<ReadonlyMap<string, H>>;
	/** Returns the edges by which other records own `names`. */
	owners(names: readonly TRecordName[]): TGiven<readonly TLinked[]>;
	/** Returns the edges by which `names` own other records. */
	parts(names: readonly TRecordName[]): TGiven<readonly TLinked[]>;
	/** Returns the edges that reach `names` and that their types' identities read. */
	identified(names: readonly TRecordName[]): TGiven<readonly TLinked[]>;
	/** Creates the record of each node that the store holds none of. */
	create(nodes: readonly TNode[]): TGiven<void>;
	/** Writes each node whole in place of the record it names. */
	replace(replacements: readonly TReplacement<H>[]): TGiven<void>;
	/** Writes each node as a record of its own type under the id it has, moves each edge that can reach that type to it, and removes the earlier record with the parts it owned. Every other edge keeps
	 *  the earlier name, which the node's record states it had. */
	retype(replacements: readonly TReplacement<H>[]): TGiven<void>;
	/** Removes the edges by which `owner` owns `part`, and links the activity `by`, which did so. */
	leave(owner: TRecordName, part: TRecordName, by: TRecordName): TGiven<void>;
	/** Gives each record its id, in the record, in each edge that reaches it and in each field that holds the ids of such an edge, and has it state the id it had. A reference that has the id
	 *  becomes the record. Throws where another record has it. None takes the id that another of them has. */
	move(moves: readonly TMove[]): TGiven<void>;
}

type TWalk<T> = Generator<TGiven<unknown>, T, unknown>;
/** Returns what a store gives, once it has given it. */
function* given<T>(value: TGiven<T>): TWalk<T> {
	return (yield value) as T;
}

/** Runs a walk over a store that gives what it holds at once, within one transaction of it. */
export function runNow<T>(walk: TWalk<T>): T {
	let step = walk.next();
	while (!step.done) step = walk.next(step.value);
	return step.value;
}
/** Runs a walk over a store that gives what it holds as promises. */
export async function runAwaiting<T>(walk: TWalk<T>): Promise<T> {
	let step = walk.next();
	while (!step.done) {
		let value: unknown;
		try {
			value = await step.value;
		} catch (refused) {
			step = walk.throw(refused);
			continue;
		}
		step = walk.next(value);
	}
	return step.value;
}

export class RecordRewrites<H extends THeldFields> {
	constructor(private readonly records: IRewrittenRecords<H>) {}

	/** Rewrites the records of one type that `ids` name, as the store holds them once those before them are rewritten, since naming one of them anew changes the links to it. Returns what each became, and
	 *  nothing of a name the store holds no record of or that this update made so already. A record of the type that still has an id one of them takes is rewritten with them, and takes its own. */
	*rewritten(label: string, ids: readonly string[], rewrite: TRewrite): TWalk<TRewritten[]> {
		const { records } = this;
		const [read, written, moves] = [new Set<string>(), [] as TRewritten[], [] as TMove[]];
		try {
			for (let pending = ids; pending.length > 0; ) {
				for (const id of pending) read.add(id);
				const names = pending.map((id) => ({ label, id }));
				const held = yield* given(records.held(names));
				const owners = rewrite.readsOwners ? Map.groupBy(yield* given(records.owners(names)), ({ to }) => curieOf(to)) : new Map<string, TLinked[]>();
				const beside = yield* this.beside(names, held, rewrite.beside);
				const replaced = names.flatMap((name) => {
					const before = held.get(curieOf(name));
					const next = before === undefined ? undefined : nextOf(rewrite, name, before, owners.get(curieOf(name)) ?? [], beside);
					return before === undefined || next === undefined ? [] : [{ name, held: before, node: next.node, next }];
				});
				const { kept = [], retyped = [] } = Object.groupBy(replaced, ({ node }) => (node[NODE_KEY.type] === label ? "kept" : "retyped"));
				const creates = replaced.flatMap(({ next }) => next.creates);
				if (creates.length > 0) yield* given(records.create(creates));
				if (kept.length > 0) yield* given(records.replace(kept));
				if (retyped.length > 0) yield* given(records.retype(retyped));
				for (const { name, next } of replaced) if (next.leaves !== undefined) for (const owner of next.leaves.owners) yield* given(records.leave(owner, name, next.leaves.by));
				written.push(...replaced.map(({ next }) => next));
				const renamed = replaced.flatMap(({ name, next: { id } }) => (id === name.id ? [] : [{ name, id }]));
				moves.push(...renamed);
				pending = [...new Set(renamed.map(({ id }) => id))].filter((id) => !read.has(id));
			}
			yield* this.rename(moves);
		} catch (cause) {
			const [only] = ids;
			throw cause instanceof RecordNotUpdated || only === undefined || ids.length > 1 ? cause : new RecordNotUpdated({ label, id: only }, cause);
		}
		return written;
	}

	/** Names each held record its id, and then each record whose id is made from its own: its parts, and those it identifies. */
	private *rename(moves: readonly TMove[]): TWalk<void> {
		if (moves.length === 0) return;
		const { records } = this;
		const names = moves.map(({ name }) => name);
		const taken = new Map(moves.map(({ name, id }) => [curieOf(name), { label: name.label, id }]));
		const identified = yield* this.identifiedOnce(names, taken);
		const parts = yield* given(records.parts(names));
		for (let left = moves; left.length > 0; ) {
			const held = new Set(left.map(({ name }) => curieOf(name)));
			const free = left.filter(({ name: { label }, id }) => !held.has(curieOf({ label, id })));
			// Where each takes the id that another of them has, the store refuses the first as it refuses any id that a record has.
			const next = free.length === 0 ? left.slice(0, 1) : free;
			yield* given(records.move(next));
			left = left.filter((move) => !next.includes(move));
		}
		const ofParts = parts.flatMap(({ from, to }): TMove[] => {
			const kinds = [...formsByKind(from.label, records.declarationOf(from.label)?.contents ?? []).keys()];
			const id = partIdOf(to, from, valueAt(taken, curieOf(from), "the records that an update names anew").id, kinds);
			return id === to.id ? [] : [{ name: to, id }];
		});
		yield* this.rename([...new Map([...identified, ...ofParts].map((move) => [curieOf(move.name), move])).values()]);
	}

	/** Returns the records that the records `names` identify, each with the id it takes once each record has the name that `taken` holds by its earlier one. */
	private *identifiedOnce(names: readonly TRecordName[], taken: ReadonlyMap<string, TRecordName>): TWalk<TMove[]> {
		const others = [...new Map((yield* given(this.records.identified(names))).map(({ from }) => [curieOf(from), from])).values()];
		if (others.length === 0) return [];
		const held = yield* given(this.records.held(others));
		return others.flatMap((other): TMove[] => {
			const [before, identity] = [held.get(curieOf(other)), this.records.declarationOf(other.label)?.identity];
			const id = before === undefined || identity === undefined ? undefined : idOnceRenamed(nodeOf(other, before), edgesAsNode(before.edges), other.id, identity, taken);
			const name = taken.get(curieOf(other)) ?? other;
			return id === undefined || id === name.id ? [] : [{ name, id }];
		});
	}

	/** Returns the nodes of the records that each edge of `edges` reaches from a record of `names`, by the edge. */
	private *beside(names: readonly TRecordName[], held: ReadonlyMap<string, H>, edges: readonly string[]): TWalk<(node: TNode) => Record<string, TNode[]>> {
		if (edges.length === 0) return () => ({});
		const reachedBy = (node: TNode, edge: string) => referencedNames(node[edge]);
		const nodes = names.flatMap((name) => {
			const before = held.get(curieOf(name));
			return before === undefined ? [] : [nodeOf(name, before)];
		});
		const reached = [...new Map(nodes.flatMap((node) => edges.flatMap((edge) => reachedBy(node, edge))).map((name) => [curieOf(name), name])).values()];
		const read = yield* given(this.records.held(reached));
		return (node) =>
			Object.fromEntries(
				edges.map((edge) => [
					edge,
					reachedBy(node, edge).flatMap((name) => {
						const beside = read.get(curieOf(name));
						return beside === undefined ? [] : [nodeOf(name, beside)];
					}),
				]),
			);
	}
}

/** Returns what the update makes of the record `name`, which `owners` own, or undefined where it made it so already. Throws the refusal of the update by the record's name. */
function nextOf(rewrite: TRewrite, name: TRecordName, held: THeldFields, owners: readonly TLinked[], beside: (node: TNode) => Record<string, TNode[]>): TRewritten | undefined {
	try {
		const node = nodeOf(name, held);
		return rewrite.of(node, [...new Map(owners.map(({ from }) => [curieOf(from), from])).values()], beside(node));
	} catch (cause) {
		throw new RecordNotUpdated(name, cause);
	}
}

const nodeOf = ({ label }: TRecordName, { fields, edges, level }: THeldFields): TNode => heldNodeOf(label, fields, edges, level ?? fields[LinkRelations.ACCESS_LEVEL.rel]);
