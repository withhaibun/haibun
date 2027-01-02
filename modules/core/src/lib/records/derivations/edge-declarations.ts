/** Declares what a write reads of a type's declaration. A store derives a unit's parts from it. */
import { type TMaker } from "../../domains/domain-topology.js";
import type { TClassField } from "../../domains/context-terms.js";
import { RESOURCE_LABEL, type TContentField, type TRecordIdentity } from "../../domains/resources.js";
import { RECORD_REL } from "../../domains/call-links.js";
import { AS_COLLECTION, AS_ORDERED_COLLECTION } from "../../domains/vocabularies.js";
import { fieldsOfForm } from "../../domains/record-identity.js";
import type { THypermediaTopology, TSignsAs, TWrittenByEngine } from "../../domains/domain-topology.js";
import { isWaypointOffer } from "../../domains/index-view.js";

/** Whether an edge's target is a record the store holds or the unit writes, or a record the store may not hold yet. A store
 *  refuses a unit whose edge to a held target reaches a record the store doesn't hold and the unit doesn't write. */
export const EDGE_TARGET = { held: "held", reference: "reference" } as const;
type TEdgeTarget = (typeof EDGE_TARGET)[keyof typeof EDGE_TARGET];

/** How a write states an edge it reaches through a declaration: whether its target is held or a reference, and whether the edge
 *  replaces the record's earlier edges of its relation. Every store reads it from the edge's declaration. */
export type TEdgeWrite = { readonly target: TEdgeTarget; readonly replaces: boolean; readonly boundsLevel?: true; readonly owns?: true };

/** Returns how a write states an edge its type declares: an edge declared `reference` reaches a record the store may not hold,
 *  another reaches a held record, an edge declared `functional` replaces the record's edge to any other, an edge declared
 *  `boundsLevel` bounds the record's level by its target's, and an edge declared `owns` reaches a part of the record. */
export const edgeWriteOf = ({
	reference,
	functional,
	boundsLevel,
	owns,
}: Pick<TEdgeDeclaration, "reference" | "functional"> & Partial<Pick<TEdgeDeclaration, "boundsLevel" | "owns">>): TEdgeWrite => ({
	target: reference ? EDGE_TARGET.reference : EDGE_TARGET.held,
	replaces: functional,
	...(boundsLevel === true ? { boundsLevel: true } : {}),
	...(owns === true ? { owns: true } : {}),
});

/** What a write reads of an edge's declaration: the types it reaches, whether it owns its target, reaches a record the store may
 *  not hold, or reaches at most one record, and whether it records what actuality did, which a step's contract doesn't list. */
export type TEdgeDeclaration = {
	readonly ranges: readonly string[];
	readonly owns: boolean;
	readonly reference: boolean;
	readonly functional: boolean;
	/** Whether the record's level may not be broader than the target's. */
	readonly boundsLevel: boolean;
	/** Who states the party the edge names (`TMaker`): the store states a record's writer where a create leaves the edge out. */
	readonly maker: TMaker | undefined;
	/** Whether only the principal the edge reaches may remove the record. */
	readonly removedByMaker: boolean;
	/** Whether a store that removes or restricts the target removes or restricts the record with it. */
	readonly dependent: boolean;
	readonly observesActuality: boolean;
	/** Whether a read composes the edge and no write states it. */
	readonly composed: boolean;
};

/** Whether an edge reaches a record of the type `label`: one of its ranges, or any type where its range is open. */
export const reaches = ({ ranges }: Pick<TEdgeDeclaration, "ranges">, label: string): boolean => ranges.length === 0 || ranges.includes(label);

/** Returns the edges that reach a record of the type `target` and whose declarations state `states`, each as the type that declares it and its relation, among the types `labels`, whose
 *  declared edges `edgesOf` returns: the records that depend on the target (`dependent`), or those that own it (`owns`). */
export const edgesStating = (
	states: "dependent" | "owns",
	target: string,
	labels: readonly string[],
	edgesOf: (label: string) => Readonly<Record<string, TEdgeDeclaration>> | undefined,
): { readonly label: string; readonly rel: string }[] =>
	labels.flatMap((label) => {
		const edges = edgesOf(label);
		return edges === undefined ? [] : Object.entries(edges).flatMap(([rel, declared]) => (declared[states] && reaches(declared, target) ? [{ label, rel }] : []));
	});

/** What of a type's declaration the edges that reach a record are found by. */
export type TReadEdges = Pick<TPartDeclaration, "edges" | "identity" | "fields">;
/** Whether the identity of a type reads its edge `rel`, so the record that the edge reaches identifies one that holds it. */
export const identifiesBy = ({ identity }: TReadEdges, rel: string): boolean => identity.some((form) => fieldsOfForm(form).includes(rel));
/** Whether a field of a type's schema holds the ids that its edge `rel` reaches, beside the edge. */
export const statesAsField = ({ fields }: TReadEdges, rel: string): boolean => fields?.has(rel) === true;

/** Whether an edge `rel` of a type that declares `edges` can reach a record of the type `label`: a relation the type doesn't declare, as each that states what wrote a record is, can reach any. */
export const canReach = (edges: Readonly<Record<string, TEdgeDeclaration>> | undefined, rel: string, label: string): boolean => {
	const edge = edges?.[rel];
	return edge === undefined || reaches(edge, label);
};

/** Returns the edges that reach a record of the type `target` and of which `holds` holds, as `edgesStating` returns those of one mark. */
export const edgesReaching = (
	target: string,
	labels: readonly string[],
	declarationOf: (label: string) => TReadEdges | undefined,
	holds: (declared: TReadEdges, rel: string) => boolean,
): { readonly label: string; readonly rel: string }[] =>
	labels.flatMap((label) => {
		const declared = declarationOf(label);
		return declared === undefined ? [] : Object.entries(declared.edges).flatMap(([rel, edge]) => (reaches(edge, target) && holds(declared, rel) ? [{ label, rel }] : []));
	});

/** Returns the types `labels` and each type whose records are parts of theirs, through any number of types, by the edges that `edgesOf` returns. */
export function withTheirParts(labels: readonly string[], edgesOf: (label: string) => Readonly<Record<string, TEdgeDeclaration>> | undefined): ReadonlySet<string> {
	const held = new Set(labels);
	for (const label of held) for (const { owns, ranges } of Object.values(edgesOf(label) ?? {})) if (owns) for (const part of ranges) held.add(part);
	return held;
}

/** What a write reads of a type's declaration: the field that identifies a record, the fields its schema holds, the fields that
 *  hold a list, the fields a record can't be without, and its edges. A store reads the schema's fields to place a record in time by a field its schema holds. */
export type TPartDeclaration = {
	readonly id: string;
	readonly fields: ReadonlySet<string> | undefined;
	readonly lists: ReadonlySet<string>;
	readonly required: ReadonlySet<string>;
	readonly edges: Readonly<Record<string, TEdgeDeclaration>>;
	/** Each text field whose digest a write states, with the field that holds it. */
	readonly digests?: Readonly<Record<string, string>>;
	/** What identifies a record of the type. */
	readonly identity: TRecordIdentity;
	/** The content fields the type declares, which a store writes as the forms of the Bodies a record owns. */
	readonly contents?: readonly TContentField[];
	/** Set where the type's records record what actuality did, which a step's contract doesn't list. */
	readonly observesActuality?: true;
	/** Who alone writes the type's records, where the type states it. */
	readonly writtenByEngine?: TWrittenByEngine;
	/** Who alone writes each property or edge that the type marks, where it marks one. */
	readonly engineFields?: Readonly<Record<string, TWrittenByEngine>>;
	/** The step that removes a record of the type, where the type's records offer their removal. */
	readonly removedBy?: string;
	/** The properties and edges that name the party a later signature is made as, where the type marks one. */
	readonly signerFields?: Readonly<Record<string, TSignsAs>>;
	/** The property that states the widest level a record was prepared for, where the type marks one. */
	readonly levelBound?: string;
	/** Set where an edit of a record is stamped, and keeps the record's earlier state. */
	readonly keepsRevisions?: true;
	/** Set where a record isn't changed once it is written. */
	readonly writtenOnce?: true;
	/** Set where a record of the type is a collection, whose members state it as the one they are in (`placesInCollection`). */
	readonly collection?: true;
	/** Each set of properties whose values two records of the type don't share. */
	readonly unique?: readonly (readonly string[])[];
	/** Set where the type's schema checks several fields of a record together. */
	readonly checkedTogether?: true;
	/** The content field whose text names each record. */
	readonly nameFrom?: string;
	/** Set where the context of a record's document names the record by its id field, so the document states the id as `@id` alone. */
	readonly idNamesNode?: true;
	/** The field that states the classes of a record beside the type's own, where the type declares one. */
	readonly classes?: TClassField;
	/** The fields that each hold a JSON literal, which a document states as the record holds it. */
	readonly json?: ReadonlySet<string>;
	/** The fields and edges that state the claim a record of the type makes, where the type declares one. */
	readonly claim?: { readonly key: readonly string[] };
	/** Each declared property's vocabulary rel, used to normalize aliases such as `geo:lat` and `geo:long` on write. */
	readonly rels?: Readonly<Record<string, string>>;
};

/** Returns the step that removes a record of a type, which the type's records offer as their `remove` link, or undefined where they offer none. */
export const removedByOf = ({ links }: Pick<THypermediaTopology, "links">): string | undefined => {
	const offered = links?.[RECORD_REL.remove];
	return offered === undefined || isWaypointOffer(offered) ? undefined : offered.method;
};

/** Whether a topology declares its type a collection of ActivityStreams, as its class or as a class above it. */
export const isCollection = ({ type, subClassOf }: Pick<THypermediaTopology, "type" | "subClassOf">): boolean =>
	[type, subClassOf].flat().some((iri) => iri === AS_COLLECTION || iri === AS_ORDERED_COLLECTION);

/** Returns the edge declarations of a topology's edges, as a write reads them. A range of `Resource`, the root type, reaches a
 *  record of any type, which each target states. */
export function edgeDeclarationsOf(
	edges:
		| Readonly<
				Record<
					string,
					{
						range: string | string[];
						owns?: true;
						reference?: boolean;
						functional?: true;
						boundsLevel?: true;
						maker?: TMaker;
						removedByMaker?: true;
						dependent?: true;
						observesActuality?: true;
						composed?: true;
					}
				>
		  >
		| undefined,
): Record<string, TEdgeDeclaration> {
	return Object.fromEntries(
		Object.entries(edges === undefined ? {} : edges).map(
			([key, { range, owns, reference, functional, boundsLevel, maker, removedByMaker, dependent, observesActuality, composed }]) => [
				key,
				{
					ranges: [range].flat().includes(RESOURCE_LABEL) ? [] : [range].flat(),
					owns: owns === true,
					reference: reference === true,
					functional: functional === true,
					boundsLevel: boundsLevel === true,
					maker,
					removedByMaker: removedByMaker === true,
					dependent: dependent === true,
					observesActuality: observesActuality === true,
					composed: composed === true,
				},
			],
		),
	);
}
