/** Which File depicts each placed record, and where the record is: what a spatial surface draws as pictures. */
import { positionFromFields } from "@haibun/core/lib/records/derivations/spatial-cell.js";
import type { GraphModel } from "../../../domains/graph-model.js";
import type { TPictureSource } from "../controllers/picture-store.js";
import { depictionOf } from "./node-presenters.js";
import type { TSpatialCatalog } from "./spatial-placement.js";

export type TPlacedDepiction = { readonly id: string; readonly latitude: number; readonly longitude: number; readonly source: TPictureSource };

/** The records of `model` that have a position and a File that depicts them, which is the record itself where it is an image File. */
export function placedDepictions(model: GraphModel, catalog: Pick<TSpatialCatalog, "typeMeta">): TPlacedDepiction[] {
	const byId = new Map(model.nodes.map((node) => [node.id, node]));
	return model.nodes.flatMap((node) => {
		const depiction = depictionOf(node);
		const file = depiction === undefined ? undefined : byId.get(depiction === "self" ? node.id : depiction);
		const position = file === undefined ? undefined : positionFromFields(node.properties, catalog.typeMeta(node.type)?.rels);
		if (file === undefined || position === undefined) return [];
		return [{ id: node.id, latitude: position.latitude, longitude: position.longitude, source: { id: file.id, label: file.type, record: JSON.stringify(file.properties) } }];
	});
}
