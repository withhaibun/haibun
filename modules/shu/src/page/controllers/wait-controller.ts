/** A view's wait, from when the view joins the page until it leaves: how long it has lasted, and the page's loads it waits for. The view draws again as a load starts or ends, once the
 *  wait has lasted long enough to draw a figure, and then each second. */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { SAID_FROM_MS } from "../derivations/stages.js";
import { STAGE_STATUS, type TStage } from "../domains/stage.js";
import { pageClock, pageLoads } from "../root.js";

/** How long a wait lasts before its figure shows, in milliseconds, so a read that ends at once doesn't draw one for an instant. */
export const FIGURE_AFTER_MS = 300;

export class WaitController implements ReactiveController {
	#began = 0;
	#stops: (() => void)[] = [];

	constructor(private readonly host: ReactiveControllerHost) {
		host.addController(this);
	}

	hostConnected(): void {
		this.#began = pageClock().elapsed();
		this.#stops = [pageLoads().changed.subscribe(() => this.figured && this.host.requestUpdate()), () => this.#cancelNext?.()];
		this.#drawsAfter(FIGURE_AFTER_MS);
	}

	hostDisconnected(): void {
		for (const stop of this.#stops) stop();
	}

	#cancelNext: (() => void) | undefined;

	#drawsAfter(ms: number): void {
		this.#cancelNext = pageClock().after(ms, () => {
			this.host.requestUpdate();
			this.#drawsAfter(SAID_FROM_MS);
		});
	}

	/** How long the wait has lasted, in milliseconds. */
	get waited(): number {
		return pageClock().elapsed() - this.#began;
	}

	/** Whether the wait has lasted long enough to draw its figure. */
	get figured(): boolean {
		return this.waited >= FIGURE_AFTER_MS;
	}

	/** Returns the loads of the read that `reading` stops, after those that every read waits for, or the wait itself as `what` until the page makes a load for it. */
	stages(reading: AbortSignal | undefined, what: string): readonly TStage[] {
		const shared = pageLoads().of(undefined);
		const loads = pageLoads().of(reading);
		if (loads.length > shared.length) return loads;
		const waits = shared.some(({ status }) => status === STAGE_STATUS.running);
		return [...shared, { what, status: waits ? STAGE_STATUS.pending : STAGE_STATUS.running, after: shared.slice(-1).map((load) => load.what) }];
	}
}
