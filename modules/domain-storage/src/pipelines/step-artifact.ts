/**
 * Saves what a step captured, such as a page's screenshot, a graph's still, an accessibility report or the body of a response, and emits the
 * artifact event from which the artifact's record is written. A reader reaches the file through that record, at the address of its artifact path.
 */
import type { TWorld } from "@haibun/core/lib/world.js";
import { ArtifactEvent, type TArtifactEvent } from "@haibun/core/lib/domains/protocol.js";
import { formatSeqPath } from "@haibun/core/lib/seq-path.js";
import type { AStorage } from "../domains/storage.js";

/** What a step captured: the kind of its artifact, which is also the directory its file is in, and the file's name, contents and media type. */
type TStepCapture = { artifactType: "image" | "html" | "file"; filename: string; contents: string | Buffer; mimetype: string };

/** Saves a capture of the step at `seqPath` as an artifact, and returns the artifact's event. The event's id states the file, so two captures
 *  of one step are two artifacts. */
export async function saveStepArtifact(
	world: TWorld,
	storage: AStorage,
	seqPath: number[],
	{ artifactType, filename, contents, mimetype }: TStepCapture,
): Promise<TArtifactEvent & { path: string }> {
	const { path } = await storage.saveArtifact(filename, contents, artifactType);
	const id = `${formatSeqPath(seqPath)}.artifact.${artifactType}.${filename}`;
	const artifact = ArtifactEvent.parse({ id, timestamp: Date.now(), kind: "artifact", artifactType, path, mimetype });
	world.eventLogger.artifact(artifact);
	return { ...artifact, path };
}
