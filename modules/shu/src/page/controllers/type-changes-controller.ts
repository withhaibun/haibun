/**
 * TypeChangesController: notifies a view where the type it shows gained or changed a record. The view states the type it follows, and the
 * controller calls `changed` once for each announced batch that writes a record of that type and of no other, and once as the stream opens again
 * after a break, since the view didn't observe the writes between.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { extractQuadsFromEvents } from "@haibun/core/lib/steps/derivations/quad-events.js";
import { hasEventStream, subscribeBatchedEvents } from "./event-stream-controller.js";

export class TypeChangesController implements ReactiveController {
	private unsubscribe: (() => void) | null = null;

	/** `followed` returns the type the view follows now, or undefined where it follows none. */
	constructor(
		host: ReactiveControllerHost,
		private readonly followed: () => string | undefined,
		private readonly changed: () => void,
	) {
		host.addController(this);
	}

	hostConnected(): void {
		if (!hasEventStream()) return;
		this.unsubscribe = subscribeBatchedEvents({
			onBatch: (events) => {
				const type = this.followed();
				if (type !== undefined && extractQuadsFromEvents(events).some(({ namedGraph }) => namedGraph === type)) this.changed();
			},
			onReconnect: () => {
				if (this.followed() !== undefined) this.changed();
			},
		});
	}

	hostDisconnected(): void {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}
}
