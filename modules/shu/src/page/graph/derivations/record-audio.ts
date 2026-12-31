/** Which File holds the audio of a record: what the scene plays as a reader visits the record. */
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { GraphModel } from "../../../domains/graph-model.js";

/** A record that has audio, by its id, with the File that holds it. */
export type TRecordAudio = { readonly record: string; readonly file: { readonly id: string; readonly label: string } };

/** The audio of the record `id` of `model`: the File its first `audio` edge names, where the model holds both. */
export function recordAudio({ nodes, edges }: GraphModel, id: string | null): TRecordAudio | undefined {
	const named = id === null ? undefined : edges.find(({ from, predicate }) => from === id && predicate === LinkRelations.AUDIO.rel)?.to;
	const file = named === undefined ? undefined : nodes.find((node) => node.id === named);
	return id === null || file === undefined ? undefined : { record: id, file: { id: file.id, label: file.type } };
}
