/** A view's wait, from when the view joins the page until it leaves: how long it has lasted, and the page's loads it waits for. The view draws again as a load starts or ends, and
 *  each second. */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { SAID_FROM_MS } from "../derivations/stages.js";
import type { TStage } from "../domains/stage.js";
import { SHU_ATTR } from "../../domains/elements.js";
import { componentsAround } from "../domains/element-shapes.js";
import { pageClock, pageLoads } from "../root.js";

/** The waits that stand within each component. */
const within = new WeakMap<Element, Set<WaitController>>();

export class WaitController implements ReactiveController {
	#began = 0;
	/** The components around the wait, each of which states it while it stands. */
	#around: readonly Element[] = [];
	#stops: (() => void)[] = [];

	constructor(private readonly host: ReactiveControllerHost & Element) {
		host.addController(this);
	}

	hostConnected(): void {
		this.#began = pageClock().elapsed();
		this.#stops = [pageLoads().changed.subscribe(() => this.host.requestUpdate()), () => this.#cancelNext?.()];
		this.#drawsEachSecond();
		this.#around = componentsAround(this.host);
		for (const component of this.#around) {
			const waits = within.get(component) ?? new Set();
			within.set(component, waits.add(this));
			component.setAttribute(SHU_ATTR.LOADING, this.host.textContent.trim());
		}
	}

	hostDisconnected(): void {
		for (const component of this.#around) {
			const waits = within.get(component);
			waits?.delete(this);
			const [standing] = waits ?? [];
			if (standing === undefined) component.removeAttribute(SHU_ATTR.LOADING);
			else component.setAttribute(SHU_ATTR.LOADING, standing.host.textContent.trim());
		}
		for (const stop of this.#stops) stop();
	}

	#cancelNext: (() => void) | undefined;

	#drawsEachSecond(): void {
		this.#cancelNext = pageClock().after(SAID_FROM_MS, () => {
			this.host.requestUpdate();
			this.#drawsEachSecond();
		});
	}

	/** How long the wait has lasted, in milliseconds. */
	get waited(): number {
		return pageClock().elapsed() - this.#began;
	}

	/** Returns the loads that every read of the page waits for, and those of the read that `reading` stops. */
	stages(reading: AbortSignal | undefined): { needed: readonly TStage[]; made: readonly TStage[] } {
		return { needed: pageLoads().needed(), made: reading === undefined ? [] : pageLoads().of(reading) };
	}
}
