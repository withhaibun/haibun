/**
 * What a pane requires of the page's authority. `PaneAccess` is the pane's: it holds the steps the pane states, those that open the pane and those its
 * views offer at any depth, and the actions a call in it was refused for, and reads for each action whether the page holds it. `OfferedSteps` is a
 * view's: a view reads there what the page lacks for a step it offers, so a control can't show a lock that its pane doesn't state.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { ActionSchema, actionsRequired, type TAction, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { holderNow, onAccessChanged, pageLacks, pageMay, type THolder } from "./authority-controller.js";
import type { TColumnPane } from "./column-pane-context.js";
import { isOffline } from "./hydration-controller.js";

/** A step as a pane states it: its method and what a call of it requires. */
export type TRequiringStep = TRequirements & { readonly method: string };

/** An action a pane requires: the methods of the pane's steps that require it, whether a call in the pane was refused for it, and who holds it. */
export type TPaneAction = { readonly action: TAction; readonly methods: readonly string[]; readonly refused: boolean; readonly holder: THolder };

/** What a pane's views state to it. */
export type TStatesAccess = Pick<PaneAccess, "offers" | "withdraws" | "refused">;

export class PaneAccess implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	/** Returns the steps that open the pane, any one of which opens it. */
	readonly #opening: () => readonly TRequiringStep[];
	readonly #offered = new Map<object, ReadonlyMap<string, TRequiringStep>>();
	readonly #refused = new Set<TAction>();
	#unfollow: (() => void) | undefined;

	constructor(host: ReactiveControllerHost, opening: () => readonly TRequiringStep[]) {
		this.#host = host;
		this.#opening = opening;
		host.addController(this);
	}

	hostConnected(): void {
		this.#unfollow = onAccessChanged(() => {
			for (const action of this.#refused) if (pageMay(action)) this.#refused.delete(action);
			this.#host.requestUpdate();
		});
	}

	hostDisconnected(): void {
		this.#unfollow?.();
		this.#unfollow = undefined;
	}

	/** Holds `steps`, by their methods, as what `view` offers now. */
	offers(view: object, steps: ReadonlyMap<string, TRequiringStep>): void {
		const before = this.#offered.get(view);
		if (steps.size === (before?.size ?? 0) && [...steps.keys()].every((method) => before?.has(method))) return;
		this.#offered.set(view, steps);
		this.#host.requestUpdate();
	}

	/** Lets go of what `view` offered, as it leaves the pane. */
	withdraws(view: object): void {
		if (this.#offered.delete(view)) this.#host.requestUpdate();
	}

	/** Holds the action a refusal drawn in the pane names, where the page lacks it, until the page holds it. */
	refused(refusal: TPageRefusal): void {
		if (!("refused" in refusal) || refusal.refused.cause !== REFUSAL_CAUSE.lacksAction) return;
		const action = ActionSchema.parse(refusal.refused.action);
		if (this.#refused.has(action) || pageMay(action)) return;
		this.#refused.add(action);
		this.#host.requestUpdate();
	}

	/** The steps the pane states. Of the steps that open it, those the page may call where it may call one, since one opens it. */
	#steps(): TRequiringStep[] {
		const opening = this.#opening();
		const callable = opening.filter((step) => pageLacks(step) === undefined);
		return [...(callable.length > 0 ? callable : opening), ...[...this.#offered.values()].flatMap((steps) => [...steps.values()])];
	}

	/** Each action the pane requires, once, those the page lacks first. */
	actions(): TPaneAction[] {
		const methods = new Map<TAction, Set<string>>([...this.#refused].map((action) => [action, new Set()]));
		for (const step of this.#steps())
			for (const action of actionsRequired(step)) {
				const requiring = methods.get(action);
				if (requiring === undefined) methods.set(action, new Set([step.method]));
				else requiring.add(step.method);
			}
		return [...methods]
			.map(([action, requiring]) => ({ action, methods: [...requiring].sort(), refused: this.#refused.has(action), holder: holderNow(action) }))
			.sort((a, b) => Number(a.holder.holds) - Number(b.holder.holds) || a.action.localeCompare(b.action));
	}

	/** How many of the pane's actions the page lacks. A page that carries a record of actuality calls no site, so it lacks none. */
	lacks(): number {
		return isOffline() ? 0 : this.actions().filter(({ holder }) => !holder.holds).length;
	}
}

/** The steps a view offers, which it states to its pane each time it renders. */
export class OfferedSteps implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	readonly #pane: () => TColumnPane | undefined;
	#offered = new Map<string, TRequiringStep>();
	#unfollow: (() => void) | undefined;

	/** `pane` returns the pane that hosts the view, undefined outside a pane. */
	constructor(host: ReactiveControllerHost, pane: () => TColumnPane | undefined) {
		this.#host = host;
		this.#pane = pane;
		host.addController(this);
	}

	/** Returns the action the page lacks to call `step`, or undefined where it holds each, and states the step to the pane where the view reads this as it renders. */
	lacks(step: TRequiringStep): TAction | undefined {
		this.#offered.set(step.method, step);
		return pageLacks(step);
	}

	hostConnected(): void {
		this.#unfollow = onAccessChanged(() => this.#host.requestUpdate());
		this.#host.requestUpdate();
	}

	hostUpdate(): void {
		this.#offered = new Map();
	}

	hostUpdated(): void {
		this.#pane()?.access.offers(this, new Map(this.#offered));
	}

	hostDisconnected(): void {
		this.#unfollow?.();
		this.#unfollow = undefined;
		this.#pane()?.access.withdraws(this);
	}
}
