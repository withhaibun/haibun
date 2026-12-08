/**
 * The provenance every store states for each record a unit writes: the step in progress. A record's first write links the step
 * that generated it through `prov:wasGeneratedBy`. A writer doesn't state the edge. A writer states each record's
 * `generatedAtTime`, and a store refuses a record without it.
 */
import { LinkRelations, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { EDGE_TARGET } from "./edge-declarations.js";
import { generatingStep, statesOnlyId, type TPart, type TUnitEdge } from "./unit-parts.js";

/** The provenance of one unit's write: the record name of the step in progress, undefined outside a step. */
export type TProvenance = { readonly step: string | undefined };

const GENERATED_BY = LinkRelations.WAS_GENERATED_BY.rel;

/** Returns the edge from a record's first write to the step that generated it. A write outside a step, and a step's own record,
 *  doesn't link one. */
function generatedByEdges(label: string, { step }: TProvenance): TUnitEdge[] {
	const generating = generatingStep(label, step);
	return generating === undefined ? [] : [{ rel: GENERATED_BY, label: SEQ_PATH_LABEL, id: generating, target: EDGE_TARGET.reference, replaces: false }];
}

/** Returns a part with its provenance where `held` is false, its first write: the edge to the step that generated it, where the
 *  part doesn't state its own `wasGeneratedBy`, as a fact and a variable do. A part the store holds keeps its provenance, and a
 *  part that names a record the store doesn't hold by its id alone is a reference, which doesn't take provenance. */
export function withProvenance<P extends TPart>(part: P, held: boolean, provenance: TProvenance): P {
	if (held || statesOnlyId(part)) return part;
	const linked = GENERATED_BY in part.fields || part.edges.some(({ rel }) => rel === GENERATED_BY);
	return linked ? part : { ...part, edges: [...part.edges, ...generatedByEdges(part.label, provenance)] };
}
