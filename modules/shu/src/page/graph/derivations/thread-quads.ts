/**
 * A thread's records as the quads the graph draws: each record with the fields it states, titled as its card titles it, and each edge between
 * two records of the thread. The graph reads a record's time from these fields, by the field its type declares.
 */
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { leveledQuad, recordLevel, type TQuad } from "@haibun/core/lib/quad-types.js";
import type { TThreadVertex } from "../../domains/related-records.js";
import { vertexQuads } from "./neighbourhood.js";

/** What the projection reads of each record: its id, its type, where one is stated, and its title. */
type TThreadReads = { idOf: (v: TThreadVertex) => string; typeOf: ReadonlyMap<string, string>; titleOf: (v: TThreadVertex) => string };

/** Returns the quads of `thread`, held at `heldAt`. A record whose type `typeOf` doesn't state isn't drawn, and neither is an edge to a record outside the thread. */
export function threadQuads(thread: readonly TThreadVertex[], { idOf, typeOf, titleOf }: TThreadReads, heldAt: number): TQuad[] {
	return thread.flatMap((v) => {
		const id = idOf(v);
		const label = typeOf.get(id);
		if (label === undefined) return [];
		const accessLevel = recordLevel(v);
		return [
			...vertexQuads(label, v, idOf, heldAt).filter(({ predicate }) => predicate !== LinkRelations.NAME.rel),
			leveledQuad({ subject: id, predicate: LinkRelations.NAME.rel, object: titleOf(v), namedGraph: label, timestamp: heldAt, accessLevel }),
			...(v._edges ?? []).flatMap((edge) =>
				typeOf.has(edge.targetId)
					? [leveledQuad({ subject: id, predicate: edge.type, object: edge.targetId, namedGraph: label, objectType: typeOf.get(edge.targetId), timestamp: heldAt, accessLevel })]
					: [],
			),
		];
	});
}
