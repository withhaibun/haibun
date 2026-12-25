/**
 * Resolves a record's WGS84 position directly from its declared `schema:latitude`/`schema:longitude` fields or indirectly
 * through its declared location edges (`schema:location`, `schema:contentLocation`, `schema:spatialCoverage`) read at the
 * caller's access level. A linked `Place` outside the caller's access level leaves the record unplaced with nothing naming the place.
 */
import { LinkRelations, type AccessQueryLevel } from "../../domains/resources.js";
import { GraphQuerySchema, pageBound } from "../../steps/domains/quad-types.js";
import { recordOfCurie } from "../domains/unit.js";
import type { TReadDeclaration, TReadDeclarations } from "../derivations/read-records.js";
import { positionFromFields, type TPosition } from "../derivations/spatial-cell.js";
import type { TRecordReader } from "./record-reads.js";

/** Result of resolving a record's position for a specific reader. */
type TResolvedPosition = ({ readonly placed: true } & TPosition) | { readonly placed: false };

const UNPLACED: TResolvedPosition = { placed: false };

const LOCATION_EDGE_RELS: ReadonlySet<string> = new Set([LinkRelations.LOCATION.rel, LinkRelations.CONTENT_LOCATION.rel, LinkRelations.SPATIAL_COVERAGE.rel]);

function targetOf(value: unknown, ranges: readonly string[]): { readonly label: string; readonly id: string } | undefined {
	if (typeof value === "string") {
		const curie = recordOfCurie(value);
		if (curie !== undefined) return { label: curie.label, id: curie.id };
		const [onlyRange] = ranges;
		return onlyRange !== undefined && ranges.length === 1 ? { label: onlyRange, id: value } : undefined;
	}
	if (typeof value === "object" && value !== null && "@id" in value && typeof value["@id"] === "string") {
		const curie = recordOfCurie(value["@id"]);
		if (curie !== undefined) return { label: curie.label, id: curie.id };
	}
	return undefined;
}

/** Resolves `record`'s position for a reader at `accessLevel`, never exposing a linked `Place` the reader may not read. */
export async function resolvedPositionOf(
	store: TRecordReader,
	record: Readonly<Record<string, unknown>>,
	declaration: TReadDeclaration,
	accessLevel: AccessQueryLevel,
	declarations?: Pick<TReadDeclarations, "of">,
): Promise<TResolvedPosition> {
	const direct = positionFromFields(record, declaration.rels);
	if (direct !== undefined) return { placed: true, ...direct };

	for (const [edgeField, edgeDecl] of Object.entries(declaration.concern.edges)) {
		if (!LOCATION_EDGE_RELS.has(edgeDecl.rel)) continue;
		const raw = record[edgeField];
		if (raw === undefined || raw === null) continue;
		for (const item of [raw].flat()) {
			const target = targetOf(item, edgeDecl.targets);
			if (target === undefined) continue;
			const page = await store.readRecords(GraphQuerySchema.parse({ label: target.label, named: [target.id], bound: pageBound(1), skipCount: true, accessLevel }));
			const [place] = page.vertices;
			if (place === undefined) continue;
			const indirect = positionFromFields(place, declarations?.of(target.label)?.rels);
			if (indirect !== undefined) return { placed: true, ...indirect };
		}
	}
	return UNPLACED;
}
