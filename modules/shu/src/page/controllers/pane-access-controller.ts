/**
 * What a pane requires of the page's authority. `PaneAccess` is the pane's: it holds the steps the pane states, those that open the pane and those its
 * views offer at any depth, and the actions that the refusals it shows name, and reads for each action whether the page holds it. `OfferedSteps` is a
 * view's: a view takes there each step a control of its calls, by the step or by its name, so a control can't call a step that its pane doesn't state, and a
 * press on a control whose action the page lacks opens the pane's access in place of a call the site refuses.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { ActionSchema, actionsRequired, type TAction, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { authorityUnread, holderNow, pageLacks, pageMay, readAuthorityAgain, type THolder } from "./authority-controller.js";
import { noteReadAgain } from "../domains/refusal.js";
import { pageObservers } from "../root.js";
import { findStep, onStepsHeld } from "./registry-controller.js";
import type { TColumnPane } from "./column-pane-context.js";
import { isOffline } from "./hydration-controller.js";

/** A step as a pane states it: its method and what a call of it requires. */
export type TRequiringStep = TRequirements & { readonly method: string };

/** An action a pane requires: the methods of the pane's steps that require it, whether a refusal the pane shows names it, who holds it as the page reads it,
 *  undefined until the page reads what it holds, and whether the page lacks it, as it does an action the site refused, whatever the page reads. */
export type TPaneAction = {
	readonly action: TAction;
	readonly methods: readonly string[];
	readonly refused: boolean;
	readonly holder: THolder | undefined;
	readonly lacked: boolean;
};

/** What a pane's views state to it, and the call that opens its details at its access. */
export type TStatesAccess = Pick<PaneAccess, "offers" | "withdraws" | "refused" | "open">;

export class PaneAccess implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	/** Returns the steps that open the pane, any one of which opens it. */
	readonly #opening: () => readonly TRequiringStep[];
	readonly #offered = new Map<object, ReadonlyMap<string, TRequiringStep>>();
	/** The actions that each refusal the pane shows names, by what shows it. */
	readonly #refused = new Map<object, readonly TAction[]>();
	/** Shows the pane's details at its access. */
	readonly #show: () => void;
	#unfollow: (() => void) | undefined;
	/** The refusal of the last read again of what the page holds, undefined where it returned. */
	#unread: TPageRefusal | undefined;

	constructor(host: ReactiveControllerHost, opening: () => readonly TRequiringStep[], show: () => void) {
		this.#host = host;
		this.#opening = opening;
		this.#show = show;
		host.addController(this);
	}

	hostConnected(): void {
		const stops = [
			onStepsHeld(() => this.#host.requestUpdate()),
			// A person who was delegated an action elsewhere returns to the page, which reads what it holds again where it read none of it or the pane lacks something.
			pageObservers().shownAgain(() => {
				if (!isOffline() && (authorityUnread() || this.lacks() > 0)) void this.#readAgain();
			}),
		];
		this.#unfollow = () => {
			for (const stop of stops) stop();
		};
	}

	hostDisconnected(): void {
		this.#unfollow?.();
		this.#unfollow = undefined;
	}

	/** Opens the pane's details at its access, and reads again what the page holds, so an action delegated since the page opened shows as held. */
	readonly open = (): void => {
		this.#show();
		if (!isOffline()) void this.#readAgain();
	};

	/** The refusal of the last read again of what the page holds, undefined where it returned. The pane then states what the page held before it. */
	get unread(): TPageRefusal | undefined {
		return this.#unread;
	}

	async #readAgain(): Promise<void> {
		const read = await readAuthorityAgain();
		this.#unread = read.ok ? undefined : noteReadAgain(read.refusal, () => void this.#readAgain());
		this.#host.requestUpdate();
	}

	/** Holds `steps`, by their methods, as what `view` offers now. */
	offers(view: object, steps: ReadonlyMap<string, TRequiringStep>): void {
		const before = this.#offered.get(view);
		if (steps.size === (before?.size ?? 0) && [...steps.keys()].every((method) => before?.has(method))) return;
		this.#offered.set(view, steps);
		this.#host.requestUpdate();
	}

	/** Lets go of what `view` offered and of the refusal it showed, as it leaves the pane. */
	withdraws(view: object): void {
		const held = [this.#offered.delete(view), this.#refused.delete(view)];
		if (held.includes(true)) this.#host.requestUpdate();
	}

	/** Holds the actions that `refusal` names as refused, as long as `view` shows it in the pane. Where the page read that it holds one, as where its delegation was revoked since, it
	 *  reads what it holds again. The controls of the action's steps lock by what the page reads, so where a read still returns the action, a press sends the call again and the gate decides. */
	refused(view: object, refusal: TPageRefusal): void {
		const named = refusal.unrun ?? ("refused" in refusal && refusal.refused.cause === REFUSAL_CAUSE.lacksAction ? [ActionSchema.parse(refusal.refused.action)] : []);
		if (isOffline() || (named.length === 0 && !this.#refused.has(view))) return;
		// The refusal of the read again itself names an action refused already, so it starts no other read.
		const held = this.#refusedNow();
		this.#refused.set(view, named);
		this.#host.requestUpdate();
		if (named.some((action) => !held.has(action) && pageMay(action))) void this.#readAgain();
	}

	/** The actions that the refusals the pane shows name. */
	#refusedNow(): ReadonlySet<TAction> {
		return new Set([...this.#refused.values()].flat());
	}

	/** The steps the pane states. Of the steps that open it, those the page may call where it may call one, since one opens it. */
	#steps(): TRequiringStep[] {
		const opening = this.#opening();
		const callable = opening.filter((step) => pageLacks(step) === undefined);
		return [...(callable.length > 0 ? callable : opening), ...[...this.#offered.values()].flatMap((steps) => [...steps.values()])];
	}

	/** Each action the pane requires, once, those the page lacks first. */
	actions(): TPaneAction[] {
		const [refused, unread] = [this.#refusedNow(), authorityUnread()];
		const methods = new Map<TAction, Set<string>>([...refused].map((action) => [action, new Set()]));
		for (const step of this.#steps())
			for (const action of actionsRequired(step)) {
				const requiring = methods.get(action);
				if (requiring === undefined) methods.set(action, new Set([step.method]));
				else requiring.add(step.method);
			}
		return [...methods]
			.map(([action, requiring]) => ({ action, methods: [...requiring].sort(), refused: refused.has(action), holder: unread ? undefined : holderNow(action) }))
			.map((stated) => ({ ...stated, lacked: stated.refused || stated.holder?.holds === false }))
			.sort((a, b) => Number(b.lacked) - Number(a.lacked) || a.action.localeCompare(b.action));
	}

	/** How many of the pane's actions the page lacks. */
	lacks(): number {
		return this.actions().filter(({ lacked }) => lacked).length;
	}
}

/** One control's step, as its view offers it: its method, whether actuality declares it, and the first action the page lacks to call it, or to call another
 *  step the same press calls. A step actuality doesn't declare, as before the page reads actuality's steps, lacks none, and its call states its own refusal. */
export class OfferedStep {
	constructor(
		readonly method: string,
		readonly declared: boolean,
		readonly lacks: TAction | undefined,
		private readonly pane: () => TColumnPane | undefined,
	) {}

	/** Performs the control's press, or opens the pane's access where the page lacks an action. A view outside a pane performs it, and shows its refusal. */
	press(act: () => void): void {
		const pane = this.lacks === undefined ? undefined : this.pane();
		if (pane === undefined) act();
		else pane.access.open();
	}
}

/** The steps a view offers, which it states to its pane each time it renders. */
export class OfferedSteps implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	readonly #pane: () => TColumnPane | undefined;
	#offered = new Map<string, TRequiringStep>();

	/** `pane` returns the pane that hosts the view, undefined outside a pane. */
	constructor(host: ReactiveControllerHost, pane: () => TColumnPane | undefined) {
		this.#host = host;
		this.#pane = pane;
		host.addController(this);
	}

	/** Returns `step` as a control offers it, whose press also calls `others`, and states each to the pane where the view reads this as it renders. */
	offer(step: TRequiringStep, ...others: TRequiringStep[]): OfferedStep {
		return this.#offer(step.method, [step, ...others], true);
	}

	/** Returns the step `name` names, by its name or its method, as `offer` does, whose press also calls the steps `others` name. */
	named(name: string, ...others: string[]): OfferedStep {
		const names = [name, ...others];
		const steps = names.flatMap((each) => findStep(each) ?? []);
		return this.#offer(findStep(name)?.method ?? name, steps, steps.length === names.length);
	}

	#offer(method: string, pressed: readonly TRequiringStep[], declared: boolean): OfferedStep {
		for (const each of pressed) this.#offered.set(each.method, each);
		const lacks = pressed.map(pageLacks).find((action) => action !== undefined);
		return new OfferedStep(method, declared, lacks, this.#pane);
	}

	hostConnected(): void {
		this.#host.requestUpdate();
	}

	hostUpdate(): void {
		this.#offered = new Map();
	}

	hostUpdated(): void {
		this.#pane()?.access.offers(this, new Map(this.#offered));
	}

	hostDisconnected(): void {
		this.#pane()?.access.withdraws(this);
	}
}
