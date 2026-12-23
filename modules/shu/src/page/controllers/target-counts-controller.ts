/**
 * TargetCountsController: a view's counts of the records a ticker works over, by status. A view follows the types of a ticker's target
 * collection, and the controller reads, for each type that states its status, the count of its records at each status value. It reads
 * the counts of a type again as the event stream reports a record of it, and of no other type, so the counts follow the records as they change
 * and one announced write starts the reads of its own type alone. The types that change during a read are read once as it ends, however many batches
 * write them, and every type is read as the stream opens again after a break.
 *
 * The controller reads one count at a time: each count is a statement of its own at the site's store, whose reads share one connection, so a
 * view that read every type and status at once would hold that queue ahead of the records a reader of the page reads for itself.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TCounted } from "@haibun/core/lib/domains/hypermedia.js";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { statusExpression, targetStatuses, type TTargetStatuses } from "../derivations/target-counts.js";
import { typesOfGroups } from "../graph/derivations/graph-filter.js";
import { getConcernCatalog, getRels, typeGroups } from "./catalog-controller.js";
import { hasEventStream, subscribeBatchedEvents } from "./event-stream-controller.js";
import { statusCountRead } from "./read-controller.js";

/** A type a ticker works over, with the count of its records at each status value, or without a count where its read was refused. */
export type TTargetCounts = TTargetStatuses & { counts: ReadonlyArray<{ status: string; count: TCounted | undefined }> };

export class TargetCountsController implements ReactiveController {
	/** The counts of the types the controller follows, by type and status, as the last read returned them. */
	counts: readonly TTargetCounts[] = [];
	private readonly host: ReactiveControllerHost;
	private types: readonly string[] = [];
	/** The types whose counts are to be read once the read under way ends, and whether one is. */
	private readonly awaiting = new Set<string>();
	private reading = false;
	private unsubscribe: (() => void) | null = null;

	constructor(host: ReactiveControllerHost) {
		this.host = host;
		host.addController(this);
	}

	hostConnected(): void {
		if (!hasEventStream()) return;
		this.unsubscribe = subscribeBatchedEvents({
			onBatch: (events) => {
				const written = new Set(extractQuadsFromEvents(events).map(({ namedGraph }) => namedGraph));
				const changed = this.types.filter((type) => written.has(type));
				void this.count(changed);
			},
			onReconnect: () => void this.count(this.types),
		});
	}

	hostDisconnected(): void {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	/** Follows the types `types` names that no group holds back, and reads their counts where they differ from the types the controller
	 *  follows. The records of a configuration or instrumentation type are written by the reads themselves, so a change of one isn't a
	 *  change of what a ticker works over, and following them would read again for each read. */
	follow(types: readonly string[]): void {
		const held = typesOfGroups(typeGroups());
		const followed = types.filter((type) => !held.has(type));
		if (followed.length === this.types.length && followed.every((type, at) => type === this.types[at])) return;
		this.types = followed;
		this.counts = [];
		void this.count(followed);
	}

	/** Reads the counts of `types`, at once or as the read under way ends, which then reads each type that changed during it once. */
	private async count(types: readonly string[]): Promise<void> {
		for (const type of types) this.awaiting.add(type);
		if (this.reading) return;
		this.reading = true;
		try {
			while (this.awaiting.size > 0) {
				const next = [...this.awaiting];
				this.awaiting.clear();
				await this.read(next);
			}
		} finally {
			this.reading = false;
		}
	}

	/** Reads the count of each status of each of `types` that states its status, one count at a time, replaces the counts of those types the
	 *  controller still follows, and requests the host's update. */
	private async read(types: readonly string[]): Promise<void> {
		const targets = targetStatuses(getConcernCatalog(), getRels, types);
		const read: TTargetCounts[] = [];
		for (const target of targets) {
			const counts: Array<{ status: string; count: TCounted | undefined }> = [];
			for (const status of target.statuses) {
				const outcome = await statusCountRead(target.type, statusExpression(target.statusField, status));
				counts.push({ status, count: outcome.ok ? outcome.value : undefined });
			}
			read.push({ ...target, counts });
		}
		const current = read.filter(({ type }) => this.types.includes(type));
		if (current.length === 0) return;
		const replaced = new Set(current.map(({ type }) => type));
		this.counts = [...this.counts.filter(({ type }) => !replaced.has(type)), ...current].sort((a, b) => this.types.indexOf(a.type) - this.types.indexOf(b.type));
		this.host.requestUpdate();
	}
}
