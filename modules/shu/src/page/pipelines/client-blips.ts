/**
 * The page's side of the blip channel. A view records an occurrence where it happens, at any rate, every frame included:
 * the record holds the occurrence in the page's ring and returns, without a request. The page sends what the ring holds in
 * one batch, after a pause that gathers a burst of frames, through `MonitorStepper`. A page sends a batch only where the
 * ring holds an occurrence. Actuality takes each occurrence into the channel a recording on its side reaches, and doesn't
 * retain it.
 */
import * as z from "zod";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { acts } from "../domains/links.js";
import { RECORD_BLIPS_ACTION, RECORD_BLIPS_METHOD, RECORD_BLIPS_READS_AT } from "../domains/page-calls.js";
import type { TBlipRing, TClientLog, TClock, TConduit } from "../ports.js";

/** How long the page waits before it sends, so a burst of frames leaves as one batch. */
const FLUSH_DELAY_MS = 250;

/** The send the page holds: the call that cancels it, or undefined where the page doesn't hold one. */
export type TBlipSending = { cancel: (() => void) | undefined };

/** What recording and sending read: the page's ring, its pending send, its clock, whether the page holds an action, and its
 *  conduit, which is undefined for a page that carries a record of actuality or is mounted without one, and holds what it
 *  records. */
export type TBlipChannel = { ring: TBlipRing; sending: TBlipSending; clock: TClock; may: (action: string) => boolean; conduit: TConduit | undefined; log: TClientLog };

/** Records one occurrence of `name`, and sends the ring after the pause where the page doesn't hold a send. */
export function recordClientBlip(channel: TBlipChannel, name: string, value: number | undefined, attributes: Record<string, unknown> | undefined): void {
	channel.ring.record({ name, value, attributes, at: channel.clock.now() });
	const { conduit, sending, clock } = channel;
	if (sending.cancel !== undefined || conduit === undefined) return;
	sending.cancel = clock.after(FLUSH_DELAY_MS, () => {
		sending.cancel = undefined;
		void flushClientBlips(channel);
	});
}

/** Sends what the ring holds as one batch. A page that doesn't hold the report's action and the private read keeps what it recorded, as it keeps a
 *  diagnostic until its key holds that read. A batch actuality doesn't receive is reported, and its occurrences are lost,
 *  since actuality doesn't retain one. */
/** The refusal of a batch of the page's occurrences that actuality didn't take, which names the batch's size and the cause. */
export const undeliveredBatchRefusal = (count: number, cause: string): string => `a batch holding ${count} of the page's occurrences wasn't delivered: ${cause}`;

export async function flushClientBlips({ ring, may, conduit, log }: TBlipChannel): Promise<void> {
	if (conduit === undefined) throw new Error("a page that holds its occurrences without a conduit doesn't send them");
	if (!may(RECORD_BLIPS_ACTION) || !may(readAction(RECORD_BLIPS_READS_AT))) return;
	const batch = ring.take();
	if (batch.length === 0) return;
	// A report: actuality doesn't retain a blip, so it doesn't record the batch as a step, whose events would reach the page
	// and draw a scene that then records what it drew.
	await conduit
		.follow(acts(RECORD_BLIPS_METHOD, { batch: { blips: batch, recorded: ring.recorded() } }), `blips: ${batch.length} occurrence(s)`, z.unknown())
		.catch((e: unknown) => log.report("warn", "client-blips", undeliveredBatchRefusal(batch.length, errorDetail(e))));
}
