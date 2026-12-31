/**
 * What a reader's page holds here: its key, named as a did:key, and what was delegated to that key. The page reads its
 * delegations proving the key alone, and signs each call with a delegation that allows what the call requires. The page
 * doesn't send or keep a secret, and a delegation taken from the page doesn't serve whoever took it, since a signature
 * needs the key.
 */
import {
	ActionSchema,
	capabilityAllows,
	delegatedActions,
	delegatorAllowing,
	isUnexpired,
	delegatorsOf,
	lackedAction,
	signedUnder,
	type TAction,
	type TDelegation,
	type TRequirements,
} from "@haibun/core/lib/domains/actions.js";
import { DELEGATIONS_READ_ACTION, provesDelegation, type TDelegationRecord, type TDelegations } from "@haibun/core/lib/domains/authority-types.js";
import type { TProveRequest } from "@haibun/core/lib/transport/ports.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { didKeyOf } from "../derivations/did-key.js";
import type { TInvocationSigner, TKeyStore, TProvedRequest, TSigningKey } from "../ports.js";

/** What a reader's page holds here: its key, named as a did:key, and what was delegated to that key. */
export type TPageAuthority = {
	/** The page's key as a did:key, which a holder's delegation names. */
	controller: string;
	/** What was delegated here to that key, as the documents it presents. */
	delegations: TDelegation[];
	/** The record the deployment keeps of each delegation, by its id, or undefined where the deployment doesn't verify a
	 *  delegation. */
	records: Record<string, TDelegationRecord> | undefined;
	/** What every reader may do here without a delegation, as the deployment declares. */
	withoutDelegation: string[];
};

/** What the page read of its authority: what it holds, its key, and the delegations the embedding page gave it, which the deployment's read doesn't return. */
type TAuthorityRead = { authority: TPageAuthority; key: TSigningKey; given: readonly TDelegation[] };

/** What the page holds of its authority, across its bundles: what it holds once it read its delegations, the read a request waits on, the read under
 *  way, who writes at the page, as that read stated, and the actions its key invokes with its own root (`ownRootActions`). A bundle that signs a request
 *  waits on the read the page started. */
export type TAuthorityHeld = {
	held: ICell<TAuthorityRead | undefined>;
	opening: Promise<TPageAuthority> | undefined;
	reading: Promise<TPageAuthority> | undefined;
	writer: string | undefined;
	ownRoot: () => readonly string[];
};

/** What the page's authority reads and writes: its key store, its invocation signer, and what it holds. */
export type TAuthorityScope = { keys: TKeyStore; invocations: TInvocationSigner; held: TAuthorityHeld };

/** Returns the page's key as it signs. */
async function signingKey(keys: TKeyStore): Promise<TSigningKey> {
	const pair = await keys.keyPair();
	return { ...didKeyOf(pair.publicJwk), sign: ({ data }) => pair.sign(data) };
}

/** Reads what the page holds here: its key, and what `read` returns as delegated to it. `read` is the call of the
 *  deployment's delegation read, which the page signs with `ownRootHeaders`, or undefined where the deployment doesn't verify a
 *  delegation, which leaves the page what doesn't need one. */
export function openPageAuthority({ keys, held }: TAuthorityScope, read: (() => Promise<TDelegations>) | undefined, withoutDelegation: string[]): Promise<TPageAuthority> {
	const reading = (async () => {
		const key = await signingKey(keys);
		const delegated: TDelegations = read === undefined ? { delegations: [] } : await read();
		const given = held.held.get()?.given ?? [];
		const authority: TPageAuthority = { controller: key.controller, delegations: [...given, ...delegated.delegations], records: delegated.records, withoutDelegation };
		held.writer = writerOf(authority);
		held.opening = Promise.resolve(authority);
		held.held.set({ authority, key, given });
		return authority;
	})();
	// A page that holds its authority signs with it while it reads it again, and keeps it where that read fails.
	if (held.held.get() === undefined) held.opening = reading;
	return reading;
}

/** Reads again what the page holds, by the read `open` makes. Reads asked for while one is under way share it, and a read that fails leaves what the page held. */
export function readAuthorityAgain({ held }: TAuthorityScope, open: () => Promise<TPageAuthority>): Promise<TPageAuthority> {
	if (held.reading !== undefined) return held.reading;
	const reading = open().finally(() => {
		held.reading = undefined;
	});
	held.reading = reading;
	return reading;
}

/** Returns what the page holds once the read the page started ends, or undefined where the page didn't start one. A read that
 *  failed fails here, at the call that needs it. */
export const pageAuthorityReady = ({ held }: TAuthorityScope): Promise<TPageAuthority | undefined> => (held.opening === undefined ? Promise.resolve(undefined) : held.opening);

/** Returns the person that the record of the latest delegation to a person names, or the page's key where no record names one. */
const writerOf = ({ controller, delegations, records }: TPageAuthority): string =>
	delegations.flatMap(({ id }) => (typeof id === "string" ? (records?.[id]?.person ?? []) : []))[0] ?? controller;

/** Returns who writes at the page: the person that paired it, or the page's key where no person did, once the read the page started ends. */
// C-DECISION: what a page writes on the device outlasts its pairing, so it names the person where the instance proves one, since one key serves each
// person that pairs this browser. A page whose authority was refused goes on writing as who it was paired by, until it reads its delegations again.
export async function pageWriter({ keys, held }: TAuthorityScope): Promise<string> {
	await held.opening;
	return held.writer ?? (await signingKey(keys)).controller;
}

/** Returns what the page holds, or undefined until it read it. */
export const pageAuthority = ({ held }: TAuthorityScope): TPageAuthority | undefined => held.held.get()?.authority;

/** Calls `listener` each time what the page holds changes: a read of it, a delegation given, and its letting go. Returns the call that stops it. */
export const onAuthorityChanged = ({ held }: TAuthorityScope, listener: () => void): (() => void) => held.held.subscribe(listener);

/** Returns the key the page signs as once it read what it holds, or undefined until then. */
export const pageSigner = ({ held }: TAuthorityScope): TSigningKey | undefined => held.held.get()?.key;

/** Returns each action the page holds: what doesn't need a delegation here, and what its delegations list until they expire. A page that
 *  hasn't read what it holds returns an empty list. */
export function pageHolds(scope: TAuthorityScope): TAction[] {
	const authority = pageAuthority(scope);
	if (authority === undefined) return [];
	const delegated = authority.delegations.filter((delegation) => isUnexpired(delegation, Date.now())).flatMap(delegatedActions);
	return [...new Set([...authority.withoutDelegation.map((action) => ActionSchema.parse(action)), ...delegated])];
}

/** Whether the page holds what `action` requires, as the gate of a call reads it: by what it holds, or as an action its key invokes with its own root. */
export const pageMay = (scope: TAuthorityScope, action: string): boolean => capabilityAllows(pageHolds(scope), action) || scope.held.ownRoot().includes(action);

/** Returns the first action that a call of `step` lacks under each one delegation that allows the step's own action, or undefined where one holds each action the call requires, or where none allows
 *  that action, which `pageMay` states. A call presents one delegation, so what the page holds under several doesn't make a call that none of them allows. */
export function lackedUnderOne(scope: TAuthorityScope, step: TRequirements): TAction | undefined {
	const authority = pageAuthority(scope);
	const allowing = (authority?.delegations ?? []).filter(
		(delegation) => isUnexpired(delegation, Date.now()) && lackedAction(delegatedActions(delegation), { capability: step.capability }) === undefined,
	);
	const lacked = allowing.map((delegation) => lackedAction([...(authority?.withoutDelegation ?? []), ...delegatedActions(delegation)], step));
	return lacked.includes(undefined) ? undefined : lacked[0];
}

/** Whether the page's key proves a delegation of this instance, as a site determines it of a caller: a page that doesn't is
 *  refused without the name of a step, an action or a type, whatever it requests. A page that hasn't read what it holds doesn't. */
export function pageProvesDelegation(scope: TAuthorityScope): boolean {
	const authority = pageAuthority(scope);
	return authority !== undefined && provesDelegation(authority.delegations.flatMap(delegatedActions), authority.withoutDelegation);
}

/** Returns the key that can delegate `action` to the page's key, as the documents of the page's own delegations state it, or undefined where they
 *  state none, as for a page without a delegation. */
export const pageDelegator = (scope: TAuthorityScope, action: string): string | undefined =>
	delegatorAllowing((pageAuthority(scope)?.delegations ?? []).flatMap(delegatorsOf), action);

/** The refusal of a delegation given before the page finished reading its own key and delegations, which it doesn't add. */
export const DELEGATION_BEFORE_READ_REFUSAL = "the page was given a delegation before it finished reading its own key and delegations, so the delegation wasn't added";

/** The refusal of a delegation made out to another key than the page's, which the page can't use. */
export const delegationToOtherKeyRefusal = (controller: unknown, pageKey: string): string =>
	`the delegation is made out to ${String(controller)}, but this page's key is ${pageKey}, so the page can't use it`;

/** Holds a delegation the embedding page gave the page's key, in place of `replacing`, the one it gave before, or beside
 *  what the page holds where `replacing` is undefined. Throws for a delegation to another key, and for a page that hasn't
 *  read what it holds. */
export function holdGiven({ held }: TAuthorityScope, delegation: TDelegation, replacing: TDelegation | undefined): void {
	const current = held.held.get();
	if (current === undefined) throw new Error(DELEGATION_BEFORE_READ_REFUSAL);
	const { authority } = current;
	if (delegation.controller !== authority.controller) throw new Error(delegationToOtherKeyRefusal(delegation.controller, authority.controller));
	const inPlace = (delegations: readonly TDelegation[]): TDelegation[] => [delegation, ...delegations.filter((given) => given !== replacing)];
	const holding = { ...authority, delegations: inPlace(authority.delegations) };
	held.opening = Promise.resolve(holding);
	held.held.set({ ...current, authority: holding, given: inPlace(current.given) });
}

/** Lets go of what the page holds, so it reads it again. The key stays in the key store, and the page keeps who writes at it. */
export function forgetPageAuthority({ held }: TAuthorityScope): void {
	held.opening = undefined;
	held.held.set(undefined);
}

/** Returns the headers that prove `request` as `action`, an action a key invokes with its own root (`ownRootActions`), such as the read
 *  of its delegations or an invite's redemption: an invocation of the key's own root, which the deployment resolves as controlled by
 *  whoever signs it, signed with the page's key, before the page holds a delegation. */
export async function ownRootHeaders({ keys, invocations }: TAuthorityScope, request: TProvedRequest, action: string): Promise<Record<string, string>> {
	return await invocations.headers(request, undefined, action, await signingKey(keys));
}

/** Returns the headers that prove `request` as a call of what `step` requires, signed with the page's key under the one delegation `signedUnder`
 *  finds for the request's address, or undefined where the page doesn't hold one, and the call goes as it is, which
 *  the deployment may allow without a delegation. */
export async function signedHeaders({ held, invocations }: TAuthorityScope, request: TProvedRequest & { step: TRequirements }): Promise<Record<string, string> | undefined> {
	const current = held.held.get();
	if (current === undefined) return undefined;
	const asked = new URL(request.url);
	const target = asked.origin + asked.pathname;
	const { step, ...proved } = request;
	const { delegations, withoutDelegation } = current.authority;
	// X-DECISION: the authority area also runs in the browser extension's worker, which doesn't load the page's root or its
	// clock (`pageClock`, which reads a window), so the time a delegation is read at is the runtime's own `Date.now()`.
	const under = signedUnder(delegations, step, target, Date.now(), withoutDelegation);
	return under === undefined ? undefined : await invocations.headers(proved, under.delegation, under.invoked, current.key);
}

/** Returns the headers of a GET of the absolute address `url` as `action`: signed under a delegation that allows `action`
 *  where the page holds one, once the page read what it holds, and empty otherwise, which the deployment may allow without
 *  a delegation. */
export async function readingHeaders(scope: TAuthorityScope, url: string, action: string): Promise<Record<string, string>> {
	await pageAuthorityReady(scope);
	const signed = await signedHeaders(scope, { url, method: "GET", headers: { host: new URL(url).host }, step: { capability: ActionSchema.parse(action) } });
	return signed === undefined ? {} : signed;
}

/**
 * Returns how a call that requires `required` is proven, where `required` is undefined for a call whose step the page doesn't
 * hold. An action of `ownRoot`, such as the read of the page's delegations, proves the key alone. Any other call waits for the
 * page's authority, and is signed under one delegation that allows what it requires. A call for which the page doesn't hold a delegation
 * carries its headers as they are, and the deployment may allow it without one.
 */
export function callProof(scope: TAuthorityScope, required: TRequirements | undefined, ownRoot: readonly string[]): TProveRequest {
	return async (request) => {
		if (required === undefined) return request.headers;
		const { capability } = required;
		if (capability === DELEGATIONS_READ_ACTION) return await ownRootHeaders(scope, request, capability);
		await pageAuthorityReady(scope);
		const signed = await signedHeaders(scope, { ...request, step: required });
		if (signed !== undefined) return signed;
		return ownRoot.includes(capability) ? await ownRootHeaders(scope, request, capability) : request.headers;
	};
}
