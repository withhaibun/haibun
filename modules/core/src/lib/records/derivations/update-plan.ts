/**
 * What each type of a store needs before code reads it: nothing, the statement of its shape, or an update of its records. The updates of a type apply in the
 * order its module states them, from the one that reads the shape the store holds, so a record is written once, in the shape the type declares now.
 */
import { contentFieldsOf, relOfProperty, SIGNED_BODY_KIND, topologyEdges } from "../../domains/domain-topology.js";
import { isRecord, parsedRecord } from "../../domains/json-text.js";
import { edgeRelOf, LinkRelations, PROVENANCE_RELS } from "../../domains/link-relations.js";
import { HAS_BODY_EDGE, isPersisted } from "../../domains/resources.js";
import { withRecordProperties } from "../../domains/domains.js";
import { holdsList, unwrapToShape } from "../../domains/zod-unwrap.js";
import { shapeDigest, storedShapes, storedTypeSchemas, wireJsonSchemas, type TStoredShapes } from "../domains/stored-shapes.js";
import {
	isValueRename,
	noUpdateRefusal,
	otherDocumentRefusal,
	otherIdFieldRefusal,
	otherRecordRefusal,
	otherUpdateRefusal,
	unlinkedOwnedRefusal,
	unstatedShapesRefusal,
	type THeldShape,
	type TRecordUpdate,
	type TBeside,
	type TCreateRecord,
	type TMoveFile,
	type TRenamedFields,
	type TStatedUpdate,
	type TStoredDeclaration,
	type TValueRename,
} from "../domains/record-updates.js";
import { curieOf, NODE_KEY, recordKey, referencedIds, referencedName, referencedNames, type TNode, type TRecordName } from "../domains/unit.js";
import { bodyIdOf, storedFieldsOf } from "./bodies.js";
import { earlierSchema, renamedPaths } from "./value-renames.js";

/** The update of a type's records: the shapes it leads from and to, the field that names them, what holds once it ends, the values it renames, whether it then rewrites each record, what each becomes,
 *  and the id each takes where the type names its records in another way. */
export type TTypeUpdate = {
	readonly label: string;
	readonly id: string;
	readonly from: string;
	readonly to: string;
	readonly outcome: string;
	readonly renames: TRenamedFields | undefined;
	readonly rewrites: boolean;
	readonly rewrite: (record: TNode, beside: TBeside, move: TMoveFile, create: TCreateRecord) => TNode;
	readonly beside: readonly string[];
	readonly named: TRecordUpdate["named"];
};

/** An update with the label of its type, the digest of the shape it reads, and the field that names its records. */
type TReadingUpdate = TRecordUpdate & { readonly label: string; readonly reads: string; readonly id: string };

/** Returns each persisted type of `declarations`, by its label, with the field that names its records. */
const persistedOf = <T extends TStoredDeclaration>(declarations: readonly T[]): Array<[string, T & { readonly id: string }]> =>
	declarations.flatMap((each) => (isPersisted(each.topology) ? [[each.topology.persistedAs, { ...each, id: each.topology.id }]] : []));

/** Returns `declarations` as an instance registers them, so a declaration an update states has the digest a store holds. */
const asRegistered = (declarations: readonly TStoredDeclaration[]): TStoredDeclaration[] =>
	declarations.map(({ topology, schema }) => ({ schema, topology: withRecordProperties(topology) }));
/** Returns the digest of the shape of each type of `declarations`. */
const shapesOf = (declarations: readonly TStoredDeclaration[]): TStoredShapes => storedShapes(asRegistered(declarations));

/** The shape that a store's records have once their values are renamed, and the rename. */
type TRenamedShape = { readonly reads: string; readonly outcome: string; readonly renames: TRenamedFields };

/** Returns the shapes that the types of `declarations` had before `rename`, each by its type and digest, with what the rename makes of it. A shape that states none of the values had the same digest, and isn't among them. */
function shapesBefore(rename: TValueRename, declarations: readonly TStoredDeclaration[]): Array<[string, TRenamedShape]> {
	const names = Object.fromEntries(Object.entries(rename.earlier).map(([present, earlier]) => [earlier, present]));
	return asRegistered(declarations).flatMap((declaration) => {
		const { topology } = declaration;
		return Object.entries(wireJsonSchemas(storedTypeSchemas([declaration]))).flatMap(([label, schema]): Array<[string, TRenamedShape]> => {
			const paths = renamedPaths(schema, rename.earlier);
			if (paths.length === 0 || !isPersisted(topology)) return [];
			const properties = Object.entries(topology.properties);
			const lists = rename.lists.flatMap(({ rel, values, said }) => properties.flatMap(([field, stated]) => (relOfProperty(stated) === rel ? [{ field, values, said }] : [])));
			return [[renamedKey(label, shapeDigest(earlierSchema(schema, rename.earlier))), { reads: shapeDigest(schema), outcome: rename.outcome, renames: { paths, names, lists } }]];
		});
	});
}
const renamedKey = (label: string, digest: string): string => `${label} ${digest}`;

/** Returns the document a key signed that `record` states or links in the shape `declaration` declares, or undefined where it holds none: the text a content field states, or the id of
 *  the Body that holds it. */
function signedDocumentOf({ topology }: TStoredDeclaration, id: string, record: TNode): unknown {
	if (!isPersisted(topology)) return undefined;
	const signed = contentFieldsOf(topology.properties).filter(({ kind }) => kind === SIGNED_BODY_KIND);
	if (signed.length === 0) return undefined;
	const body = bodyIdOf({ label: topology.persistedAs, id }, SIGNED_BODY_KIND);
	const linked = [record[HAS_BODY_EDGE]].flat();
	const written = [
		...signed.map(({ field }) => record[field]),
		...linked.filter((each) => isRecord(each) && [each[NODE_KEY.id], each.id].includes(body) && referencedName(each) === undefined),
	];
	return written.find((stated) => stated !== undefined) ?? (referencedIds(linked).includes(body) ? body : undefined);
}

/** Returns the owning edge of `record`, in the shape `declaration` declares, that reaches a record `returned` doesn't link, or undefined where `returned` links each record it owns. */
function unlinkedOwned({ topology }: TStoredDeclaration, record: TNode, returned: TNode): string | undefined {
	if (!isPersisted(topology)) return undefined;
	const linked = new Set(Object.values(returned).flatMap(referencedNames).map(recordKey));
	return Object.entries(topologyEdges(topology)).find(([rel, { owns }]) => owns === true && referencedNames(record[rel]).some((name) => !linked.has(recordKey(name))))?.[0];
}

/** The relations an update changes none of: those through which a record states where it came from, which are the activities that wrote it, the models that took part and the activities whose
 *  outcome it states, and the one that states to whom it is posted, which decides who reads it. */
const KEPT_RELS = [...PROVENANCE_RELS, LinkRelations.WAS_STATED_BY.rel, LinkRelations.AUDIENCE.rel];

/** Returns the names of the records `record` links through `rel`, under whichever keys `declaration` gives that relation, or undefined where it links none. */
function namesLinked({ topology }: TStoredDeclaration, record: TNode, rel: string): string | undefined {
	const edges = isPersisted(topology) ? topologyEdges(topology) : {};
	const linked = Object.keys(record).filter((key) => edgeRelOf(key, edges[key] ?? {}) === rel);
	const names = linked.flatMap((key) => referencedNames(record[key]).map(curieOf)).sort();
	return names.length === 0 ? undefined : names.join(", ");
}

/** Refuses a held record that doesn't fit the shape a declaration states. An edge that the schema has a field for is compared as the ids it reaches, and no other edge is compared. */
export function assertFits({ topology, schema }: TStoredDeclaration, record: TNode): void {
	if (!isPersisted(topology)) return;
	const shape = unwrapToShape(schema);
	const stated = Object.entries(record).filter(([field, value]) => value !== undefined && field !== NODE_KEY.type && field !== NODE_KEY.id);
	const fields = stated.flatMap(([field, value]): [string, unknown][] => {
		const [ids, declared] = [referencedIds(value), shape?.[field]];
		if (ids.length === 0) return [[field, value]];
		return declared === undefined ? [] : [[field, holdsList(declared) ? ids : ids[0]]];
	});
	parsedRecord(storedFieldsOf(schema, contentFieldsOf(topology.properties), topology.persistedAs), topology.persistedAs, Object.fromEntries(fields), false);
}

/** Returns what `update` makes of a record, in the shape `to` declares. Refuses one that names another record than the one it read, or that doesn't keep the activities and the audience the record states, its signed document and each record it owns. */
function updated(
	{ from, next, beside, id, label, retypes }: TReadingUpdate,
	declaredAs: (returned: TNode) => TStoredDeclaration,
	record: TNode,
	reached: TBeside,
	move: TMoveFile,
	create: TCreateRecord,
): TNode {
	assertFits(from, record);
	const returned = next(record, beside === undefined ? [] : (reached[beside] ?? []), move, create);
	const retyped = retypes !== undefined && returned[NODE_KEY.type] === retypes;
	const to = declaredAs(returned);
	const kept = [
		[NODE_KEY.type, retyped ? retypes : record[NODE_KEY.type], returned[NODE_KEY.type]],
		[id, record[id], returned[id]],
		[LinkRelations.ACCESS_LEVEL.rel, record.accessLevel, returned.accessLevel],
		...KEPT_RELS.map((rel) => [rel, namesLinked(from, record, rel), namesLinked(to, returned, rel)] as const),
	] as const;
	for (const [field, read, now] of kept) if (now !== read) throw new Error(otherRecordRefusal(field, read, now));
	const named = String(record[id]);
	if (signedDocumentOf(from, named, record) !== signedDocumentOf(to, named, returned)) throw new Error(otherDocumentRefusal(label));
	// A record of another type holds what that type declares alone, so what it owned as the earlier one goes with the earlier one.
	const unlinked = retyped ? undefined : unlinkedOwned(from, record, returned);
	if (unlinked !== undefined) throw new Error(unlinkedOwnedRefusal(unlinked));
	return returned;
}

export class UpdatePlan {
	/** The digest of the shape each type declares now. */
	readonly shapes: TStoredShapes;
	readonly #declared: ReadonlyMap<string, TStoredDeclaration & { readonly id: string }>;
	readonly #updates: readonly TReadingUpdate[];
	readonly #renamed: ReadonlyMap<string, TRenamedShape>;

	/** `stated` holds each module's updates in the order the module states them. */
	constructor(definitions: readonly TStoredDeclaration[], stated: readonly TStatedUpdate[]) {
		const updates = stated.filter((update): update is TRecordUpdate => !isValueRename(update));
		this.shapes = shapesOf(definitions);
		this.#declared = new Map(persistedOf(definitions));
		this.#updates = updates.flatMap((update) => persistedOf([update.from]).map(([label, { id }]) => ({ ...update, label, reads: String(shapesOf([update.from])[label]), id })));
		this.#renamed = new Map(stated.filter(isValueRename).flatMap((rename) => shapesBefore(rename, [...definitions, ...updates.map(({ from }) => from)])));
	}

	/** Returns the update of each type of `held` whose records have another shape than the type declares, or whose update hasn't ended. Throws where the store
	 *  states no shape of records it holds, where no update leads from a held shape, and where another version began an update. */
	updatesOf(held: readonly THeldShape[]): TTypeUpdate[] {
		const reshaped = held.filter((each) => each.run !== undefined || (each.holds && each.digest !== this.shapes[each.label]));
		const labelsOf = (refused: (each: THeldShape) => boolean) => reshaped.filter(refused).map(({ label }) => label);
		const other = labelsOf(({ label, run }) => run !== undefined && run.to !== this.shapes[label]);
		if (other.length > 0) throw new Error(otherUpdateRefusal(other));
		const unstated = labelsOf(({ run, digest }) => run === undefined && digest === undefined);
		if (unstated.length > 0) throw new Error(unstatedShapesRefusal(unstated));
		const updates = reshaped.map(({ label, digest, run }) => ({ label, update: this.#updateOf(label, run === undefined ? digest : run.from) }));
		const missing = updates.flatMap(({ label, update }) => (update === undefined ? [label] : []));
		if (missing.length > 0) throw new Error(noUpdateRefusal(missing));
		const place = ({ label }: TTypeUpdate) => this.#updates.findIndex((update) => update.label === label);
		// A record is named before the update of a type whose records own it or link it, which compares the names that they state and can make its own ids of them. Of the types that take new
		// ids, a module states the update of a linked type first.
		return updates
			.flatMap(({ update }) => (update === undefined ? [] : [update]))
			.sort((a, b) => Number(b.named !== undefined) - Number(a.named !== undefined) || place(a) - place(b));
	}

	/** Returns the declaration of the type that an update of the records of `label` returned a record of, or undefined where the record is one of `label` still. */
	#typeOf(returned: TNode, label: string): TStoredDeclaration | undefined {
		const type = String(returned[NODE_KEY.type]);
		return type === label ? undefined : this.#declared.get(type);
	}

	/** Returns the update of the type `label` from the shape `from`, or undefined where no update leads from it. */
	#updateOf(label: string, from: string | undefined): TTypeUpdate | undefined {
		const [declared, to] = [this.#declared.get(label), this.shapes[label]];
		if (declared === undefined || to === undefined || from === undefined) return undefined;
		const renamed = this.#renamed.get(renamedKey(label, from));
		const held = renamed?.reads ?? from;
		const ofType = this.#updates.filter((update) => update.label === label);
		const first = ofType.findLastIndex(({ reads }) => reads === held);
		if (first === -1 && (renamed === undefined || held !== to)) return undefined;
		const chain = held === to ? [] : ofType.slice(first);
		const otherwise = chain.find(({ id }) => id !== declared.id);
		if (otherwise !== undefined) throw new Error(otherIdFieldRefusal(label, otherwise.id, declared.id));
		const rewrite = (record: TNode, reached: TBeside, move: TMoveFile, create: TCreateRecord) =>
			chain.reduce(
				(each, update, at) =>
					each[NODE_KEY.type] === label ? updated(update, (returned) => this.#typeOf(returned, label) ?? chain[at + 1]?.from ?? declared, each, reached, move, create) : each,
				record,
			);
		const beside = chain.flatMap((update) => update.beside ?? []);
		const naming = chain.flatMap(({ named }) => (named === undefined ? [] : [named]));
		const named = (record: TNode, owner: TRecordName | undefined) => String(naming.reduce((each, name) => ({ ...each, [declared.id]: name(each, owner) }), record)[declared.id]);
		const outcome = [...(renamed === undefined ? [] : [renamed]), ...chain].map((each) => each.outcome).join(", then ");
		const [renames, rewrites] = [renamed?.renames, chain.length > 0];
		return { label, id: declared.id, from, to, outcome, renames, rewrites, rewrite, beside, named: naming.length === 0 ? undefined : named };
	}
}
