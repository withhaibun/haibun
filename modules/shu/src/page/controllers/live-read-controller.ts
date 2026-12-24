/**
 * A read a view makes again in its turn among the page's live reads (`page/adapters/live-reads.ts`), because the event stream reported a change of
 * what it reads, and at once where a reader chooses another access level. The view keeps what it shows until the read ends, and the read is
 * withdrawn as the view leaves the page. A view that also shows
 * whether its read is under way or refused holds a `LoadController`, which reads again by the same turns.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TLiveRead } from "../ports.js";
import { pageLiveReads } from "../root.js";
import { AccessLevelController } from "./access-level-controller.js";

export class LiveReadController implements ReactiveController {
	readonly #level = new AccessLevelController(() => void this.read());

	constructor(
		host: ReactiveControllerHost,
		private readonly read: TLiveRead,
	) {
		host.addController(this);
	}

	/** Reads again in its turn. */
	again(): void {
		pageLiveReads().again(this.read);
	}

	/** Notes that the view starts the read, whether in its turn or for the view's reader. */
	began(): void {
		this.#level.began();
	}

	hostConnected(): void {
		this.#level.connect();
	}

	hostDisconnected(): void {
		this.#level.disconnect();
		pageLiveReads().withdraw(this.read);
	}
}
