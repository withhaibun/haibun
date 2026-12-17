/**
 * SessionAuthority is actuality's one capability authority. It holds the verifier and the invoker that a consumer
 * registers for the specification its deployment uses. The verifier verifies evidence presented to actuality. The
 * invoker signs each request in which actuality presents its authority to another host. haibun-core doesn't contain
 * cryptography, so it doesn't read a proof or sign a request itself.
 */
import type { TClock } from "../actuality/ports.js";
import { actingFor, callerAt, callSigner, runReadingAsTheInstance, type TCallContext } from "../domains/capability-context.js";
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
	TAudienceScope,
	TRestsOn,
	TVerdict,
} from "../domains/authority-types.js";
import { COMPONENTS_PATH, componentTargetPath, isUnderComponents } from "../domains/authority-types.js";
import { AllowedActionsSchema, audienceFields } from "../domains/actions.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { RELOAD } from "../transport/domains/rpc-wire.js";
import { itemAt } from "../domains/item-at.js";
import { LinkRelations } from "../domains/link-relations.js";

/** The field of an `ok` verdict that lists the actions the verified chain allows. */
const ALLOWED_ACTION = LinkRelations.ALLOWED_ACTION.rel;

/** Returns the refusal of an `ok` verdict that doesn't list the actions its chain allows, as a verifier outside the type's check can
 *  return, or the verdict. The authority doesn't read an absent list as no action or as every action; the presenter reads again what
 *  its key holds. */
function statingActions(verdict: TVerdict): TVerdict {
	if (!verdict.ok) return verdict;
	const listed = AllowedActionsSchema.safeParse(verdict.allowedAction);
	if (listed.success) return verdict;
	const issue = itemAt(listed.error.issues, 0).code;
	return {
		ok: false,
		error: `the verifier's verdict doesn't list the actions the chain allows (${ALLOWED_ACTION})`,
		refused: { cause: REFUSAL_CAUSE.invalid, field: ALLOWED_ACTION, issue },
		remedy: RELOAD.authority,
	};
}

/** The longest delay a timer accepts. A longer delay fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** The event a held call's signal dispatches as the call ends. */
const ABORT_EVENT = "abort";

/** Whether a component's entry states why it doesn't hold its delegation. */
const isRefused = (held: THeldComponent | { refused: string }): held is { refused: string } => "refused" in held;

/** Why a call stops where the chain it rests on expired at `expires`. */
const expiredAt = (expires: string) => `the authority it rests on expired at ${expires}`;

/** A component's held delegation: its grant, the chain its calls rest on, its chain's earliest expiry, and the hold that ends once a
 *  capability of the chain is revoked or expires. */
type THeldComponent = { grant: TComponentGrant; restsOn: TRestsOn; expires: string; hold: { signal: AbortSignal; release(): void } };

export class SessionAuthority implements IAuthority {
	/** Reads the time an expiry is compared with, and runs the task that ends a held call at its expiry. */
	constructor(private readonly clock: TClock) {}
	private verifier?: IAuthorityVerifier;
	private invoker?: IAuthorityInvoker;
	/** The held calls that rest on each capability, keyed by the capability's id. */
	private held = new Map<string, Set<AbortController>>();
	/** Each component's held call, with the delegation it presents, its expiry and its hold, or why it doesn't hold its delegation. */
	private readonly components = new Map<string, THeldComponent | { refused: string }>();
	/** The audience scopes that the server's scoped paths register, by route. */
	private readonly audienceScopes = new Map<string, TAudienceScope>();

	registerAudienceScope(route: string, scope: TAudienceScope): void {
		if (isUnderComponents(route))
			throw new Error(`an audience scope at ${route} is under ${COMPONENTS_PATH}, which the targets of components' delegations hold, and every audience is outside it`);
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

	registerVerifier(verifier: IAuthorityVerifier): void {
		this.verifier = verifier;
	}

	hasVerifier(): boolean {
		return this.verifier !== undefined;
	}

	delegationsTo(controller: string): Promise<TDelegations> {
		// The list of delegations is empty where a verifier isn't registered, since this process doesn't delegate without one.
		const verifier = this.verifier;
		return verifier ? runReadingAsTheInstance(() => verifier.delegationsTo(controller)) : Promise.resolve({ delegations: [] });
	}

	registerInvoker(invoker: IAuthorityInvoker): void {
		this.invoker = invoker;
	}

	signers(): readonly string[] {
		return this.invoker ? this.invoker.signers() : [];
	}

	signRequest(request: TOutgoingRequest, action: string, delegator?: string): Promise<Record<string, string>> {
		if (!this.invoker) throw new Error(`a signer isn't registered, so this process can't invoke ${action} at ${request.url}`);
		return this.invoker.sign(request, action, { delegator, signer: callSigner() });
	}

	verifyEvidence(evidence: TAuthorityEvidence): Promise<TVerdict> {
		const verifier = this.verifier;
		if (!verifier) return Promise.resolve({ ok: false, error: "a verifier isn't registered to verify this evidence" });
		// The verifier checks a chain against the instance's records without the read ceiling of the presenting call.
		return runReadingAsTheInstance(async () => {
			const verdict = statingActions(await verifier.verify(evidence));
			if (!verdict.ok || verdict.invocationTarget === undefined) return verdict;
			return { ...verdict, ...audienceFields(this.audienceOf(verdict.invocationTarget)) };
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
		if (calls !== undefined) for (const call of calls) call.abort(`${capabilityId} was revoked`);
	}

	async lapsed({ capabilities, expires }: TChain): Promise<string | undefined> {
		const verifier = this.verifier;
		if (!verifier) throw new Error("a call rests on a chain, and a verifier isn't registered to read its revocations");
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
		let cancel: (() => void) | undefined;
		const until = expires === undefined ? undefined : Date.parse(expires);
		if (Number.isNaN(until)) throw new Error(`a held call rests on authority with an expiry that isn't a time: ${expires}`);
		const expiring = () => {
			const left = (until as number) - this.clock.now();
			if (left <= 0) call.abort(expiredAt(String(expires)));
			else cancel = this.clock.after(Math.min(left, LONGEST_TIMER_MS), expiring, true);
		};
		if (until !== undefined) expiring();
		const release = () => {
			cancel?.();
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
		if (!verdict.ok) throw new Error(`the delegation to ${component} doesn't verify: ${verdict.error}`);
		const { allowedAction, restsOn } = verdict;
		if (restsOn?.expires === undefined) throw new Error(`the delegation to ${component} doesn't rest on a chain that expires, and every delegation to a component expires`);
		if (verdict.audience !== undefined)
			throw new Error(`the delegation to ${component} is confined to the audience ${verdict.audience}, and a component's delegation targets its own path, outside every audience`);
		// A component that reads one type holds a delegation over that type under its own path, from which its calls' reads are confined.
		const target = verdict.invocationTarget === undefined ? undefined : new URL(verdict.invocationTarget).pathname;
		if (grant.reads !== undefined && target !== componentTargetPath(grant))
			throw new Error(`the delegation to ${component} targets ${String(target)}, and ${grant.stepper} declares that it reads ${grant.reads} at ${componentTargetPath(grant)}`);
		const allowed = [...new Set(allowedAction)].sort();
		const declared = [...new Set(grant.allowedAction)].sort();
		if (allowed.join(" ") !== declared.join(" "))
			throw new Error(
				`the delegation to ${component} allows ${allowed.join(", ")}, and ${grant.stepper} declares ${declared.join(", ")} for it. Reissue the delegation from the declaration`,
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
		if (held === undefined) throw new Error(`the instance didn't record a delegation to ${component}, so ${component} doesn't run a call`);
		if (isRefused(held)) throw new Error(`${component} doesn't hold its delegation, since ${held.refused}. An operator reissues the delegation to ${component}`);
		const { grant, restsOn } = held;
		const declared = grant.steps.map(({ method }) => method).join(", ");
		if (step === undefined) {
			if (grant.steps.length > 0) throw new Error(`${component} calls ${declared}, as ${grant.stepper} declares, so each of its calls names its step`);
			return callerAt({ held: [...grant.allowedAction], principal: undefined, restsOn, ...(grant.reads === undefined ? {} : { reads: grant.reads }) });
		}
		const called = grant.steps.find((declaredStep) => declaredStep.method === step.method && declaredStep.case === step.case);
		if (called === undefined)
			throw new Error(
				grant.steps.length === 0
					? `${component} holds the actions ${grant.stepper} states for its routes and stores, and calls a step only where its declaration names it. Declare ${step.method} in its delegation`
					: `${component} calls ${declared}, as ${grant.stepper} declares, and doesn't call ${step.method}. Declare ${step.method} in its delegation`,
			);
		return callerAt({ held: [...called.allowedAction], principal: step.principal, restsOn });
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
