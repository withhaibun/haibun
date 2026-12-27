import type { TAction, TRequirements } from "@haibun/core/lib/domains/actions.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { lacksActionCallRefused, RefusedCall, type TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { actionsRequired, capabilityAllows, delegatedActions, recordReadAction } from "@haibun/core/lib/domains/actions.js";
import { conduit } from "./conduit-controller.js";
import { deploymentAllowedWithoutDelegation, deploymentVerifiesDelegations } from "./hydration-controller.js";
import { declaredStep, getAvailableSteps, onStepsHeld, readStepsAgain } from "./registry-controller.js";
import { DELEGATIONS_READ_METHOD, DelegationsSchema } from "@haibun/core/lib/domains/authority-types.js";
import { reads } from "../domains/links.js";
import { pageAuthorityPort } from "../root.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import type { TPageAuthority } from "../authority/pipelines/page-authority.js";

/** Whether the page holds what `action` requires. */
export const pageMay = (action: string): boolean => pageAuthorityPort().may(action);

/** Returns each action the page holds. */
export const pageHolds = (): TAction[] => pageAuthorityPort().holds();

/** Reads what the page holds: its key, and what the deployment delegated to it, where the deployment verifies a delegation. */
export const readAuthority = (): Promise<TPageAuthority> =>
	pageAuthorityPort().open(
		deploymentVerifiesDelegations()
			? () => conduit().follow(reads(DELEGATIONS_READ_METHOD), "read what was delegated to this page", DelegationsSchema)
			: () => Promise.resolve({ delegations: [] }),
		deploymentAllowedWithoutDelegation(),
	);

/** Reads again what the page holds, and where that changed, which steps it may call. Returns the refusal of a read that fails, which leaves what the page held. */
export const readAuthorityAgain = (): Promise<TCallOutcome<void>> =>
	outcomeOf(async () => {
		const before = pageHolds();
		await pageAuthorityPort().readAgain(readAuthority);
		const now = new Set(pageHolds());
		if (now.size !== before.length || before.some((action) => !now.has(action))) await readStepsAgain();
	});

/** Returns the first action the page lacks of those a call of `step` requires, as the gate of the call reads them, or undefined where the page
 *  holds each. */
export const pageLacks = (step: TRequirements): TAction | undefined => actionsRequired(step).find((action) => !pageMay(action));

/** Returns the action the page lacks to call `step`, which actuality states it may not call: the one its own holdings lack, or the step's. */
export const pageLacksFor = (step: TRequirements): TAction => pageLacks(step) ?? step.capability;

/** Returns the refusal of a call of `method` that the page may not make, as the site refuses it: the action the page lacks to call `step`, its request as the
 *  remedy, and the key that can delegate it, where the page's delegations state one. */
export function pageLacksRefused(method: string, step: TRequirements): TRpcRefusal {
	const action = pageLacksFor(step);
	return lacksActionCallRefused(method, action, pageAuthorityPort().delegator(action));
}

/** Returns the definition of the step `method` names, once the page has read actuality's steps. Throws for a step that
 *  actuality doesn't declare, and refuses a declared step the page may not call for the action it lacks, as a call of it is refused. */
export async function callableStep(method: string): Promise<TStepDefinition> {
	const definition = await declaredStep(method);
	if (!definition.callable) throw new RefusedCall(pageLacksRefused(method, definition));
	return definition;
}

/** Whether the page's key proves a delegation of this instance, which a refusal the page states reads as a site's refusal does. */
export const pageProvesDelegation = (): boolean => pageAuthorityPort().provesDelegation();

const pageAuthorityReady = () => pageAuthorityPort().ready();

/** What the page may do here: the key it signs as, the actions it holds, and the delegation that granted each action it was delegated. */
export type TAuthority = { controller?: string; holds: TAction[]; grantedBy: Record<string, TIndividualAddress> };

/** The delegations of each authority the page held, derived once for each, since each action a view shows reads them. */
const heldDelegations = new WeakMap<TPageAuthority, Record<string, TIndividualAddress>>();

/** The delegation of each action the page was delegated, by the action it lists: the first delegation that lists
 *  it whose record this page may read, so an action doesn't offer a way to a record the page would be refused. */
function delegationsOf(authority: TPageAuthority | undefined): Record<string, TIndividualAddress> {
	if (authority === undefined) return {};
	const held = heldDelegations.get(authority);
	if (held !== undefined) return held;
	const delegated: Record<string, TIndividualAddress> = {};
	for (const delegation of authority.delegations) {
		const record = typeof delegation.id === "string" ? authority.records?.[delegation.id] : undefined;
		if (!record || !pageMay(recordReadAction(record))) continue;
		for (const action of delegatedActions(delegation)) delegated[action] ??= { persistedAs: record.persistedAs, id: String(delegation.id) };
	}
	heldDelegations.set(authority, delegated);
	return delegated;
}

/** Whether the page's key holds an action, and the delegation of the action to it, where it holds the action through a
 *  delegation whose record it may read. `delegator` is the key that can delegate an action the page's key doesn't hold. */
export type THolder = { holds: boolean; delegation?: TIndividualAddress; delegator?: string };

/** Who holds `action` here, by what the page holds now: whether this page's key does, and the delegation of the action to it. */
export function holderNow(action: TAction): THolder {
	const delegation = Object.entries(delegationsOf(pageAuthorityPort().held())).find(([listed]) => capabilityAllows(listed, action))?.[1];
	const holds = pageMay(action);
	const delegator = holds ? undefined : pageAuthorityPort().delegator(action);
	return { holds, ...(delegation === undefined ? {} : { delegation }), ...(delegator === undefined ? {} : { delegator }) };
}

/** Who holds `action` here, once the page has read what it holds. */
export async function holderOf(action: TAction): Promise<THolder> {
	await pageAuthorityReady();
	return holderNow(action);
}

/** Calls `listener` each time what the page may do changes: what it holds, and actuality's steps as it reads them. Returns the call that stops it. */
export function onAccessChanged(listener: () => void): () => void {
	const stops = [pageAuthorityPort().changed(listener), onStepsHeld(listener)];
	return () => {
		for (const stop of stops) stop();
	};
}

/**
 * AuthorityController: the per-view handle to what authority stands here. A view that shows who holds an action HOLDS one and calls `read()`, or reads a
 * holder; it never assembles the RPC itself.
 *
 * The page reads what it holds from what was delegated to its key, so a reader is told what they may do even where the page may not read. `readAgain` reads
 * what the view shows again each time that changes, so no view states a holder that another pane of the page has seen change.
 */
export class AuthorityController implements ReactiveController {
	#unfollow: (() => void) | undefined;

	constructor(
		host: ReactiveControllerHost,
		private readonly readAgain: () => void,
	) {
		host.addController(this);
	}

	hostConnected(): void {
		this.#unfollow = onAccessChanged(this.readAgain);
	}

	hostDisconnected(): void {
		this.#unfollow?.();
		this.#unfollow = undefined;
	}

	async read(): Promise<TAuthority> {
		await getAvailableSteps();
		const authority = await pageAuthorityReady();
		return { controller: authority?.controller, holds: pageHolds(), grantedBy: delegationsOf(authority) };
	}

	/** Returns what holds here, or the refusal of its read. */
	readOutcome(): Promise<TCallOutcome<TAuthority>> {
		return outcomeOf(() => this.read());
	}
}
