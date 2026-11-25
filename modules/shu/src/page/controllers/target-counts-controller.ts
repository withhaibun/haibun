/**
 * TargetCountsController: a view's counts of the records a ticker works over, by status. A view follows the types of a ticker's target
 * collection, and the controller reads, for each type that states its status, the count of its records at each status value. It reads
 * the counts again as the event stream reports a record of one of the types, so the counts follow the records as they change.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { statusExpression, targetStatuses, type TTargetStatuses } from "../derivations/target-counts.js";
import { getConcernCatalog, getRels } from "./catalog-controller.js";
import { hasEventStream, subscribeBatchedEvents } from "./event-stream-controller.js";
import { statusCountRead } from "./read-controller.js";

/** A type a ticker works over, with the count of its records at each status value, or without a count where its read was refused. */
export type TTargetCounts = TTargetStatuses & { counts: ReadonlyArray<{ status: string; count: TCounted | undefined }> };

export class TargetCountsController implements ReactiveController {
	/** The counts of the types the controller follows, by type and status, as the last read returned them. */
	counts: readonly TTargetCounts[] = [];
	private readonly host: ReactiveControllerHost;
	private types: readonly string[] = [];
	/** The number of the latest read, so a read that a later one follows doesn't replace the later one's counts. */
	private reads = 0;
	private unsubscribe: (() => void) | null = null;

	constructor(host: ReactiveControllerHost) {
		this.host = host;
		host.addController(this);
	}

	hostConnected(): void {
		if (!hasEventStream()) return;
		this.unsubscribe = subscribeBatchedEvents({
			onBatch: (events) => {
				if (extractQuadsFromEvents(events).some(({ namedGraph }) => this.types.includes(namedGraph))) void this.read();
			},
		});
	}

	hostDisconnected(): void {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	/** Follows the types `types` names, and reads their counts where they differ from the types the controller follows. */
	follow(types: readonly string[]): void {
		if (types.length === this.types.length && types.every((type, at) => type === this.types[at])) return;
		this.types = [...types];
		this.counts = [];
		void this.read();
	}

	/** Reads the count of each status of each type the controller follows, and requests the host's update with them. */
	private async read(): Promise<void> {
		const read = ++this.reads;
		const counts = await Promise.all(
			targetStatuses(getConcernCatalog(), getRels, this.types).map(async (target) => ({
				...target,
				counts: await Promise.all(
					target.statuses.map(async (status) => {
						const outcome = await statusCountRead(target.type, statusExpression(target.statusField, status));
						return { status, count: outcome.ok ? outcome.value : undefined };
					}),
				),
			})),
		);
		if (read !== this.reads) return;
		this.counts = counts;
		this.host.requestUpdate();
	}
}
