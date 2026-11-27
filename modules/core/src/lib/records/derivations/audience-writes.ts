/**
 * The records a write unit of a call confined to an audience writes into, as a store checks them. A unit writes into each record it
 * holds, and into each record an owning edge of it reaches: an owning edge places its target in its owner's audience. A store refuses
 * the unit where any of those records is a private record outside the audience. A unit refuses an audience edge to another audience
 * outright, so a confined call posts records in its own audience only.
 */
import { LinkRelations } from "../../domains/resources.js";
import type { TRecordName } from "../domains/unit.js";
import type { TPart } from "./unit-parts.js";

/** Returns the records of `parts` and the records their owning edges reach, which a store checks against `audience`. `owns` states
 *  whether an edge of a record of `label` owns its target. Throws where a part names an audience other than `audience`. */
export function audienceWrites(parts: readonly TPart[], audience: string, owns: (label: string, rel: string) => boolean): TRecordName[] {
	const targets = parts.flatMap((part) =>
		part.edges.flatMap((edge) => {
			if (edge.rel === LinkRelations.AUDIENCE.rel && edge.id !== audience)
				throw new Error(
					`${part.label} "${part.id}" names the audience ${edge.id}, and the call writes within ${audience}. A call confined to an audience posts records in that audience only. Name ${audience} as its audience`,
				);
			return owns(part.label, edge.rel) ? [{ label: edge.label, id: edge.id }] : [];
		}),
	);
	return [...parts.map(({ label, id }) => ({ label, id })), ...targets];
}
