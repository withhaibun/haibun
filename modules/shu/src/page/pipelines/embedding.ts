/**
 * What shu reads from the page that embeds it, and what it requests. shu reads a message from the embedding window alone,
 * at the origin the deployment names, and parses each message by its schema. It holds the page the reader has open, and the
 * delegation the embedding page gives shu's page key. Each refusal is reported to actuality.
 */
import * as z from "zod";
import type { TDelegation } from "@haibun/core/lib/domains/actions.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { EMBED_MESSAGE, EmbedderMessageSchema, type TEmbeddedPageView, type TOpenColumn } from "../../domains/embedding.js";
import type { TAuthority, TClientLog, TClock, TEmbedderChannel } from "../ports.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";

/** The source each report of this pipeline names. */
const EMBEDDER_SOURCE = "embedder";

/** The report of a message that the embedding window sent from an origin other than its own, which the pipeline refuses. */
export const FOREIGN_ORIGIN_REFUSED = "refused a message from an embedding page at another origin";

/** What the pipeline reads and writes: the channel to the embedding window, the cells of the page view and the delegation
 *  the embedding page last posted, the reader's authority, which holds the delegation, and the page's clock. */
export type TEmbedding = {
	channel: TEmbedderChannel;
	pageView: ICell<TEmbeddedPageView | null>;
	given: ICell<TDelegation | null>;
	authority: TAuthority;
	clock: TClock;
	log: TClientLog;
	/** The columns the page shows, which a read of the open columns posts back. */
	openColumns: () => TOpenColumn[];
};

/** Receives the messages the embedding page posts. Refuses and reports a message from another origin, a message its schema
 *  refuses and a delegation the reader's authority refuses. Returns the call that stops receiving. */
export function receiveFromEmbedder({ channel, pageView, given, authority, log, openColumns }: TEmbedding): () => void {
	return channel.receive(
		(data) => {
			const parsed = EmbedderMessageSchema.safeParse(data);
			if (!parsed.success) return log.report("warn", EMBEDDER_SOURCE, "refused a message from the embedding page", { error: z.prettifyError(parsed.error) });
			const message = parsed.data;
			if (message.kind === EMBED_MESSAGE.pageView) return pageView.set(message.view);
			if (message.kind === EMBED_MESSAGE.readOpenColumns) return channel.post({ kind: EMBED_MESSAGE.openColumns, columns: openColumns() });
			const held = given.get();
			try {
				authority.hold(message.delegation, held === null ? undefined : held);
				given.set(message.delegation);
			} catch (err) {
				log.report("warn", EMBEDDER_SOURCE, "refused a delegation from the embedding page", { error: errorDetail(err) });
			}
		},
		(origin) => log.report("warn", EMBEDDER_SOURCE, FOREIGN_ORIGIN_REFUSED, { origin }),
	);
}

/** Posts shu's page key to the embedding page to request a delegation to it. Resolves once shu holds a new delegation, or
 *  after `waitMs`, where it reports to actuality that the embedding page didn't give one, and the page continues with the
 *  delegations it holds. */
export function askEmbedderToDelegate({ channel, given, clock, log }: TEmbedding, controller: string, waitMs: number): Promise<void> {
	return new Promise((resolve) => {
		const done = (): void => {
			cancel();
			stop();
			resolve();
		};
		const cancel = clock.after(waitMs, () => {
			log.report("warn", EMBEDDER_SOURCE, "the embedding page didn't give a delegation to shu's page key", { controller, waitedMs: waitMs });
			done();
		});
		const stop = given.subscribe(done);
		channel.post({ kind: EMBED_MESSAGE.pageKey, controller });
	});
}
