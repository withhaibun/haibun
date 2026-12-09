/** The page's event stream, as a view and the page's reads subscribe to it: in batches, one per frame. */
import { pageClock, pageEventStream } from "../root.js";
import { batchedEvents, type TBatchedEvents } from "../pipelines/batched-events.js";

import { STREAM_STATUS, type TStreamStatus } from "../machines/event-stream.js";

export { hasEventStream, streamStatus } from "../root.js";

/** Whether the page follows actuality at `status`: its stream is open, so the events a step sends reach the page. */
export const follows = (status: TStreamStatus): boolean => status === STREAM_STATUS.OPEN;

/** Subscribes to the page's events in batches, one per frame (`batchedEvents`). Returns the call that stops it. */
export const subscribeBatchedEvents = (opts: TBatchedEvents): (() => void) => batchedEvents(pageEventStream(), pageClock(), opts);
