/**
 * The write of a gantt-bar reschedule as a view takes it: the reschedule pipeline over the page's record read and its call of a
 * link a record states.
 */
import * as z from "zod";
import { followCall, readOutcome, recordRead } from "../../controllers/read-controller.js";
import type { TCallOutcome } from "../../pipelines/call-step.js";
import { writeReschedule, type TRescheduled } from "../pipelines/reschedule.js";

/** Writes each record of `updates` through the `edit` call its read states, and returns that every write was made, or the refusal. */
export const reschedule = (updates: readonly TRescheduled[]): Promise<TCallOutcome<void>> =>
	readOutcome(() => writeReschedule({ read: recordRead, follow: (link, why) => followCall(link, why, z.unknown()) }, updates));
