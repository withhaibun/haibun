/**
 * SessionAuthority is actuality's one capability authority. It holds the verifier and the invoker that a consumer
 * registers for the specification its deployment uses. The verifier verifies evidence presented to actuality. The
 * invoker signs each request in which actuality presents its authority to another host. haibun-core doesn't contain
 * cryptography, so it doesn't read a proof or sign a request itself.
 */
import type { TClock } from "../actuality/ports.js";
import { actingFor, runReadingAsTheInstance } from "../domains/capability-context.js";
import type {
	IAuthority,
	IAuthorityInvoker,
	IAuthorityVerifier,
	TActingFor,
	TAuthorityAct,
	TAuthorityEvidence,
	TChain,
	TDelegations,
	THeldCalls,
	TOutgoingRequest,
	TAudienceScope,
	TVerdict,
} from "../domains/authority-types.js";
import { audienceFields } from "../domains/actions.js";

/** The longest delay a timer accepts. A longer delay fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** Why a call stops where the chain it rests on expired at `expires`. */
const expiredAt = (expires: string) => `the authority it rests on expired at ${expires}`;

export class SessionAuthority implements IAuthority {
	/** Reads the time an expiry is compared with, and runs the task that ends a held call at its expiry. */
	constructor(private readonly clock: TClock) {}
	private verifier?: IAuthorityVerifier;
	private invoker?: IAuthorityInvoker;
	/** The held calls that rest on each capability, keyed by the capability's id. */
	private held = new Map<string, Set<AbortController>>();
	/** The audience scopes that the server's scoped paths register, by route. */
	private readonly audienceScopes = new Map<string, TAudienceScope>();

	registerAudienceScope(route: string, scope: TAudienceScope): void {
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

	signRequest(request: TOutgoingRequest, action: string, delegator?: string): Promise<Record<string, string>> {
		if (!this.invoker) throw new Error(`a signer isn't registered, so this process can't invoke ${action} at ${request.url}`);
		return this.invoker.sign(request, action, delegator);
	}

	verifyEvidence(evidence: TAuthorityEvidence): Promise<TVerdict> {
		const verifier = this.verifier;
		if (!verifier) return Promise.resolve({ ok: false, error: "a verifier isn't registered to verify this evidence" });
		// The verifier checks a chain against the instance's records without the read ceiling of the presenting call.
		return runReadingAsTheInstance(async () => {
			const verdict = await verifier.verify(evidence);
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
		call.signal.addEventListener("abort", release, { once: true });
		return { signal: call.signal, release };
	}

	clear(): void {
		this.verifier = undefined;
		this.invoker = undefined;
	}
}
