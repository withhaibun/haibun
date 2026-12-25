/**
 * The rule of a record of authority: a type whose records keep a document a key signed, such as a credential, an attestation or a
 * delegation, requires each record to state when it ends. A record in an earlier stored shape then expires, and is issued again in the current one.
 */
import * as z from "zod";
import { contentFieldsOf, relOfProperty, SIGNED_BODY_KIND, topologyEdges } from "../domains/domain-topology.js";
import { LinkRelations } from "../domains/link-relations.js";
import { isPersisted, type TDomainDefinition } from "../domains/resources.js";
import { storedTypeSchemas, wireJsonSchemas } from "../records/domains/stored-shapes.js";

/** The relations whose value is when a record ends. */
const ENDS: readonly string[] = [LinkRelations.EXPIRES.rel, LinkRelations.VALID_UNTIL.rel];
/** The fields a type's JSON Schema requires: of every record, and of each record that states another field. */
const RequiringSchema = z.object({ required: z.array(z.string()).default([]), dependentRequired: z.record(z.string(), z.array(z.string())).default({}) });

/** The label of each type of `definitions` whose records keep a document a key signed, and whose schema doesn't require a field that states when a record ends. A field
 *  required only of a record that states its parent, a record of the same type, counts too: a record without a parent is a root, which is exempt. */
export function unexpiringTypes(definitions: readonly TDomainDefinition[]): string[] {
	const schemas = wireJsonSchemas(storedTypeSchemas(definitions));
	const unexpiring = definitions.flatMap(({ topology }) => {
		if (!isPersisted(topology) || !(topology.persistedAs in schemas)) return [];
		if (!contentFieldsOf(topology.properties).some(({ kind }) => kind === SIGNED_BODY_KIND)) return [];
		const edges = topologyEdges(topology);
		const { required, dependentRequired } = RequiringSchema.parse(schemas[topology.persistedAs]);
		const ofDerived = Object.entries(dependentRequired).flatMap(([field, needed]) => (edges[field]?.range === topology.persistedAs ? needed : []));
		const demanded = new Set([...required, ...ofDerived]);
		return Object.entries(topology.properties).some(([field, def]) => ENDS.includes(relOfProperty(def)) && demanded.has(field)) ? [] : [topology.persistedAs];
	});
	return [...new Set(unexpiring)].sort();
}
