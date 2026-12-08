/**
 * What a type's declaration states, as the type pane's first view lists it: the description, the field that carries the id, the keys,
 * the levels at which its records are declared, each property with its relation, and each edge with the types it points at. It reads
 * the concern the catalog holds and states nothing of one type.
 */
import type { THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";

/** Returns the keys in words: the fields of each key joined by "and", and the keys joined by ", or". */
const keysNamed = (keys: THypermediaConcern["keys"]): string => keys.map((key) => ("inverseFunctional" in key ? [key.inverseFunctional] : key.address).join(" and ")).join(", or ");

/** A property or an edge of a type: its field, its vocabulary term and its classifying relation. */
type TDeclaredField = { field: string; term: string; rel: string };

/** An edge of a type, with the types it points at, and whether it points at a record of any type. */
export type TDeclaredEdge = TDeclaredField & { targets: string[]; open: boolean };

/** A type's declaration as the pane lists it. */
export type TTypeDeclaration = {
	label: string;
	description: string;
	idField: string;
	/** The keys the type declares in words, or undefined where its records state their ids. */
	keys: string | undefined;
	accessLevels: string[];
	properties: TDeclaredField[];
	edges: TDeclaredEdge[];
};

/** Returns the declaration `concern` states, with its properties and edges in the order the declaration lists them. */
export const typeDeclarationOf = ({ label, description, idField, keys, accessLevels, properties, edges }: THypermediaConcern): TTypeDeclaration => ({
	label,
	description,
	idField,
	keys: keys.length === 0 ? undefined : keysNamed(keys),
	accessLevels,
	properties: Object.entries(properties).map(([field, { term, rel }]) => ({ field, term, rel })),
	edges: Object.entries(edges).map(([field, { term, rel, targets, open }]) => ({ field, term, rel, targets, open })),
});
