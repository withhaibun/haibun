/**
 * SessionAuthority is actuality's one capability authority. It holds the verifier and the invoker that a consumer
 * registers for the specification its deployment uses. The verifier verifies evidence presented to actuality. The
 * invoker signs each request in which actuality presents its authority to another host. haibun-core doesn't contain
 * cryptography, so it doesn't read a proof or sign a request itself.
 */
import type { TClock } from "../actuality/ports.js";
import { actingFor, callerAt, runReadingAsTheInstance, type TCallContext, type TRequestFor } from "../domains/capability-context.js";
import type {
	IAuthority,
	IAuthorityInvoker,
	IAuthorityVerifier,
	TActingFor,
	TAuthorityAct,
	TAuthorityEvidence,
	TChain,
	TComponentGrant,
	TComponentHold,
	TComponentStepCall,
	TDelegations,
	THeldCalls,
	TOutgoingRequest,
	TDelegatedBy,
	TPartyAction,
	TAudienceScope,
	TRestsOn,
	TVerdict,
} from "../domains/authority-types.js";
import { COMPONENTS_PATH, componentTargetPath, isUnderComponents } from "../domains/authority-types.js";
import { actionsWithin, AllowedActionsSchema, audienceFields, invokedUnheldRefusal, typesRead, widening } from "../domains/actions.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { RELOAD } from "../transport/domains/rpc-wire.js";
import { errorDetail, isRefusal } from "../domains/util.js";
import { itemAt } from "../domains/item-at.js";
import { LinkRelations } from "../domains/link-relations.js";
import { LONGEST_TIMER_MS } from "../domains/timers.js";
import type { TUseLimits } from "../domains/caveats.js";
import { recordsFields, type TNamedRecord } from "../domains/readable.js";
import { confinedToRecords } from "../domains/held-delegations.js";
import { RECORDS_PATH } from "../domains/resource-identity.js";
import { recordServedAt } from "../records/derivations/record-iri.js";

/** The field of an `ok` verdict that lists the actions the verified chain allows. */
const ALLOWED_ACTION = LinkRelations.ALLOWED_ACTION.rel;

/** Returns the refusal of an `ok` verdict that doesn't list the actions its chain allows, as a verifier outside the type's check can
 *  return, or of one whose invoked action its chain's held actions don't allow, or the verdict. The authority doesn't read an absent list
 *  as no action or as every action; the presenter reads again what its key holds. A verifier's library compares an invoked action with the
 *  actions a capability lists, and the held actions can be fewer, so the invoked action is checked against them here for every verifier,
 *  and its request is refused as a call that lacks the action is. */
function statingActions(verdict: TVerdict): TVerdict {
	if (!verdict.ok) return verdict;
	const listed = AllowedActionsSchema.safeParse(verdict.allowedAction);
	if (listed.success) {
		const unheld = verdict.invoked !== undefined && actionsWithin([verdict.invoked], verdict.allowedAction).length === 0;
		return unheld && verdict.invoked !== undefined ? { ok: false, error: invokedUnheldRefusal(verdict.invoked), ...widening(verdict.invoked) } : verdict;
	}
	const issue = itemAt(listed.error.issues, 0).code;
	return {
		ok: false,
		error: `the verifier's verdict doesn't list the actions the chain allows (${ALLOWED_ACTION})`,
		refused: { cause: REFUSAL_CAUSE.invalid, field: ALLOWED_ACTION, issue },
		remedy: RELOAD.authority,
	};
}

/** The refusal of a chain that limits its use, `limits`, to whoever asks for its verdict and doesn't state that the gate reads them. ZCAP-LD refuses a caveat that its verifier doesn't enforce. */
export const unreadLimitsRefusal = ({ steps = [], partOf = [] }: TUseLimits): string =>
	`the capability is only for ${[...(steps.length === 0 ? [] : [`the steps ${steps.join(", ")}`]), ...partOf.map((whole) => `what is part of ${whole}`)].join(" and ")}, which isn't checked where it was presented, so it is refused there. An agent's turn checks it`;

/** The event a held call's signal dispatches as the call ends. */
const ABORT_EVENT = "abort";

/** Whether a component's entry states why it doesn't hold its delegation. */
const isRefused = (held: THeldComponent | { refused: string }): held is { refused: string } => "refused" in held;

/** The refusal of evidence that no registered verifier checks, which this process doesn't verify. */
export const NO_VERIFIER_TO_VERIFY_EVIDENCE = "a verifier isn't registered to verify this evidence";
/** The refusal of a revocation check that no registered verifier makes, so the chain of a call isn't checked against the records. */
export const NO_VERIFIER_FOR_REVOCATIONS = "no verifier is registered, so the capability chain a call depends on can't be checked for revocations";
/** The refusal of an audience scope at a route under the components' delegation targets, which are reserved for those targets. */
export const audienceScopeReservedRefusal = (route: string): string =>
	`an audience scope can't be registered at ${route}: paths under ${COMPONENTS_PATH} are reserved for the targets of components' delegations. Register the scope at a route outside ${COMPONENTS_PATH}.`;
/** The refusal of a request signed by a process with no signer registered, naming the action and the URL it would invoke. */
export const noSignerRefusal = (action: string, url: string): string => `no signer is registered, so this process can't sign a request to invoke ${action} at ${url}`;
/** The refusal of a call kept open with an expiry that doesn't parse as a time. */
export const invalidHoldExpiryRefusal = (expires: string): string => `the authority behind a call that is kept open has an expiry that isn't a valid time: ${expires}`;
/** Why a call stops where the chain it rests on expired at `expires`. */
const expiredAt = (expires: string) => `the authority it rests on expired at ${expires}`;

/** The refusal of a call by a component that no delegation is recorded for. */
export const noDelegationRecordedRefusal = (component: string): string =>
	`this instance has no delegation recorded for the component ${component}, so ${component} can't make a call`;
/** The opening of a refusal of a step a component's delegation doesn't declare, naming the component and the step. */
export const undeclaredCallSaid = (component: string, method: string): string => `the component ${component} can't call ${method}`;
/** The clause of a refusal that states the types the component reads and the path its delegation targets. */
export const componentReadsAtClause = (reads: readonly string[], path: string): string => `declares that the component reads ${typesRead(reads)} at ${path}`;
/** The reason a call held under the capability `capabilityId` is aborted with once that capability is revoked. */
export const revokedReason = (capabilityId: string): string => `${capabilityId} was revoked`;

/** A component's held delegation: its grant, the chain its calls rest on, its chain's earliest expiry, and the hold that ends once a
 *  capability of the chain is revoked or expires. */
type THeldComponent = { grant: TComponentGrant; restsOn: TRestsOn; expires: string; hold: { signal: AbortSignal; release(): void } };

export class SessionAuthority implements IAuthority {
	/** Reads the time an expiry is compared with, and runs the task that ends a held call at its expiry. */
	/** `typeNamed` returns the label of the type that the instance declares under a label in lower case, as a record's address states it. An authority that isn't given it
	 *  declares no type, so a capability over a record's address names no record there. */
	constructor(
		private readonly clock: TClock,
		private readonly typeNamed: (lowerLabel: string) => string | undefined = () => undefined,
	) {}
	private verifier?: IAuthorityVerifier;
	private invoker?: IAuthorityInvoker;
	/** The held calls that rest on each capability, keyed by the capability's id. */
	private held = new Map<string, Set<AbortController>>();
	/** The capabilities each held call rests on. */
	private readonly heldChains = new Map<AbortController, TChain["capabilities"]>();
	/** Each component's held call, with the delegation it presents, its expiry and its hold, or why it doesn't hold its delegation. */
	private readonly components = new Map<string, THeldComponent | { refused: string }>();
	/** The audience scopes that the server's scoped paths register, by route. */
	private readonly audienceScopes = new Map<string, TAudienceScope>();

	registerAudienceScope(route: string, scope: TAudienceScope): void {
		if (isUnderComponents(route)) throw new Error(audienceScopeReservedRefusal(route));
		this.audienceScopes.set(route, scope);
	}

	/** Returns the audience a registered scope names for `target`, or undefined where `target` is another path of a narrowed capability. */
	private audienceOf(target: string): string | undefined {
		for (const scope of this.audienceScopes.values()) {
			const audience = scope(target);
			if (audience !== undefined) return audience;
		}
		return undefined;
	}

	/** Returns the records that a capability whose narrowed target is `target` names: the one record whose address it is, none where it is another address under the records' path, and
	 *  undefined where it isn't under that path. */
	// X-DECISION: a target under the records' path that isn't the address of one record of a declared type, such as a type's own path, the file a record holds or an undeclared type,
	// names no record, so its holder reads no confidential record. Read as a target of another path it would leave the holder's confidential reads unconfined.
	private recordsOf(target: string): readonly TNamedRecord[] | undefined {
		if (!new URL(target).pathname.startsWith(RECORDS_PATH)) return undefined;
		const named = recordServedAt(target);
		const label = named === undefined ? undefined : this.typeNamed(named.lowerLabel);
		return named === undefined || label === undefined ? [] : [{ label, id: named.id }];
	}

	registerVerifier(verifier: IAuthorityVerifier): void {
		this.verifier = verifier;
	}

	hasVerifier(): boolean {
		return this.verifier !== undefined;
	}

	delegationsTo(controller: string, beside?: readonly string[]): Promise<TDelegations> {
		// The list of delegations is empty where a verifier isn't registered, since this process doesn't delegate without one.
		const verifier = this.verifier;
		return verifier ? runReadingAsTheInstance(() => verifier.delegationsTo(controller, beside)) : Promise.resolve({ delegations: [] });
	}

	registerInvoker(invoker: IAuthorityInvoker): void {
		this.invoker = invoker;
	}

	signers(): readonly string[] {
		return this.invoker ? this.invoker.signers() : [];
	}

	signRequest(request: TOutgoingRequest, action: string, act: TRequestFor): Promise<Record<string, string>> {
		if (!this.invoker) throw new Error(noSignerRefusal(action, request.url));
		return this.invoker.sign(request, action, act);
	}

	delegatedBy(asked: TPartyAction, delegates: readonly string[]): Promise<TDelegatedBy | undefined> {
		return runReadingAsTheInstance(async () => await this.verifier?.delegatedBy(asked, delegates));
	}

	async agentPrincipal(agent: string): Promise<string | undefined> {
		return await this.verifier?.agentPrincipal(agent);
	}

	verifyEvidence(evidence: TAuthorityEvidence): Promise<TVerdict> {
		const verifier = this.verifier;
		if (!verifier) return Promise.resolve({ ok: false, error: NO_VERIFIER_TO_VERIFY_EVIDENCE });
		// The verifier checks a chain against the instance's records without the read ceiling of the presenting call.
		return runReadingAsTheInstance(async () => {
			const verdict = statingActions(await verifier.verify(evidence));
			if (verdict.ok && verdict.limits !== undefined && !("readsLimits" in evidence && evidence.readsLimits === true))
				return { ok: false, error: unreadLimitsRefusal(verdict.limits) };
			if (!verdict.ok || verdict.invocationTarget === undefined) return verdict;
			const own = confinedToRecords({ held: verdict.allowedAction }, this.recordsOf(verdict.invocationTarget));
			if (isRefusal(own)) return { ok: false, error: own.refused };
			return { ...verdict, allowedAction: own.held, ...audienceFields(this.audienceOf(verdict.invocationTarget)), ...recordsFields(own.records) };
		});
	}

	recordDelegation(document: Record<string, unknown>): Promise<TAuthorityAct> {
		return this.act((verifier, by) => verifier.record(document, by));
	}

	revoke(capabilityId: string): Promise<TAuthorityAct> {
		return this.act((verifier, by) => verifier.revoke(capabilityId, by));
	}

	/** Runs an act of the authority for the principal that `actingFor` returns. The act reads the instance's records
	 *  without the read ceiling of the call. */
	private act(done: (verifier: IAuthorityVerifier, by: TActingFor) => Promise<TAuthorityAct>): Promise<TAuthorityAct> {
		const verifier = this.verifier;
		if (!verifier) return Promise.resolve({ ok: false, error: "a verifier isn't registered to record or revoke a delegation" });
		const by = actingFor();
		if (!by) return Promise.resolve({ ok: false, error: "a caller that didn't prove a key and holds less than every action doesn't record or revoke a delegation" });
		return runReadingAsTheInstance(() => done(verifier, by));
	}

	heldCalls(): THeldCalls {
		return { capabilities: [...this.held].map(([capability, calls]) => ({ capability, calls: calls.size })) };
	}

	revoked(capabilityId: string): void {
		const calls = this.held.get(capabilityId);
		if (calls !== undefined) for (const call of [...calls]) call.abort(revokedReason(capabilityId));
		for (const [call, capabilities] of this.heldChains) void this.endWhereRevoked(call, capabilities);
	}

	/** Ends `call` where a revocation also ends a capability it rests on that isn't the one revoked, such as one whose holder's own
	 *  delegation bounded it. A call whose revocations can't be read ends too, since nothing then states that it still holds. */
	private async endWhereRevoked(call: AbortController, capabilities: TChain["capabilities"]): Promise<void> {
		const reason = await this.lapsed({ capabilities }).catch((err: unknown) => `the revocations of the capabilities it rests on can't be read: ${errorDetail(err)}`);
		if (reason !== undefined) call.abort(reason);
	}

	async lapsed({ capabilities, expires }: TChain): Promise<string | undefined> {
		const verifier = this.verifier;
		if (!verifier) throw new Error(NO_VERIFIER_FOR_REVOCATIONS);
		if (expires !== undefined && !(Date.parse(expires) > this.clock.now())) return expiredAt(expires);
		return await runReadingAsTheInstance(() => verifier.revokedIn(capabilities));
	}

	holdWhile({ capabilities, expires }: TChain): { signal: AbortSignal; release(): void } {
		const call = new AbortController();
		for (const id of capabilities) {
			const calls = this.held.get(id);
			if (calls === undefined) this.held.set(id, new Set([call]));
			else calls.add(call);
		}
		this.heldChains.set(call, capabilities);
		let cancel: (() => void) | undefined;
		const until = expires === undefined ? undefined : Date.parse(expires);
		if (expires !== undefined && Number.isNaN(until)) throw new Error(invalidHoldExpiryRefusal(expires));
		const expiring = () => {
			const left = (until as number) - this.clock.now();
			if (left <= 0) call.abort(expiredAt(String(expires)));
			else cancel = this.clock.after(Math.min(left, LONGEST_TIMER_MS), expiring, true);
		};
		if (until !== undefined) expiring();
		const release = () => {
			cancel?.();
			this.heldChains.delete(call);
			for (const id of capabilities) {
				const calls = this.held.get(id);
				calls?.delete(call);
				if (calls?.size === 0) this.held.delete(id);
			}
		};
		call.signal.addEventListener(ABORT_EVENT, release, { once: true });
		return { signal: call.signal, release };
	}

	holdComponent(grant: TComponentGrant, verdict: TVerdict): void {
		const { component } = grant;
		if (!verdict.ok) throw new Error(`the delegation to the component ${component} failed verification: ${verdict.error}`);
		const { allowedAction, restsOn } = verdict;
		if (restsOn?.expires === undefined)
			throw new Error(`the delegation to the component ${component} has no expiry in its capability chain. Every delegation to a component must expire.`);
		if (verdict.records !== undefined)
			throw new Error(`the delegation to the component ${component} targets a record's address. A component's delegation must target the component's own path.`);
		if (verdict.audience !== undefined)
			throw new Error(
				`the delegation to the component ${component} is limited to the audience ${verdict.audience}. A component's delegation must target the component's own path, which is outside every audience.`,
			);
		// A component holds a delegation over the types it reads under its own path, to which its calls' reads are confined.
		const target = verdict.invocationTarget === undefined ? undefined : new URL(verdict.invocationTarget).pathname;
		if (target !== componentTargetPath(grant))
			throw new Error(
				`the delegation to the component ${component} targets ${String(target)}, but ${grant.stepper} ${componentReadsAtClause(grant.reads, componentTargetPath(grant))}. Reissue the delegation from the declaration.`,
			);
		const allowed = [...new Set(allowedAction)].sort();
		const declared = [...new Set(grant.allowedAction)].sort();
		if (allowed.join(" ") !== declared.join(" "))
			throw new Error(
				`the delegation to the component ${component} allows ${allowed.join(", ")}, but ${grant.stepper} declares ${declared.join(", ")} for it. Reissue the delegation from the declaration.`,
			);
		const hold = this.holdWhile(restsOn);
		const before = this.components.get(component);
		const held: THeldComponent = { grant, restsOn, expires: restsOn.expires, hold };
		this.components.set(component, held);
		hold.signal.addEventListener(ABORT_EVENT, () => this.components.get(component) === held && this.components.set(component, { refused: String(hold.signal.reason) }), {
			once: true,
		});
		if (before !== undefined && !isRefused(before)) before.hold.release();
	}

	componentCall(component: string, step: TComponentStepCall | undefined): TCallContext {
		const held = this.components.get(component);
		if (held === undefined) throw new Error(noDelegationRecordedRefusal(component));
		if (isRefused(held))
			throw new Error(`the delegation to the component ${component} is no longer valid: ${held.refused}. An operator must reissue the delegation to ${component}.`);
		const { grant, restsOn } = held;
		const declared = grant.steps.map(({ method }) => method).join(", ");
		if (step === undefined) {
			if (grant.steps.length > 0)
				throw new Error(
					`a call by the component ${component} didn't name the step it calls. ${grant.stepper} declares that ${component} calls ${declared}, so each of its calls must name one of them.`,
				);
			return callerAt({ held: [...grant.allowedAction], principal: undefined, restsOn, reads: grant.reads });
		}
		const called = grant.steps.find(({ method }) => method === step.method);
		if (called === undefined)
			throw new Error(
				grant.steps.length === 0
					? `${undeclaredCallSaid(component, step.method)}: ${grant.stepper} declares no steps for it, only actions for its routes and stores. Declare ${step.method} in the component's delegation.`
					: `${undeclaredCallSaid(component, step.method)}: ${grant.stepper} declares that it calls only ${declared}. Declare ${step.method} in the component's delegation.`,
			);
		return callerAt({ held: [...called.allowedAction], principal: step.principal, restsOn, reads: grant.reads });
	}

	componentHold(component: string): TComponentHold {
		const held = this.components.get(component);
		if (held === undefined) return { held: false, refused: `the instance didn't record a delegation to ${component}` };
		return isRefused(held) ? { held: false, refused: held.refused } : { held: true, delegation: held.restsOn.delegation.id, expires: held.expires };
	}

	clear(): void {
		this.verifier = undefined;
		this.invoker = undefined;
	}
}
