/** The record of a request to another host states what a reader of it may know: how it is made and how it ended, and none of what the other host said. */
import { expect, it } from "vitest";
import { AccessQuery, SEQ_PATH_LABEL } from "../../domains/resources.js";
import { RECORDED_STATUS } from "../../domains/protocol.js";
import { getTestWorldWithOptions } from "../../test/lib.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { SEQ_PATH_FIELD } from "../domains/seq-path.js";
import { recordingRequest, REQUEST_FAILED } from "./recorded-request.js";

it("records that a request failed, and leaves why to the step that sent it, whose error states it", async () => {
	const world = getTestWorldWithOptions();
	const why = "POST https://models.example/v1/chat returned 400: the message `what the reader asked` is too long";
	let id = "";
	const sending = recordingRequest(world, { method: "POST", path: "/v1/chat", shape: "{}" }, ({ record }) => {
		id = record.id;
		return Promise.reject(new Error(why));
	});
	await expect(sending, "the step that sent it").rejects.toThrow(why);
	const record = await recordOf(world.shared.defaultStore(), SEQ_PATH_LABEL, id, AccessQuery.all);
	expect(record).toMatchObject({ [SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.failed, [SEQ_PATH_FIELD.error]: REQUEST_FAILED });
	expect(JSON.stringify(record)).not.toContain("models.example");
});
