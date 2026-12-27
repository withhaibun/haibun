/**
 * What a pane requires of the page's authority. `PaneAccess` is the pane's: it holds the steps the pane states, those that open the pane and those its
 * views offer at any depth, and the actions a call in it was refused for, and reads for each action whether the page holds it. `OfferedSteps` is a
 * view's: a view takes there each step a control of its calls, by the step or by its name, so a control can't call a step that its pane doesn't state, and a
 * press on a control whose action the page lacks opens the pane's access in place of a call the site refuses.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { ActionSchema, actionsRequired, type TAction, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { callAnswered } from "./conduit-controller.js";
import { authorityUnread, holderNow, onAccessChanged, pageLacks, pageMay, readAuthorityAgain, type THolder } from "./authority-controller.js";
import { lockedStepTitle } from "../derivations/record-steps.js";
import { noteReadAgain } from "../domains/refusal.js";
import { pageObservers } from "../root.js";
import { findStep } from "./registry-controller.js";
import type { TColumnPane } from "./column-pane-context.js";
import { isOffline } from "./hydration-controller.js";

/** A step as a pane states it: its method and what a call of it requires. */
export type TRequiringStep = TRequirements & { readonly method: string };

/** An action a pane requires: the methods of the pane's steps that require it, whether the site refused a call in the pane for it, who holds it as the page reads
 *  it, and whether the page lacks it, as it does an action the site refused, whatever the page reads. */
export type TPaneAction = { readonly action: TAction; readonly methods: readonly string[]; readonly refused: boolean; readonly holder: THolder; readonly lacked: boolean };

/** What a pane's views state to it, and the call that opens its details at its access. */
export type TStatesAccess = Pick<PaneAccess, "offers" | "withdraws" | "refused" | "open">;

export class PaneAccess implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	/** Returns the steps that open the pane, any one of which opens it. */
	readonly #opening: () => readonly TRequiringStep[];
	readonly #offered = new Map<object, ReadonlyMap<string, TRequiringStep>>();
	readonly #refused = new Set<TAction>();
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
			onAccessChanged(() => this.#host.requestUpdate()),
			callAnswered().subscribe((link) => {
				const step = link === null ? undefined : findStep(link.method);
				const allowed = step === undefined ? [] : actionsRequired(step).filter((action) => this.#refused.delete(action));
				if (allowed.length > 0) this.#host.requestUpdate();
			}),
			// A person who was delegated an action elsewhere returns to the page, which reads what it holds again where the pane lacks something.
			pageObservers().shownAgain(() => {
				if (this.lacks() > 0) void this.#readAgain();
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

	/** Lets go of what `view` offered, as it leaves the pane. */
	withdraws(view: object): void {
		if (this.#offered.delete(view)) this.#host.requestUpdate();
	}

	/** Holds the actions a refusal drawn in the pane names as refused, until a call of a step that requires each returns. Where the page read that it holds one, as where its
	 *  delegation was revoked since, it reads what it holds again. The controls of the action's steps lock by what the page reads, so where a read still returns the
	 *  action, a press sends the call again and the gate decides. */
	refused(refusal: TPageRefusal): void {
		const named = refusal.unrun ?? ("refused" in refusal && refusal.refused.cause === REFUSAL_CAUSE.lacksAction ? [ActionSchema.parse(refusal.refused.action)] : []);
		const added = isOffline() ? [] : named.filter((action) => !this.#refused.has(action));
		if (added.length === 0) return;
		for (const action of added) this.#refused.add(action);
		this.#host.requestUpdate();
		if (added.some(pageMay)) void this.#readAgain();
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
			.map((stated) => ({ ...stated, lacked: stated.refused || !stated.holder.holds }))
			.sort((a, b) => Number(b.lacked) - Number(a.lacked) || a.action.localeCompare(b.action));
	}

	/** How many of the pane's actions the page lacks. A page that hasn't read what it holds states none. */
	lacks(): number {
		return authorityUnread() ? 0 : this.actions().filter(({ lacked }) => lacked).length;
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

	/** Returns the control's title: `summary`, with the action the page lacks. */
	titled(summary: string): string {
		return this.lacks === undefined ? summary : lockedStepTitle(summary, this.lacks);
	}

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
