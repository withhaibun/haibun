import type { TAction, TRequirements } from "@haibun/core/lib/domains/actions.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import type { ReactiveControllerHost } from "lit";
import { lacksActionCallRefused, RefusedCall } from "@haibun/core/lib/rpc-wire.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { capabilityAllows, delegatedActions, delegatorKeyOf, recordReadAction, ZCAP_ROOT_PREFIX } from "@haibun/core/lib/domains/actions.js";
import { HOLDER_SAID } from "../../domains/guide.js";
import { pageOrigin } from "./route-controller.js";
import { conduit } from "./conduit-controller.js";
import { deploymentAllowedWithoutDelegation, deploymentPrincipal, deploymentVerifiesDelegations, pageIsServed } from "./hydration-controller.js";
import { declaredStep, getAvailableSteps, onStepsHeld, StepsChangedController } from "./registry-controller.js";
import { DELEGATIONS_READ_METHOD, DelegationsSchema } from "@haibun/core/lib/domains/authority-types.js";
import { lackedOf } from "../domains/page-calls.js";
import { readerTitles } from "../derivations/reader-titles.js";
import { identityOf, type TIdentity } from "../derivations/identity.js";
import { reads } from "../domains/links.js";
import { pageAuthorityPort, pageClock } from "../root.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import type { TPageAuthority } from "../authority/pipelines/page-authority.js";

/** Whether the page holds what `action` requires. */
export const pageMay = (action: string): boolean => pageAuthorityPort().may(action);

/** Whether the page may read a record of `type` at each level the type is recorded at. */
export const pageReadsEvery = (type: ConcernType): boolean => type.declared.accessLevels.every((accessLevel) => pageMay(recordReadAction({ accessLevel })));

/** Whether the page may read a record of `type` at one of the levels the type is recorded at. */
export const pageReadsSome = (type: ConcernType): boolean => type.declared.accessLevels.some((accessLevel) => pageMay(recordReadAction({ accessLevel })));

/** The did:key of the key this page signs with, or undefined until the page read what it holds. */
export const pageKey = (): string | undefined => pageAuthorityPort().held()?.controller;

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

/** Reads again what the page holds. Returns the refusal of a read that fails, which leaves what the page held. */
export const readAuthorityAgain = (): Promise<TCallOutcome<void>> =>
	outcomeOf(async () => {
		await pageAuthorityPort().readAgain(readAuthority);
	});

/** Returns the first action the page lacks of those a call of `step` requires, or undefined where it lacks none: the page's one reading of whether it may call a step. */
export const pageLacks = (step: TRequirements): TAction | undefined => lackedOf(pageAuthorityPort(), step);

/** Whether the page hasn't read what it holds, so it can't state that it lacks an action. */
export const authorityUnread = (): boolean => pageAuthorityPort().held() === undefined;

/** Returns the definition of the step `method` names, once the page has read actuality's steps. Throws for a step that actuality doesn't declare, and refuses a declared
 *  step the page may not call as the site refuses a call of it: the action it lacks, its request as the remedy, and the key that can delegate it, where one is stated. */
export async function callableStep(method: string): Promise<TStepDefinition> {
	const definition = await declaredStep(method);
	const lacks = pageLacks(definition);
	if (lacks !== undefined) throw new RefusedCall(lacksActionCallRefused(method, lacks, pageAuthorityPort().delegator(lacks)));
	return definition;
}

/** Whether the page's key proves a delegation of this instance, which a refusal the page states reads as a site's refusal does. */
export const pageProvesDelegation = (): boolean => pageAuthorityPort().provesDelegation();

/** Calls `listener` each time the reader's authority changes. Returns the call that stops it. */
export const onReaderAuthorityChanged = (listener: () => void): (() => void) => pageAuthorityPort().changed(listener);

const pageAuthorityReady = () => pageAuthorityPort().ready();

/** Returns who the instance takes this page for now, or undefined where the page hasn't read what it holds, as a page that carries a record of actuality doesn't, or where no instance served the page. */
export function identityNow(): TIdentity | undefined {
	const authority = pageAuthorityPort().held();
	return authority === undefined || !pageIsServed() ? undefined : identityOf(authority, deploymentVerifiesDelegations(), pageClock().now());
}

/** Returns the names a reader knows keys by, each by its key: this instance's own, the one it writes its records under and the one that signed what the page holds from the root over this site, the person the page is signed in as, and the
 *  page's own. */
function knownKeys(): ReadonlyMap<string, string> {
	const held = pageAuthorityPort().held();
	const root = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(pageOrigin())}`;
	const issuers = (held?.delegations ?? []).filter(({ parentCapability }) => parentCapability === root).map(delegatorKeyOf);
	const known = [
		...[deploymentPrincipal(), ...issuers].map((key) => [key, HOLDER_SAID.instance] as const),
		[identityNow()?.person, HOLDER_SAID.you] as const,
		[held?.controller, HOLDER_SAID.browser] as const,
	];
	return new Map(known.flatMap(([key, name]) => (key === undefined ? [] : [[key, name] as const])));
}

/** Returns the titles that the page's reader knows records by (`readerTitles`), by the keys the page knows now. */
export const titlesForReader = (): ReturnType<typeof readerTitles> => readerTitles(knownKeys);

/** What the page may do here: who it is taken for, the key it signs as, the actions it holds, and the delegation that granted each action it was delegated. */
export type TAuthority = { identity?: TIdentity; controller?: string; holds: TAction[]; grantedBy: Record<string, TIndividualAddress> };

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

/**
 * AuthorityController: the per-view handle to what authority stands here. A view that shows who holds an action HOLDS one and calls `read()`, or reads a
 * holder; it never assembles the RPC itself.
 *
 * The page reads what it holds from what was delegated to its key, so a reader is told what they may do even where the page may not read. `readAgain` reads
 * what the view shows again each time that changes, so no view states a holder that another pane of the page has seen change.
 */
export class AuthorityController {
	constructor(host: ReactiveControllerHost, readAgain: () => void) {
		new StepsChangedController(host, readAgain, onStepsHeld);
	}

	async read(): Promise<TAuthority> {
		await getAvailableSteps();
		const authority = await pageAuthorityReady();
		return { identity: identityNow(), controller: authority?.controller, holds: pageHolds(), grantedBy: delegationsOf(authority) };
	}

	/** Returns what holds here, or the refusal of its read. */
	readOutcome(): Promise<TCallOutcome<TAuthority>> {
		return outcomeOf(() => this.read());
	}
}
