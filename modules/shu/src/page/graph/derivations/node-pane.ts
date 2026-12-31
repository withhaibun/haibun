/**
 * What a press on a graph node opens. A cluster expands. In the ontology view a node is a schema term: a Class opens its own type
 * column (its description, schema graph and individuals), and a Property opens the windowed instances of a type whose data uses it,
 * sorted by it. Any other node is an individual, which opens its entity column.
 */
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { isSubPropertyOf } from "@haibun/core/lib/domains/resources.js";
import { SCHEMA_TERM, isSchemaType, schemaTermOf } from "../../../derivations/ontology-projection.js";
import type { DesiredPane } from "../../derivations/pane-kinds.js";
import type { FGNode } from "../domains/graph-types.js";

/** What a press on a node opens: its cluster or a pane, or nowhere, with the reason. */
export type TNodeOpens = { cluster: string } | { pane: DesiredPane; individual: boolean } | { nowhere: string };

/** Why a Property's node leads nowhere: its instances are what a press opens, and no record in the graph uses it. */
export const UNUSED_PROPERTY_SAID = "no record in this graph uses it";

const INDIVIDUAL = "individual";
const CLUSTER = "cluster";
type TSceneNodeKind = typeof CLUSTER | typeof INDIVIDUAL | (typeof SCHEMA_TERM)[keyof typeof SCHEMA_TERM];

/** What a press on each kind of node of the scene opens. A record of any type is an individual, and a schema term added without what it opens doesn't compile. */
const SCENE_NODE_OPENS: { readonly [K in TSceneNodeKind]: (node: FGNode, quads: readonly TQuad[]) => TNodeOpens } = {
	cluster: ({ type }) => ({ cluster: type }),
	class: ({ id }) => ({ pane: { paneType: "type", persistedAs: id }, individual: false }),
	property: ({ id }, quads) => {
		const target = propertyInstancesTarget(id, quads);
		return target === undefined ? { nowhere: UNUSED_PROPERTY_SAID } : { pane: { paneType: "filter-prop", ...target }, individual: false };
	},
	individual: ({ type, id }) => ({ pane: { paneType: "entity", persistedAs: type, id }, individual: true }),
};

/** Returns what a press on `node` opens, reading `quads` for the type whose data uses a pressed Property. */
export const nodeOpens = (node: FGNode, quads: readonly TQuad[]): TNodeOpens => SCENE_NODE_OPENS[node.isCluster ? CLUSTER : (schemaTermOf(node.type) ?? INDIVIDUAL)](node, quads);

/** Why a press on `node` leads nowhere, or undefined where it opens what `nodeOpens` returns. */
export function nowhereSaid(node: FGNode, quads: readonly TQuad[]): string | undefined {
	const opens = nodeOpens(node, quads);
	return "nowhere" in opens ? opens.nowhere : undefined;
}

/** A Property's instances: the first type whose data uses the rel or one of its sub-properties, keyed by the rel it uses. An abstract
 *  super-property (inRoleOf) isn't used directly, and its descendants (issuer, fromActor) are, so the read is of the uses, not of the
 *  declared rdfs:domain, which a super-property or an undeclared rel doesn't have. */
function propertyInstancesTarget(rel: string, quads: readonly TQuad[]): { persistedAs: string; predicate: string } | undefined {
	for (const q of quads) if (!isSchemaType(q.namedGraph) && isSubPropertyOf(q.predicate, rel)) return { persistedAs: q.namedGraph, predicate: q.predicate };
	return undefined;
}
