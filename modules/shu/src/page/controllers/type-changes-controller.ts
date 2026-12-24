/**
 * TypeChangesController: notifies a view where a type it shows gained or changed a record. The view states the types it follows, and the
 * controller calls `changed` with those an announced batch writes a record of, and with all of them as the stream opens again after a break,
 * since the view didn't observe the writes between.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { typesWritten } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { hasEventStream, subscribeBatchedEvents } from "./event-stream-controller.js";

export class TypeChangesController implements ReactiveController {
	private unsubscribe: (() => void) | null = null;

	/** `followed` returns the types the view follows now, none where it follows no type. */
	constructor(
		host: ReactiveControllerHost,
		private readonly followed: () => ReadonlySet<string>,
		private readonly changed: (types: ReadonlySet<string>) => void,
	) {
		host.addController(this);
	}

	hostConnected(): void {
		if (!hasEventStream()) return;
		this.unsubscribe = subscribeBatchedEvents({
			onBatch: (events) => {
				const followed = this.followed();
				if (followed.size > 0) this.notify([...typesWritten(events)].filter((type) => followed.has(type)));
			},
			onReconnect: () => this.notify([...this.followed()]),
		});
	}

	hostDisconnected(): void {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	private notify(types: readonly string[]): void {
		if (types.length > 0) this.changed(new Set(types));
	}
}
