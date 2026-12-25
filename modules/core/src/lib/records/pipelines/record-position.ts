/**
 * Resolves a record's WGS84 position directly from its declared `schema:latitude`/`schema:longitude` fields or indirectly
 * through its declared location edges (`schema:location`, `schema:contentLocation`, `schema:spatialCoverage`) read at
 * `AccessQuery.all`, so the active caller's limit alone decides which linked `Place` records are visible. A linked `Place`
 * outside the caller's access limit leaves the record unplaced with nothing naming the place.
 */
import { AccessQuery, LinkRelations } from "../../domains/resources.js";
import { curieOf, referencedNames, type TRecordName } from "../domains/unit.js";
import type { TReadDeclaration, TReadDeclarations } from "../derivations/read-records.js";
import { positionFromFields, type TPosition } from "../derivations/spatial-cell.js";
import { recordsNamed, type TRecordReader } from "./record-reads.js";

/** Result of resolving a record's position for the active caller. */
type TResolvedPosition = ({ readonly placed: true } & TPosition) | { readonly placed: false };

const UNPLACED: TResolvedPosition = { placed: false };

const LOCATION_EDGE_RELS: ReadonlySet<string> = new Set([LinkRelations.LOCATION.rel, LinkRelations.CONTENT_LOCATION.rel, LinkRelations.SPATIAL_COVERAGE.rel]);

/** Collects linked record names across location edges in declaration order, reusing `referencedNames` and single-range string IDs. */
function locationTargetsOf(record: Readonly<Record<string, unknown>>, declaration: TReadDeclaration): TRecordName[] {
	const targets: TRecordName[] = [];
	for (const [edgeField, edgeDecl] of Object.entries(declaration.concern.edges)) {
		if (!LOCATION_EDGE_RELS.has(edgeDecl.rel)) continue;
		const raw = record[edgeField];
		if (raw === undefined || raw === null) continue;
		const refs = referencedNames(raw);
		if (refs.length > 0) {
			targets.push(...refs);
			continue;
		}
		const [onlyRange] = edgeDecl.targets;
		if (onlyRange !== undefined && edgeDecl.targets.length === 1) {
			for (const item of [raw].flat()) {
				if (typeof item === "string" && item.length > 0) targets.push({ label: onlyRange, id: item });
			}
		}
	}
	return targets;
}

/** Resolves `record`'s position for the active caller, reading linked places at `AccessQuery.all` so the caller's limit alone applies. */
export async function resolvedPositionOf(
	store: TRecordReader,
	record: Readonly<Record<string, unknown>>,
	declaration: TReadDeclaration,
	declarations?: Pick<TReadDeclarations, "of">,
): Promise<TResolvedPosition> {
	const direct = positionFromFields(record, declaration.rels);
	if (direct !== undefined) return { placed: true, ...direct };

	const targets = locationTargetsOf(record, declaration);
	if (targets.length === 0) return UNPLACED;
	const held = await recordsNamed(store, targets, AccessQuery.all);
	for (const target of targets) {
		const place = held.get(curieOf(target));
		if (place === undefined) continue;
		const indirect = positionFromFields(place, declarations?.of(target.label)?.rels);
		if (indirect !== undefined) return { placed: true, ...indirect };
	}
	return UNPLACED;
}
