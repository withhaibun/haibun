import { VERDICT } from "./protocol.js";
import * as z from "zod";
import { AccessLevelSchema, PRINCIPAL_LABEL } from "./resources.js";
import { ActionSchema, DelegatorSchema } from "./actions.js";
import type { TRpcRefusal } from "../transport/domains/rpc-wire.js";
import type { TCallContext, TRequestFor } from "./capability-context.js";
import { HOLDER_KIND, type TOpeningCaveat, type TUseLimits } from "./caveats.js";
import { REFUSAL_CAUSE } from "./refusal.js";
import { REMEDY, type TCausedRefusal } from "./refusal-terms.js";
import type { TNamedRecord } from "./readable.js";

/**
 * This module declares only the framework's model of authority. A step declares the action it requires, a caller
 * presents evidence of authority, and a verifier determines whether the evidence allows the call. A consumer registers
 * its authorization specification and the verifier that reads it.
 *
 * This module doesn't name a specification, because naming one would select it for every consumer. It declares the
 * shape of a verification.
 */

/**
 * The evidence a caller presents to act with authority it holds. In this process the evidence is the document that
 * carries the authority. `action` is the one action the caller invokes under it, and is undefined where the caller
 * doesn't name one. A document presented without an action is checked for every action it allows. The document names its
 * controller, and `presenter` states who presents it: the root, or the key a caller proved. A verifier refuses a document where the presenter doesn't
 * prove it is the document's controller, since a document anyone can copy doesn't show who holds it. Over HTTP the
 * request is the presentation. It names the action and its target, and carries the proof that the caller may invoke that
 * action. The verifier registered for the evidence's specification reads it, and the framework doesn't read inside it.
 */
export type TAuthorityEvidence =
	/** `readsLimits` states that whoever asks gives the verdict's limits to the gate. A chain that limits its use is refused without it (`unreadLimitsRefusal`). */
	| { kind: "document"; document: Record<string, unknown>; action?: string; target: string; presenter: TActingFor; readsLimits?: true }
	| { kind: "request"; method: string; url: string; headers: Record<string, string | undefined>; body?: string }
	| { kind: typeof OPENING_REQUEST; method: string; url: string; headers: Record<string, string | undefined> }
	| { kind: typeof STORED_REQUEST; request: TSignedRequest };

/** The kind of evidence that is a request whose body hasn't been read. The verifier checks its signature and its chain, which must reach
 *  the instance's root, and neither checks the body's digest nor takes the request's use: both wait for the whole request. */
export const OPENING_REQUEST = "opening";

/** The kind of evidence that is a signed request an attestation stores. The verifier checks its signature, the components the signature
 *  covers, its body's digest, its chain, the chain's revocation and expiry as of the check, and the holder its chain states. It doesn't
 *  check the signature's time window or the replay table, which hold for a request as it arrives. */
export const STORED_REQUEST = "stored";

/** A signed request as the request-verification boundary verified it: its method, the address its proof covers, its headers and its body,
 *  which a request such as a GET doesn't carry. An attestation stores it as its proof, and a quorum's count verifies it again. */
export const SignedRequestSchema = z.object({ method: z.string().min(1), url: z.string().min(1), headers: z.record(z.string(), z.string()), body: z.string().optional() }).strict();
export type TSignedRequest = z.infer<typeof SignedRequestSchema>;

/** How a deployment records a delegation: the record's type and its access level, and the person whose passkey paired the key the delegation
 *  names, where that proof holds now. A view opens the record only for a reader who may read that level. */
const DelegationRecordSchema = z.object({ persistedAs: z.string(), accessLevel: AccessLevelSchema, person: z.string().optional() });
export type TDelegationRecord = z.infer<typeof DelegationRecordSchema>;

/**
 * The delegations to a key. `delegations` holds the signed documents the key presents, in the specification's form.
 * `records` maps each document's `id` to the record the deployment keeps of it, so a holder can open the record of a
 * delegation it acts under where it may read that record.
 */
export const DelegationsSchema = z.object({ delegations: z.array(z.record(z.string(), z.unknown())), records: z.record(z.string(), DelegationRecordSchema).optional() });
export type TDelegations = z.infer<typeof DelegationsSchema>;

/** A key's own root, which a step admits in place of a chain from the instance's root, and the reason it admits it. ZCAP-LD leaves
 *  the roots a verifier accepts to the verifier, so each root beyond the instance's is declared with its reason. */
export const OwnRootSchema = z.object({ because: z.string().min(1) });
export type TOwnRoot = z.infer<typeof OwnRootSchema>;

/**
 * A component of a stepper that runs calls a protocol of its own proves, such as an inbox that verifies an activity's HTTP Signature
 * before it runs the step the activity names. The instance records a delegation to each component, and the component's calls run
 * under the verdict on that delegation, so what a component does rests on a chain that can be read, revoked, and expires. The delegation
 * targets `componentTargetPath`, narrowed from the origin's root as ZCAP-LD attenuates a target. `allows` names the steps of its stepper
 * that the component calls, and the delegation allows the actions each requires, or it names the actions the component holds where it
 * calls a store in place of a step. Its `reads` names each type the component reads, whose confidential records its calls read, and no other's.
 * The target names those types under the component's own path, so the component's root names the component and the target narrows what
 * it reads without a caveat of another kind. `because` states why the instance delegates to the component, which the delegation's record
 * and grants.json hold.
 */
export const ComponentDelegationSchema = z
	.object({
		component: z.string().regex(/^[a-z][a-z0-9-]*$/, "a component's name is lower-case words joined by hyphens"),
		allows: z.union([
			z.object({ steps: z.array(z.string().min(1)).min(1), reads: z.array(z.string().min(1)) }).strict(),
			z.object({ actions: z.array(z.string().min(1)).min(1), reads: z.array(z.string().min(1)).min(1) }).strict(),
		]),
		because: z.string().min(1),
	})
	.strict();
export type TComponentDelegation = z.infer<typeof ComponentDelegationSchema>;

/** The first segment of the target of each component's delegation, under each origin. The server serves routes outside it, so the
 *  audience scope a route registers names a target outside every component's. */
export const COMPONENTS_PATH = "/components";
/** Returns the path under the origin that names `component`, which its root targets. */
export const componentPath = (component: string): string => `${COMPONENTS_PATH}/${component}`;
/** The segment under a component's path that names the types a component reads. */
export const COMPONENT_READS_SEGMENT = "reads";
// C-DECISION: a component names every type it reads, one that calls steps as one that calls a store does, and an empty list reads no confidential
// record. A delegation names several types as one path segment, sorted and joined by commas, so a target states them without a caveat of
// another kind, and a declaration's order doesn't change the target.
/** Returns the path under the origin that the delegation to a component targets: the types it reads under its own path, in one order whatever
 *  order its declaration states them in, or its own path where it reads none. */
export const componentTargetPath = ({ component, reads }: Pick<TComponentGrant, "component" | "reads">): string =>
	reads.length === 0 ? componentPath(component) : `${componentPath(component)}/${COMPONENT_READS_SEGMENT}/${[...new Set(reads)].sort().map(encodeURIComponent).join(",")}`;
/** Returns whether `path` is under COMPONENTS_PATH in any letter case, which a route and an audience scope stay outside. */
export const isUnderComponents = (path: string): boolean => {
	const lower = path.toLowerCase();
	return lower === COMPONENTS_PATH || lower.startsWith(`${COMPONENTS_PATH}/`);
};

/** A step a component calls: its method, and the actions a call of it holds, which are the step's required action, the read at its
 *  `readsRecordsAt` level and the write action of each level at which its contract writes. */
export type TComponentStep = { method: string; allowedAction: readonly string[] };

/** A component's delegation as the instance resolves it: the stepper that declares it, its reason, the steps it calls, the actions
 *  its delegation allows, which are the actions of every step it calls or the actions it states, and the types it reads. */
export type TComponentGrant = { component: string; stepper: string; steps: readonly TComponentStep[]; allowedAction: readonly string[]; reads: readonly string[]; because: string };

/** A step a component calls, acting as `principal`: the party its protocol proved, such as an activity's signer, or undefined where its
 *  protocol doesn't prove a party. */
export type TComponentStepCall = { method: string; principal: string | undefined };

/** Whether a component holds its delegation: the delegation it presents and its chain's earliest expiry, or why it doesn't hold one. */
export type TComponentHold = { held: true; delegation: string; expires: string } | { held: false; refused: string };

/** The RPC method a key calls to read the delegations to it. It is the `delegationsTo` step of core's AuthorityStepper.
 *  The step returns the delegations to the key that signs the call. */
export const DELEGATIONS_READ_METHOD = "AuthorityStepper-delegationsTo";

/**
 * The action the delegation read requires. A key holds it by invoking its own root. A verifier resolves that root as
 * controlled by the signing key. The key doesn't hold another action under that root, since the invocation proves only
 * the key.
 */
export const DELEGATIONS_READ_ACTION = ActionSchema.parse("Authority:readOwnDelegations");

/** The parameter of a pairing page's fragment that names the actions the pairing requests, comma-separated. A pairing requests the actions the
 *  page that links it uses, and never every action. */
export const PAIR_ACTIONS_PARAM = "actions";

/** Whether a key that holds `held` proves a delegation of this instance: it holds an action beyond what every caller holds here
 *  without a delegation, `withoutDelegation`, and the read of its own delegations, which a key holds without being delegated
 *  anything. A refusal names a step and its action only to a key that proves a delegation. */
export function provesDelegation(held: readonly string[], withoutDelegation: readonly string[]): boolean {
	const everyCaller = new Set<string>([...withoutDelegation, DELEGATIONS_READ_ACTION]);
	return held.some((action) => !everyCaller.has(action));
}

/**
 * The capabilities on which a verified proof rests. `capabilities` lists the capabilities of its chain from the root
 * down. `expires` is the earliest expiry among them. `delegation` names the record of the delegation the proof presents,
 * the last of its chain, by the type the deployment records it as and its id, and `invocationTarget` the target that delegation states. `holder` is the kind of agent that holds the chain,
 * as `chainHolder` reads it from its delegations: a person's states the person, the did:key of the passkey, the record of the assertion
 * that proved it, and `perCall`, whether the request carried an assertion of its own whose challenge binds the whole signed request, which a
 * quorum attestation and a change request's grant require; a software agent's states why a person its chain states isn't proven now, where it states one. `controllers` lists
 * the controller of each capability of `capabilities`, in its order, so the key the root delegated to, which delegated the rest of the
 * chain, is its second. `delegators` lists each key that delegated a capability of the chain, the nearest the holder first, with the actions
 * it may delegate, as the documents the holder presented state them (`delegatorsOf`). A call held open ends once one of these capabilities is
 * revoked or expires.
 */
export const RestsOnChainSchema = z.object({
	capabilities: z.array(z.string()),
	controllers: z.array(z.string()),
	delegators: z.array(DelegatorSchema),
	expires: z.string().optional(),
	invocationTarget: z.string().optional(),
	delegation: z.object({ label: z.string(), id: z.string() }),
});
export const RestsOnSchema = z.discriminatedUnion("holder", [
	RestsOnChainSchema.extend({ holder: z.literal(HOLDER_KIND.agent), unproven: z.string().optional() }),
	RestsOnChainSchema.extend({ holder: z.literal(HOLDER_KIND.person), person: z.string(), provenBy: z.string(), perCall: z.boolean() }),
]);
export type TRestsOn = z.infer<typeof RestsOnSchema>;
/** The chain a held call watches: its capabilities and its earliest expiry. */
export type TChain = Pick<TRestsOn, "capabilities" | "expires">;

/** A verifier's verdict. An `ok` verdict states the principal that proved the evidence, the actions the chain allows, which it always states, the action an
 *  invocation invoked, and `restsOn`. A verifier states `invocationTarget` when the chain's capability has a narrower target than its
 *  root, as ZCAP-LD attenuates a target by its path. `SessionAuthority` states `audience` where that target is the audience a registered
 *  scope names, such as a group, and its holder then reads that audience's confidential records only. It states `records` where that target is under
 *  the path the instance serves its records at: the one record whose address the target is, which its holder reads at confidential with the records it owns, and no other confidential record. A target
 *  narrowed to another path states neither. A verifier states `caveats` where the chain's capabilities state them, each of which narrows what a step
 *  opens (review C2); a verdict without them isn't attenuated. It states `limits` where they limit a use to the steps or the whole they name. A verdict that isn't `ok` states why the verifier refused the evidence. */
export type TVerdict =
	| {
			ok: true;
			principal?: string;
			allowedAction: string[];
			invoked?: string;
			restsOn?: TRestsOn;
			invocationTarget?: string;
			audience?: string;
			records?: readonly TNamedRecord[];
			caveats?: TOpeningCaveat[];
			limits?: TUseLimits;
	  }
	| { ok: false; error: string }
	/** Evidence refused for a cause the verifier states as data, with the remedy the presenter takes. */
	| ({ ok: false; error: string } & TCausedRefusal);

/** Returns the audience that a registered scope names for the capability target `target`, or undefined where the scope doesn't name it. */
export type TAudienceScope = (target: string) => string | undefined;

/** A party to act as: its DID, and the action of the step that acts as it, where the asker states one. */
export type TPartyAction = { readonly did: string; readonly action?: string | undefined };
/** Whether a party delegated an action: true, or the line of the step by which its controller delegates it, which a refusal states, and that controller where the party has a standing root. `unrooted` states
 *  that no root over the party was ever recorded or revoked, so a feature of this instance acts as it. A party whose root is revoked has neither, and nobody acts as it. */
export type TDelegatedBy = true | { readonly delegatingStep: string; readonly controlledBy?: string; readonly unrooted?: true };

/**
 * Verifies whether evidence supports what it claims, and returns what it supports. A request's verdict lists every action
 * the presented delegation allows, and the action the request invokes among them. `delegationsTo` returns what this
 * deployment delegated to a key and hasn't revoked, apart from the delegations that `beside` names, which the caller already read. The framework calls it only for the key a call proved it holds. A
 * consumer registers one verifier for the specification its deployment uses. The framework doesn't hold a signing key
 * and doesn't read a proof.
 */
export interface IAuthorityVerifier {
	verify(evidence: TAuthorityEvidence): Promise<TVerdict>;
	delegationsTo(controller: string, beside?: readonly string[]): Promise<TDelegations>;
	/** Records a delegation, so the key it names can read it and a delegator above it can revoke it. It records a delegation
	 *  that `by` signed from a delegation `by` holds here, or any delegation that verifies for the root. */
	record(document: Record<string, unknown>, by: TActingFor): Promise<TAuthorityAct>;
	/** Records a capability's revocation. `by` may revoke a capability it signed or one below it, a person one that a delegation to
	 *  that person bounds, and the root any capability. */
	revoke(capabilityId: string, by: TActingFor): Promise<TAuthorityAct>;
	/** Returns why a chain doesn't hold where one of its capabilities, or an ancestor of one, was revoked. Returns undefined
	 *  while each holds. */
	revokedIn(capabilities: readonly string[]): Promise<string | undefined>;
	/** Returns whether one of the keys `delegates` controls the party `asked` names, or holds its action over the party by a recorded chain from the root its controller controls, which verifies
	 *  now, each of its capabilities unexpired and unrevoked. Without an action, only the controller does. */
	delegatedBy(asked: TPartyAction, delegates: readonly string[]): Promise<TDelegatedBy>;
	/** Returns the principal that a delegation to the agent `agent` names as its controller, which is the same each time. */
	agentPrincipal(agent: string): Promise<string>;
}

/** The principal of an authority act. It is the root where the caller holds every action, or else the key the caller
 *  proved, with the person its delegation proves, where its chain rests on one. */
export type TActingFor = { root: true } | { root: false; controller: string; person?: string };

/** The result of an authority act: the id of the record or revocation and its time, or the reason the authority refused the act. */
export type TAuthorityAct = { ok: true; id: string; at: string } | { ok: false; error: string };

/** A request this process sends, in the form a signature covers. A request such as a GET omits `body`. */
export type TOutgoingRequest = { method: string; url: string; headers: Record<string, string>; body?: string };

/** Signs a request that invokes `action` at the server that receives it. Returns the headers to send with the request. */
export type TRequestSigner = (request: TOutgoingRequest, action: string) => Promise<Record<string, string>>;

/** The refusal of a request that acts for `delegator` at `target` where that host didn't record a delegation of `action` from
 *  `delegator` to this process's key. A step on another host doesn't run under this process's own delegation for a caller, so the caller
 *  requests the action, which its remedy states. */
// X-DECISION: the refusal is returned to a caller outside this instance, so it names none of the keys this process holds; its remedy states the action.
export const undelegatedRefusal = (delegator: string, action: string, target: string): TRpcRefusal => ({
	error: `${target} has no delegation of ${action} from ${delegator} to this instance. A step on another host can run for a caller only when the caller has delegated the action to this instance there. Request ${action}, then delegate it at ${target} from ${delegator} to this instance`,
	remedy: { do: "request", action },
	verdict: VERDICT.unknown,
});

/** The field of `signing as` that names the key a call signs with. */
export const SIGNER_FIELD = "key";

/** The refusal of a call that names `signer` as the key it signs with, where this process doesn't hold that key. It doesn't name the keys that this process holds, since a caller at another host reads it. Its
 *  remedy names the field so the caller edits it to a key this process holds. */
export const unheldSignerRefusal = (signer: string): TRpcRefusal => ({
	error: `the call is to be signed as ${signer}, and this process doesn't have that key. Give this process ${signer}'s key, or sign as a key it has`,
	refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: signer } },
	remedy: { do: REMEDY.edit, field: SIGNER_FIELD },
	verdict: VERDICT.unknown,
});

/**
 * Signs a request this process sends. The request invokes an action at the server that receives it, under authority
 * this process holds. A consumer registers one invoker for the specification its deployment uses. The invoker determines
 * what the request presents, and the framework doesn't hold a key or determine that.
 */
export interface IAuthorityInvoker {
	sign: TInvokerSign;
	/** The keys or controllers this process currently holds for signing outgoing requests. */
	signers(): readonly string[];
}

/** Signs a request that invokes `action` at the server that receives it, as the act that `act` states. Returns the headers to send with it. */
export type TInvokerSign = (request: TOutgoingRequest, action: string, act: TRequestFor) => Promise<Record<string, string>>;

/**
 * The authority a process holds. It holds the verifier a consumer registered for evidence from outside the process, and
 * the invoker a consumer registered to present this process's authority elsewhere.
 */
export interface IAuthority {
	registerVerifier(verifier: IAuthorityVerifier): void;
	/** Registers the audiences that the scoped paths under `route` name. A verdict whose capability targets one of them states it as its
	 *  audience. A second registration under `route` replaces the first. */
	registerAudienceScope(route: string, scope: TAudienceScope): void;
	registerInvoker(invoker: IAuthorityInvoker): void;
	/** Returns the keys or controllers the registered invoker currently holds for signing outgoing requests, or none without one. */
	signers(): readonly string[];
	/** Returns the registered verifier's delegations to a key. It reads them as the instance, and returns empty delegations
	 *  where a verifier isn't registered. */
	delegationsTo(controller: string, beside?: readonly string[]): Promise<TDelegations>;
	signRequest: TInvokerSign;
	/** Returns whether a verifier is registered, so a boundary that reads a request determines whether to verify it. */
	hasVerifier(): boolean;
	verifyEvidence(evidence: TAuthorityEvidence): Promise<TVerdict>;
	/** Records a delegation for the call in progress. It reads and writes as the instance. */
	recordDelegation(document: Record<string, unknown>): Promise<TAuthorityAct>;
	/** Revokes a capability for the call in progress. It reads and writes as the instance. */
	revoke(capabilityId: string): Promise<TAuthorityAct>;
	/** Returns what the registered verifier's `delegatedBy` returns, which reads as the instance, or undefined without a verifier. */
	delegatedBy(asked: TPartyAction, delegates: readonly string[]): Promise<TDelegatedBy | undefined>;
	/** Returns what the registered verifier's `agentPrincipal` returns, or undefined without a verifier. */
	agentPrincipal(agent: string): Promise<string | undefined>;
	/** Reports that a capability was revoked, so every call held open on it ends. Each code path that records a revocation calls this. */
	revoked(capabilityId: string): void;
	/** Returns a signal that aborts with the reason once a held call's `restsOn` lapses. It lapses where a capability it
	 *  names is revoked or its expiry passes. `release` stops watching, and is called when the call ends. */
	holdWhile(chain: TChain): { signal: AbortSignal; release(): void };
	/** Returns why `chain` doesn't hold now: its expiry passed, or one of its capabilities was revoked, as the revocation records
	 *  state at the time of the call. Returns undefined while the chain holds. A nested step's gate reads it. */
	lapsed(chain: TChain): Promise<string | undefined>;
	/** Holds `verdict`, the verdict on the delegation the instance recorded to the component `grant` resolves, as the call each of the
	 *  component's calls runs under, until a capability its chain rests on is revoked or expires. The component's earlier verdict is
	 *  released once this one is held. Throws where the verdict isn't `ok`, doesn't rest on a chain that expires, or allows other
	 *  actions than the grant. */
	holdComponent(grant: TComponentGrant, verdict: TVerdict): void;
	/** Returns the call a call of `component` runs under, resting on its delegation. A call of a step holds that step's actions alone and
	 *  acts as the principal `step` names. A call without a step, such as a route's or a store's, holds the actions the component states,
	 *  and acts as an unnamed principal. Throws with why the component doesn't hold its delegation, where the instance didn't record one
	 *  or a capability of its chain was revoked or expired, where its declaration doesn't name the step, and for a call without a step of
	 *  a component that declares steps. */
	componentCall(component: string, step: TComponentStepCall | undefined): TCallContext;
	/** Returns whether `component` holds its delegation, and until when, or why it doesn't. */
	componentHold(component: string): TComponentHold;
	/** The number of calls held open on each capability. */
	heldCalls(): THeldCalls;
	clear(): void;
}

/** The domain of the calls an instance holds open. */
export const DOMAIN_HELD_CALLS = "held-calls";
/** The number of calls an instance holds open on each capability. Revoking a capability ends the calls held open on it. */
export const HeldCallsSchema = z.object({
	capabilities: z.array(z.object({ capability: z.string().describe("The capability's id."), calls: z.number().describe("How many calls rest on it.") })),
});
export type THeldCalls = z.infer<typeof HeldCallsSchema>;
