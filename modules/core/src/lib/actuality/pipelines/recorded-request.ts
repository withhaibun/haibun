/**
 * The record of a request to another host that a call sends: an activity of its own, part of the step that sends it, from the
 * request to its reply. It states the shape of the request, what the reply says it used and how it ended, and never the posted content or the host.
 */
import type { TIndividualAddress } from "../../domains/references.js";
import { sentRequestSaid, type TSentRequest } from "../../domains/called.js";
import { attributedAgentOf, inCall, recordingTheCall } from "../../domains/capability-context.js";
import { allocateSyntheticSeqPath } from "../../domains/host-id.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { SEQ_PATH_LABEL } from "../../domains/resources.js";
import { performingPrincipal } from "../../pipelines/principal.js";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { backgroundRecord, endRecord, type TStepEnded, type TStepRecord } from "../derivations/step-records.js";
import { recordTime } from "../domains/record-time.js";
import { SEQ_PATH_FIELD, actualityFeatureOf, stepRecordOf } from "../domains/seq-path.js";
import { activityInFlight } from "../domains/step-in-flight.js";
import type { TWorld } from "../domains/world.js";
import { recordedAs } from "./move-actuality.js";

/** The agent whose turn sends a request, and the record of that request. */
export type TRequestRecorded = { record: TIndividualAddress; agent: string | undefined };

/** What the record of a request that failed states, since an error names the host and can repeat what was posted. */
export const REQUEST_FAILED = "the request failed. The step that sent it states why.";

/** Records the request `sent` from before `send` sends it until `send` settles, and returns what `send` returns. `send` is handed the
 *  request's record, and states the request again with what its reply says it used through `replied`. */
export async function recordingRequest<T>(
	world: TWorld,
	sent: TSentRequest,
	send: (recorded: TRequestRecorded, replied: (request: TSentRequest) => void) => Promise<T>,
): Promise<T> {
	const call = inCall();
	const agent = attributedAgentOf(call) ?? call?.turn?.agents.at(-1);
	const seqPath = allocateSyntheticSeqPath(world);
	const as = { ...recordedAs(performingPrincipal(world)), askedIn: call?.ask, attributedTo: agent };
	const actuality = actualityFeatureOf(world.tag);
	const started = backgroundRecord(actuality, { description: sentRequestSaid(sent), seqPath }, activityInFlight(actuality), as, recordTime(world));
	let request = sent;
	const write = (record: TStepRecord): Promise<unknown> =>
		recordingTheCall(() => runEngineWrite(() => world.shared.defaultStore().merge({ "@type": SEQ_PATH_LABEL, ...record, [SEQ_PATH_FIELD.request]: JSON.stringify(request) })));
	const end = (ended: TStepEnded): Promise<unknown> => write(endRecord(started, ended, recordTime(world)));
	await write(started);
	let reply: T;
	try {
		reply = await send({ record: { persistedAs: SEQ_PATH_LABEL, id: stepRecordOf(world.tag, seqPath) }, agent }, (stated) => (request = stated));
	} catch (err) {
		await end({ status: RECORDED_STATUS.failed, error: REQUEST_FAILED });
		throw err;
	}
	await end({ status: RECORDED_STATUS.completed });
	return reply;
}
