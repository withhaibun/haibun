/**
 * Saves what a step captured, such as a page's screenshot, a graph's still, an accessibility report or the body of a response, and what a
 * feature did, such as its report, and emits the artifact event from which the artifact's record is written. A reader, such as a request for the artifact's address or a model's turn whose
 * call names it, reaches the file through that record, which it reads in its own call.
 */
import * as z from "zod";
import { READS_THE_RUNS_ARTIFACTS } from "@haibun/core/lib/domains/actions.js";
import { writeBound } from "@haibun/core/lib/domains/capability-context.js";
import { observationsSettled } from "@haibun/core/lib/domains/observation.js";
import { ArtifactEvent, VERDICT, type TArtifactEvent } from "@haibun/core/lib/domains/protocol.js";
import { AccessQuery, PersistedVertexSchema } from "@haibun/core/lib/domains/resources.js";
import { RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL } from "@haibun/core/lib/domains/run-artifact.js";
import { GraphQuerySchema, pageBound } from "@haibun/core/lib/quad-types.js";
import { equalTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { formatSeqPath } from "@haibun/core/lib/seq-path.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { requestRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import type { AStorage, THeldArtifact, TSavedArtifact } from "../domains/storage.js";

/** What a step or a feature captured: the kind of its artifact, and the file's name, contents and media type. */
type TCapture = { artifactType: "image" | "html" | "file"; filename: string; contents: string | Buffer; mimetype: string };

/** Emits the event of a saved capture, from which its record is written, and returns it. The event's id states the file, so two captures of one
 *  step are two artifacts. */
function savedCapture(world: TWorld, { path }: TSavedArtifact, of: string, { artifactType, filename, mimetype }: TCapture): TArtifactEvent & { path: string } {
	const artifact = ArtifactEvent.parse({ id: `${of}artifact.${artifactType}.${filename}`, timestamp: Date.now(), kind: "artifact", artifactType, path, mimetype });
	world.eventLogger.artifact(artifact);
	return { ...artifact, path };
}

/** Saves a capture of the step at `seqPath` as an artifact, and returns the artifact's event. Its file is in the step's own directory, below its
 *  feature's directory of its kind, so two steps that state one name each keep their file, and a name doesn't state its step. */
export async function saveStepArtifact(world: TWorld, storage: AStorage, seqPath: number[], capture: TCapture): Promise<TArtifactEvent & { path: string }> {
	const step = formatSeqPath(seqPath);
	return savedCapture(world, await storage.saveArtifact(capture.filename, capture.contents, `${capture.artifactType}/${step}`), `${step}.`, capture);
}

/** Saves a capture of the feature in progress as an artifact, in the feature's own directory, from which a page opened as a file finds the
 *  feature's other artifacts, and returns its file. */
export async function saveFeatureArtifact(world: TWorld, storage: AStorage, capture: TCapture): Promise<string> {
	const saved = await storage.saveArtifact(capture.filename, capture.contents);
	savedCapture(world, saved, "", capture);
	return saved.absolutePath;
}

/** The refusal of an artifact whose record the caller may not read, which no record names, or whose file is gone. It is the same for each, so it
 *  doesn't show which of them the caller named. */
export const NO_ARTIFACT_REFUSAL = {
	error: "This instance has no artifact at this address that the caller may read",
	verdict: VERDICT.refuted,
	remedy: requestRemedy(READS_THE_RUNS_ARTIFACTS),
};

/** What a reader of an artifact reads of its record: its id, its media type, and the level the record is stored at. */
const ArtifactRecordSchema = PersistedVertexSchema.extend({ [RUN_ARTIFACT_FIELD.id]: z.string(), [RUN_ARTIFACT_FIELD.mediaType]: z.string() });

/** What reads an artifact: the store that holds its record, and the storage that holds its file. */
export type TArtifactReads = { store: Pick<IQuadStore, "readRecords">; storage: Pick<AStorage, "heldArtifact"> };

/** An artifact as its caller reads it: its record, the size of its file, the file's bytes as they are read, whole or in part, and the file whole
 *  where it holds at most `mostBytes`, or undefined where it holds more. */
export type TReadArtifact = THeldArtifact & { record: z.output<typeof ArtifactRecordSchema>; whole(mostBytes: number): Promise<Buffer | undefined> };

/** Reads the artifact that the artifact path `path` names, in the call in progress: the Artifact record that names the path, once the records of the
 *  artifacts saved before it are written, and the file that record names. Returns undefined where the call may read no such record and where the
 *  file is gone, which a reader refuses alike (`NO_ARTIFACT_REFUSAL`). Each reader of an artifact reads it here: a request for its address, a
 *  model's turn whose call names it, and a step that copies it. */
export async function readArtifact({ store, storage }: TArtifactReads, path: string): Promise<TReadArtifact | undefined> {
	if (!writeBound().readsRecords) return undefined;
	await observationsSettled();
	const query = { label: RUN_ARTIFACT_LABEL, filters: equalTo({ [RUN_ARTIFACT_FIELD.path]: path }), bound: pageBound(1), skipCount: true, accessLevel: AccessQuery.all };
	const [found] = (await store.readRecords(GraphQuerySchema.parse(query))).vertices;
	const held = found === undefined ? undefined : await storage.heldArtifact(path);
	if (held === undefined) return undefined;
	const whole = async (mostBytes: number) => (held.size > mostBytes ? undefined : Buffer.concat(await Array.fromAsync(held.bytes())));
	return { ...held, record: ArtifactRecordSchema.parse(found), whole };
}
