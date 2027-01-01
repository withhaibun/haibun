/** Records of actuality as their writers state them, each with every field its schema requires, for a test to state only the fields its case reads. */
import { ACTUALITY_FIELD, SEQ_PATH_EDGE, SEQ_PATH_FIELD } from "../actuality/domains/seq-path.js";
import { itemAt } from "../domains/item-at.js";
import { LOG_MESSAGE_FIELD, LOG_MESSAGE_LABEL } from "../domains/log-message.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { EVENT_TYPE, LOG_LEVEL_INFO, RECORDED_STATUS } from "../domains/protocol.js";
import { Access, SEQ_PATH_LABEL } from "../domains/resources.js";
import { RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL } from "../domains/run-artifact.js";
import { runEngineWrite } from "../records/domains/engine-writes.js";
import { NODE_KEY } from "../records/domains/unit.js";
import type { IQuadStore } from "../steps/ports.js";

/** The fields each record of actuality states: its actuality feature, which its id begins with, and when it was written, which is the time `at`
 *  (in milliseconds) that it describes. */
const written = (type: string, id: string, at: number) => ({
	[NODE_KEY.type]: type,
	id,
	accessLevel: Access.confidential,
	level: LOG_LEVEL_INFO,
	[ACTUALITY_FIELD]: itemAt(id.split(/[.@]/), 0),
	generatedAtTime: new Date(at).toISOString(),
	recordedAtTime: new Date(at).toISOString(),
});

/** The record of the step `id`, which began at `at` and passed, with the fields `stated` states in place of these. */
export const aStepRecord = (id: string, at: number, stated: Record<string, unknown> = {}) => ({
	...written(SEQ_PATH_LABEL, id, at),
	[SEQ_PATH_FIELD.stepText]: "a step",
	[SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.completed,
	[SEQ_PATH_FIELD.actualityLevel]: EVENT_TYPE.step,
	[SEQ_PATH_EDGE.performedBy]: "did:example:performer",
	...stated,
});

/** A function that writes the record `record` returns, as actuality writes it: a store refuses it of any other writer. */
const writing =
	(record: typeof aStepRecord | typeof aLogMessage | typeof anArtifactRecord) =>
	(store: Pick<IQuadStore, "merge">, ...stated: Parameters<typeof aStepRecord>): Promise<string> =>
		runEngineWrite(() => store.merge(record(...stated)));

/** The record of what was logged at `at`, with the fields `stated` states in place of these. */
export const aLogMessage = (id: string, at: number, stated: Record<string, unknown> = {}) => ({
	...written(LOG_MESSAGE_LABEL, id, at),
	[LOG_MESSAGE_FIELD.message]: "a message",
	...stated,
});

/** The record of the image a step saved at `at`, with the fields `stated` states in place of these. */
export const anArtifactRecord = (id: string, at: number, stated: Record<string, unknown> = {}) => ({
	...written(RUN_ARTIFACT_LABEL, id, at),
	[RUN_ARTIFACT_FIELD.artifactType]: "image",
	[RUN_ARTIFACT_FIELD.path]: "image/shot.png",
	[RUN_ARTIFACT_FIELD.mediaType]: MEDIA_TYPE.png,
	...stated,
});

/** Write the record of a step, of what was logged and of an image a step saved, each as actuality writes it. */
export const writeStepRecord = writing(aStepRecord);
export const writeLogMessage = writing(aLogMessage);
export const writeArtifactRecord = writing(anArtifactRecord);
