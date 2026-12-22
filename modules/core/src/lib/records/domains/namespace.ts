/** The documents of a haibun namespace, as an instance serves them and a generator writes them. */
import type { Quad } from "@rdfjs/types";
import type { TConcernTargetDeclaration } from "../../domains/domain-definition.js";
import type { TRegisteredDomain } from "../../domains/resources.js";

/** What a namespace's documents are built from: the registered domains, and the page targets the steppers declare. */
export type TNamespaceSource = { readonly domains: Record<string, TRegisteredDomain>; readonly targets: readonly TConcernTargetDeclaration[] };

/** The documents of a namespace: the prefixes their text abbreviates by, the statements of the whole ontology, the name of each term and of
 *  each vocabulary of fragments, and the statements of the document of a name, or undefined where the namespace has no such name. */
export type TNamespaceDocuments = {
	readonly namespace: string;
	readonly prefixes: Readonly<Record<string, string>>;
	readonly ontology: readonly Quad[];
	readonly names: readonly string[];
	readonly about: (name: string) => readonly Quad[] | undefined;
};

/** The name of the ontology's document under the namespace. */
export const ONTOLOGY_NAME = "ontology.ttl";
