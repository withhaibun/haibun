/**
 * The party a call acts as. Each operation with a private key takes the party's source and reads the party here as it signs, so a caller that names a party
 * can't sign as it (the confused-deputy problem, which ZCAP-LD's object capabilities avoid, https://w3c-ccg.github.io/zcap-spec/).
 *
 * The party comes from what this process verified. Either the call acts as the party: its caller proved the party's own
 * key, a statement of actuality acting as itself names the party, or a ZCAP-LD chain that the registered verifier verifies allows the caller
 * the action over it. Or a stored record names the party in a field that its type marks `signsAs`, which a store lets only a call that acts as the party change, for a signature made later with
 * no caller, as a ticker's tick or an unrestricted route makes one.
 *
 * It is read again at each use and no result is kept, so a delegation revoked or a record removed between two signatures refuses the second. Each use reads the call that it runs in:
 * - A nested step (`nestedOf`) is its caller's, and acts as the parties that its caller does.
 * - A model's turn (`runAttributedTo`) is its agent's, and acts as no party that didn't delegate to that agent, whoever asked it.
 * - Work resumed in an earlier call (`resumingCall`) is that call's, whose delegation must hold still.
 * - Another's text that this instance runs, such as a saved line, acts as a party only under a delegation of the action. Its requests to other hosts are signed as the party that a `signing as` around the text names.
 * - A granted change request's call (`runInvoked`) is this instance's own identity's for the actions it was granted, and otherwise its caller's. It isn't this instance's own work.
 * - Work left for later (`startedCall`), such as a ticker's tick, is its starter's, with all that limits the starter: a caller's under the delegation the caller proved, an agent's as the agent's turn
 *   is, and this instance's own otherwise, whatever actions it needs.
 *
 * Which record names the party is the choice of the code that signs. A step reads its arguments from its caller, who could so choose the record and with it the signer, so a step of a caller from outside
 * actuality, of a model's turn or of a narrowed statement takes its party from its call alone. A record gives one to work of this instance: a tick, a hook, a route that signs what the record itself
 * states, and a feature's own step.
 */
import type * as z from "zod";
import type { TWorld } from "../actuality/domains/world.js";
import { CausedRefusal, PROVE_KEY, requestRemedy } from "../transport/domains/rpc-wire.js";
import { AUTHORITY_CAPABILITIES, capabilityAllows } from "./actions.js";
import type { TDelegatedBy, TPartyAction } from "./authority-types.js";
import {
	attributedAgentOf,
	callInForce,
	inCall,
	isAnothersText,
	isOwnStatement,
	isOwnWork,
	isServedHere,
	qualifiedBy,
	runInCall,
	runReadingAsTheInstance,
	type TCallContext,
} from "./capability-context.js";
import { signerFieldsOf } from "./domain-topology.js";
import { persistedDomainOf } from "./domains.js";
import { activeSitePrincipal } from "./host-id.js";
import { PRINCIPAL_LABEL } from "./record-labels.js";
import { REFUSAL_CAUSE } from "./refusal-terms.js";
import { AccessQuery } from "./resources.js";
import { getAuthority, heldAuthority } from "./session-authority.js";
import type { TMarkedRecordType } from "../steps/domains/quad-types.js";

/** The address of a record's field that names a party. The record is read from the store, and never taken from a caller, and its type is one that the engine or the type's own steps alone write. */
export type TPartyStated = { readonly of: TMarkedRecordType<z.ZodType>; readonly id: string; readonly field: string };
/** What a party is taken from: its DID, for an action that it may have delegated, or a stored record. Without the action, a delegation gives nobody the party: the call is the party's own, or this
 *  instance's own act. */
export type TPartySource = TPartyAction | TPartyStated;
/** What reading a party needs of the world. */
export type TPartyWorld = Pick<TWorld, "runtime" | "domains" | "shared">;

/** The person whose key's delegation `call` rests on, where its chain rests on one. */
const personOf = ({ restsOn }: TCallContext): string | undefined => (restsOn !== undefined && "person" in restsOn ? restsOn.person : undefined);

/** Whether `call` signs a request of another's text, not a model's, that this instance runs within a `signing as` that names `did`. */
const isSignedAround = (call: TCallContext | undefined, { did, action }: TPartyAction): boolean =>
	call?.outside !== true &&
	call?.anothersText === true &&
	attributedAgentOf(call) === undefined &&
	call.qualified?.signingAs === did &&
	action === AUTHORITY_CAPABILITIES.signRequest;

/** The principal that a delegation to the agent of `call` names, or undefined where no verifier is registered, which then reads no delegation, or where the call isn't attributed to an agent. */
async function agentPrincipalOf({ runtime }: Pick<TPartyWorld, "runtime">, call: TCallContext | undefined): Promise<string | undefined> {
	const agent = attributedAgentOf(call);
	return agent === undefined ? undefined : await getAuthority(runtime)?.agentPrincipal(agent);
}

/** The keys that a party delegates to for `call` to act as it. A feature's statement acts as this instance's own identity, and this instance's other work names none. A call attributed to an agent acts under a delegation that names the agent's principal alone, since the agent's
 *  text names the party. Any other acts under one to the key it proved, the person that key's delegation rests on, or the component whose delegation it is. */
async function delegatesOf({ runtime }: TPartyWorld, call: TCallContext | undefined): Promise<string[]> {
	if (isOwnStatement(call)) return [activeSitePrincipal({ runtime })];
	if (attributedAgentOf(call) !== undefined) return [await agentPrincipalOf({ runtime }, call)].filter((key) => key !== undefined);
	return call === undefined ? [] : [...new Set([call.principal, personOf(call), call.restsOn?.controllers.at(-1)].filter((key) => key !== undefined))];
}

/** The refusal of a party that an agent creates where no verifier is registered. */
export const agentWithoutPrincipalRefusal = (agent: string): string =>
	`no verifier of delegations is registered, so the agent ${agent} has no principal to control the party that it creates. Load the stepper that verifies delegations`;

/** Returns who controls a party that the call in progress creates: the principal of the agent the call is attributed to, the person whose key's delegation it rests on, or the key it proved. Returns undefined where this
 *  instance creates the party, and controls it as it does its own. Throws for a caller from outside that proved no key, since nobody could act as the party then, and for an agent where no verifier is registered. */
export async function creatorInCall(world: Pick<TPartyWorld, "runtime">): Promise<string | undefined> {
	const call = inCall();
	const agent = attributedAgentOf(call);
	if (agent !== undefined) {
		const principal = await agentPrincipalOf(world, call);
		if (principal === undefined) throw new Error(agentWithoutPrincipalRefusal(agent));
		return principal;
	}
	const creator = call && (personOf(call) ?? call.principal);
	if (creator === undefined && call?.outside === true)
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.unproven },
			PROVE_KEY,
			"this call didn't prove a key, so nobody could act as the party that it creates. Sign the call with a key",
		);
	return creator;
}

/** Whether `call` rests on a delegation of its own: a caller's, which its proof verified, or a model's turn's, which names the turn's key and descends from its asker's. A turn without one runs in its
 *  asker's call, whose delegation doesn't name the agent. */
const isDelegated = (call: TCallContext): boolean =>
	call.restsOn !== undefined && (attributedAgentOf(call) === undefined || (call.delegation !== undefined && call.delegation.id !== call.restsOn.delegation.id));

/** Whether `call` holds `action` over `did` by a chain from a root that the party controls. This instance's own identity controls each address that the instance serves, such as the actor of a group it
 *  hosts, which its root over the origin covers. */
// C-DECISION: a chain confined to one audience covers the address of that audience alone, as a group member's does, and no other party.
const holdsOver = ({ runtime }: TPartyWorld, { restsOn, readScope, held }: TCallContext, did: string, action: string): boolean =>
	restsOn?.controllers[0] === (isServedHere(did) ? activeSitePrincipal({ runtime }) : did) && [undefined, did].includes(readScope?.audience) && capabilityAllows(held, action);

/** Returns true where `call` acts as the party `did` for `action` now, or what the party's controller does for it to, where a verifier states it. The verifier reads who controls the party from its
 *  standing root, for every action: a feature acts as a party that never had one, that this instance controls, or whose controller delegated the action to this instance, and nobody acts as one whose root is revoked. */
async function actsAs(world: TPartyWorld, call: TCallContext | undefined, { did, action }: TPartyAction): Promise<TDelegatedBy | undefined> {
	const { runtime } = world;
	// A turn's own delegation is one of those its call rests on.
	const { restsOn, delegation } = { ...call };
	const rests = restsOn && { ...restsOn, capabilities: [...restsOn.capabilities, ...(delegation === undefined ? [] : [delegation.id])] };
	if (rests !== undefined && (await heldAuthority(runtime, `acting as ${did}`).lapsed(rests)) !== undefined) return undefined;
	// C-DECISION: the quorum approved the exact call of a granted change request, so that call acts as this instance's own identity for the actions it was granted, whoever carries it out, as far as a statement within it holds them. A turn that it
	// opens states no grant (`attributedCall`), and the saved lines that it runs act as the instance under none, since their writer stated them.
	const signedAround = isSignedAround(call, { did, action });
	const isInstance = did === activeSitePrincipal({ runtime });
	const isGranted = call?.anothersText !== true && call?.invokedBy?.actions.some((granted) => granted === action && capabilityAllows(call.held, granted)) === true;
	if (isInstance && (signedAround || isGranted)) return true;
	// The call acts as itself where the text is its own. Another's text, a model's or a saved line's, acts as a party only under a delegation of the action.
	if (!isAnothersText(call) && (call?.principal === did || (isOwnWork(call) && isInstance))) return true;
	if (action !== undefined && call !== undefined && isDelegated(call) && holdsOver(world, call, did, action)) return true;
	const stated = signedAround || isOwnStatement(call);
	if (action === undefined && !stated) return undefined;
	const delegated = await getAuthority(runtime)?.delegatedBy({ did, action }, signedAround ? [activeSitePrincipal({ runtime })] : await delegatesOf(world, call));
	// Without a verifier no caller proves a key, so each party is the feature's own.
	return delegated === true || (stated && (delegated === undefined || delegated.unrooted === true)) ? true : delegated;
}

/** Whether somebody acts as the party `did` now: the controller of its one standing root, or this instance where no root over it was ever recorded. */
async function isSomebodys({ runtime }: TPartyWorld, did: string): Promise<boolean> {
	const held = await getAuthority(runtime)?.delegatedBy({ did }, []);
	return held === undefined || held === true || held.unrooted === true || held.controlledBy !== undefined;
}

/** Returns the DID that the record at `stated` names now, or undefined where the store doesn't hold it, or its type doesn't mark the field `signsAs`. */
async function statedIn({ domains, shared }: TPartyWorld, { of, id, field }: TPartyStated): Promise<string | undefined> {
	const domain = persistedDomainOf(domains, of.label);
	if (domain === undefined || signerFieldsOf(domain.topology)?.[field] !== true) return undefined;
	// The instance reads who signs, whatever the caller of an unrestricted route may read of the record.
	const record = await runReadingAsTheInstance(() => shared.getStore().readRecord(of, id, AccessQuery.all));
	const did = (record as Record<string, unknown> | undefined)?.[field];
	return typeof did === "string" ? did : undefined;
}

/** Returns the DID of the party that the record at `stated` names now, where somebody acts as it. Throws where the store holds no such record, or where nobody acts as the party. A call that checks what the
 *  record's party signs reads it here, and signs nothing by it. */
export async function partyStated(world: TPartyWorld, { of, id, field }: TPartyStated): Promise<string> {
	const did = await statedIn(world, { of, id, field });
	if (did !== undefined && (await isSomebodys(world, did))) return did;
	throw unstatedParty(
		{ of, id, field },
		did === undefined ? undefined : `the ${field} of the ${of.label} "${id}" names a party whose root is revoked or isn't the only one, so nobody acts as it and nothing is signed`,
	);
}

/** The refusal of a record that gives no party to act as, for the reason `why`, or since the call may take none from it. */
const unstatedParty = ({ of, id, field }: TPartyStated, why?: string): CausedRefusal =>
	new CausedRefusal(
		{ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: of.label, id } },
		PROVE_KEY,
		why ?? `the store holds no ${of.label} "${id}" whose ${field}, written by its own steps, names a party that this call may sign as, so nothing is signed`,
	);

/** Returns the DID of the party that `source` gives the call in progress, for one use of its key or for a record that names it as the signer of later signatures. Throws the refusal of a call to
 *  which it gives none. The refusal is the same for a party whose key this instance holds, one whose key it doesn't, and one that doesn't exist, so it says nothing about which keys are held. */
export async function actingParty(world: TPartyWorld, source: TPartySource): Promise<string> {
	const call = inCall();
	if ("of" in source) {
		if (call?.step !== undefined && !isOwnWork(call)) throw unstatedParty(source);
		return await partyStated(world, source);
	}
	const { did, action } = source;
	const held = await actsAs(world, call, source);
	if (held === true) return did;
	const [caller] = await delegatesOf(world, call);
	// A caller from outside isn't told that the party has a controller, since the refusal would then say which parties exist.
	const controlledBy = isOwnStatement(call) ? held?.controlledBy : undefined;
	if (caller === undefined && call?.outside === true)
		throw new CausedRefusal(
			{ cause: REFUSAL_CAUSE.unproven },
			PROVE_KEY,
			`this call didn't prove a key, so nothing is signed as ${did}. Sign the call with the key of ${did}${action === undefined ? "" : `, or with one that ${did} delegated ${action} to`}`,
		);
	const agent = attributedAgentOf(call);
	const who = (agent !== undefined && !isOwnStatement(call) ? `the agent ${agent}` : caller) ?? "this work, which isn't a statement of this instance acting as itself,";
	const by = held === undefined ? "" : ` with the step "${held.delegatingStep}"`;
	const remedied =
		action === undefined ? `Only ${did} itself signs this` : `${controlledBy ?? `Whoever controls ${did}`} can delegate ${action} over ${did} to ${caller ?? "a key"}${by}`;
	throw new CausedRefusal(
		{
			cause: REFUSAL_CAUSE.unheld,
			ref: { persistedAs: PRINCIPAL_LABEL, id: did },
			...(caller === undefined ? {} : { holder: caller }),
			acting: { ...(action === undefined ? {} : { action }), ...(controlledBy === undefined ? {} : { controlledBy }) },
		},
		action === undefined ? PROVE_KEY : requestRemedy(action),
		`${who} doesn't act for ${did}, so nothing is signed as ${did}. ${remedied}`,
	);
}

/** Returns the action that the step in progress requires, which code that acts as a party for the step's caller states, or undefined where no step that requires one is in progress. */
export const stepAction = (): string | undefined => inCall()?.step?.action;

/** Runs `within` with each request it sends to another host signed with the held key of the party that `source` gives the call in progress. It selects among the keys this process holds, and
 *  doesn't add one, so it grants no authority the process doesn't hold. */
export async function runSigningAs<T>(world: TPartyWorld, source: TPartySource, within: () => Promise<T>): Promise<T> {
	const signer = await actingParty(world, source);
	return await runInCall(qualifiedBy(callInForce(), { signingAs: signer }), within);
}
