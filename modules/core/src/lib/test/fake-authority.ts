/**
 * Implements a stand-in for a consumer's authority across a process boundary. Tests of how the framework calls an
 * authority use it. Its invoker signs a request with headers that present a holder and the invoked action. Its verifier
 * accepts a capability document its controller presents within the controller's grant. A further
 * header presents the body's digest where the request has a body. Its verifier rejects a request whose digest doesn't
 * match its body. It accepts the request when the actions a test granted the holder allow the invoked action. Core's
 * `capabilityAllows` determines whether a granted action allows the invoked one. Each holder's grant is one capability.
 * A verdict's `restsOn` names that capability. Withdrawing a grant reports that capability as revoked, and the verifier reads that
 * capability as revoked afterwards. The stand-in doesn't hold a delegation, so its invoker refuses to sign for a caller outside
 * actuality. The stand-in
 * doesn't prove an identity, so code outside a test doesn't register it. A launched fixture's config loads it as
 * `@haibun/core/lib/test/fake-authority`.
 */
import { createHash } from "node:crypto";
import * as z from "zod";
import { AStepper, type IStepperCycles } from "../steps/domains/stepper.js";
import { DOMAIN_ACTIONS } from "../domains/domains.js";
import type { TDomainDefinition } from "../domains/resources.js";
import { OK } from "../domains/protocol.js";
import { getAuthority, heldAuthority } from "../domains/session-authority.js";
import { ActionSchema, CAPABILITY_LABEL, capabilityAllows, EVERY_ACTION } from "../domains/actions.js";
import {
	undelegatedRefusal,
	OPENING_REQUEST,
	STORED_REQUEST,
	type IAuthorityInvoker,
	type IAuthorityVerifier,
	type TDelegatedBy,
	type TActingFor,
	type TAuthorityAct,
	type TAuthorityEvidence,
	type TDelegations,
	type TOutgoingRequest,
	type TRequestSigner,
	type TRestsOn,
	type TVerdict,
} from "../domains/authority-types.js";
import type { TRequestFor } from "../domains/capability-context.js";
import { HOLDER_KIND } from "../domains/caveats.js";
import { RefusedCall } from "../transport/domains/rpc-wire.js";
import { TEST_STEP } from "./test-step.js";
import { declareSteps } from "../steps/domains/stepper.js";
import { declareDomain } from "../domains/declared-at.js";

const HOLDER_HEADER = "fake-holder";
/** The domain of a holder's name. The stand-in invoker presents the name on each request it signs, and a test grants actions to it. */
export const DOMAIN_FAKE_HOLDER = "fake-authority-holder";
const FakeHolderSchema = z.string().min(1);
declare module "../domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_FAKE_HOLDER]: z.output<typeof FakeHolderSchema>;
	}
}
/** The holder domain's definition. The fake authority stepper declares it, and `testDomainDefinitions` contains it for test steppers whose steps take a holder. */
export const FAKE_HOLDER_DOMAIN: TDomainDefinition = declareDomain({
	selectors: [DOMAIN_FAKE_HOLDER],
	schema: FakeHolderSchema,
	description: "A holder's name. The stand-in invoker presents it on each request it signs, and a test grants actions to it.",
});
const INVOCATION_HEADER = "capability-invocation";

const digestOf = (body: string): string => `SHA-256=${createHash("sha256").update(body).digest("base64")}`;

/** Returns the capability id of a holder's grant. */
export const fakeGrant = (holder: string): string => `urn:fake-grant:${holder}`;
/** The key the stand-in's grants are delegated by, which may delegate every action. */
export const FAKE_DELEGATOR = "did:example:fake-delegator";
/** Returns the chain of a verdict for a holder's grant or for a document: the one capability, which `controller` controls, and the record a delegated
 *  capability has, which the stand-in doesn't write. A grant isn't a delegation that states a person as its holder, so its chain is a software agent's. */
const restingOn = (capability: string, controller: string): TRestsOn => ({
	capabilities: [capability],
	controllers: [controller],
	delegators: [{ key: FAKE_DELEGATOR, allowedAction: [ActionSchema.parse(EVERY_ACTION)] }],
	delegation: { label: CAPABILITY_LABEL, id: capability },
	holder: HOLDER_KIND.agent,
});

/** Returns the principal of an agent, as the stand-in and a stub name it. */
export const fakeAgentPrincipal = (agent: string): string => `did:example:agent:${encodeURIComponent(agent)}`;

/** The act of actuality itself, with the key the invoker selects, as a call that names no key makes a request. */
export const SIGNING_AS_ITSELF: TRequestFor = { signer: undefined };

export class FakeInvoker implements IAuthorityInvoker {
	constructor(private readonly holder: string) {}

	signers = (): readonly string[] => [this.holder];

	/** Signs as a client's signer signs, with the stand-in's one key. */
	signer: TRequestSigner = (request, action) => this.sign(request, action, SIGNING_AS_ITSELF);

	sign = (request: TOutgoingRequest, action: string, act: TRequestFor): Promise<Record<string, string>> => {
		if ("delegator" in act) throw new RefusedCall(undelegatedRefusal(act.delegator, action, new URL(request.url).origin));
		return Promise.resolve({
			...request.headers,
			[INVOCATION_HEADER]: `fake action="${action}"`,
			[HOLDER_HEADER]: this.holder,
			...(request.body === undefined ? {} : { digest: digestOf(request.body) }),
		});
	};
}

/** What the stand-in states of a party: it grants to a holder by name, so no party delegates to one, and it records no root over one. */
export const FAKE_UNDELEGATED = { delegatingStep: "accept authority from {holder} for {actions}", unrooted: true } as const;

class FakeVerifier implements IAuthorityVerifier {
	constructor(private readonly grants: Map<string, string[]>) {}

	verify(evidence: TAuthorityEvidence): Promise<TVerdict> {
		if (evidence.kind === "document") return Promise.resolve(this.verifyDocument(evidence.document, evidence.presenter));
		const request = evidence.kind === STORED_REQUEST ? evidence.request : evidence;
		const headers = Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value]));
		const holder = headers[HOLDER_HEADER];
		const action = headers[INVOCATION_HEADER]?.match(/action="([^"]+)"/)?.[1];
		if (!holder || !action) return Promise.resolve({ ok: false, error: "the request doesn't present both a holder and an action" });
		if (!("kind" in request && request.kind === OPENING_REQUEST) && headers.digest !== (request.body === undefined ? undefined : digestOf(request.body)))
			return Promise.resolve({ ok: false, error: "the presented digest is not of this request's body" });
		const granted = this.grants.get(holder);
		if (granted === undefined || !capabilityAllows(granted, action)) return Promise.resolve({ ok: false, error: `${holder} doesn't hold a grant for ${action}` });
		return Promise.resolve({ ok: true, principal: holder, allowedAction: granted, invoked: action, restsOn: restingOn(fakeGrant(holder), holder) });
	}

	/** Accepts a document that its controller or the root presents and that delegates only actions the controller's grant
	 *  allows. The stand-in doesn't check a signature, since it doesn't hold keys. */
	private verifyDocument(document: Record<string, unknown>, presenter: TActingFor): TVerdict {
		const { id, controller, allowedAction } = document;
		if (typeof controller !== "string" || (!presenter.root && controller !== presenter.controller))
			return { ok: false, error: `the document's controller ${String(controller)} doesn't present it` };
		const delegated = [allowedAction].flat().filter((action): action is string => typeof action === "string");
		const granted = this.grants.get(controller);
		const beyond = delegated.filter((action) => !capabilityAllows(granted, action));
		if (beyond.length > 0) return { ok: false, error: `${controller} doesn't hold a grant for ${beyond.join(", ")}` };
		return { ok: true, principal: controller, allowedAction: delegated, restsOn: restingOn(String(id), controller) };
	}

	delegationsTo(): Promise<TDelegations> {
		// The fake authority grants by name, so a holder doesn't hold a delegation document.
		return Promise.resolve({ delegations: [] });
	}

	record(): Promise<TAuthorityAct> {
		return Promise.resolve({ ok: false, error: "the fake authority doesn't record a delegation document because it grants by name" });
	}

	revoke(): Promise<TAuthorityAct> {
		return Promise.resolve({ ok: false, error: "the fake authority doesn't revoke a capability: withdraw a grant with `withdraw authority from {holder}`" });
	}

	delegatedBy(): Promise<TDelegatedBy> {
		return Promise.resolve(FAKE_UNDELEGATED);
	}

	agentPrincipal(agent: string): Promise<string> {
		return Promise.resolve(fakeAgentPrincipal(agent));
	}

	/** Reads a holder's grant as revoked once a test withdrew it. */
	revokedIn(capabilities: readonly string[]): Promise<string | undefined> {
		const withdrawn = capabilities.find((capability) => capability.startsWith(fakeGrant("")) && !this.grants.has(capability.slice(fakeGrant("").length)));
		return Promise.resolve(withdrawn === undefined ? undefined : `${withdrawn} was withdrawn`);
	}
}

/** Returns a verifier built from the methods a test supplies. `verify` is required. `delegationsTo` defaults to an empty
 *  list, `record` and `revoke` default to a refusal, and `revokedIn` reads every capability as held. */
export const stubVerifier = (stated: Pick<IAuthorityVerifier, "verify"> & Partial<IAuthorityVerifier>): IAuthorityVerifier => ({
	delegationsTo: () => Promise.resolve({ delegations: [] }),
	record: () => Promise.resolve({ ok: false, error: "the stub verifier doesn't record a delegation" }),
	revoke: () => Promise.resolve({ ok: false, error: "the stub verifier doesn't revoke a capability" }),
	revokedIn: () => Promise.resolve(undefined),
	delegatedBy: () => Promise.resolve(FAKE_UNDELEGATED),
	agentPrincipal: (agent) => Promise.resolve(fakeAgentPrincipal(agent)),
	...stated,
});

export default class FakeAuthorityStepper extends AStepper {
	description = "Registers a stand-in authority for tests. Its steps set the holder that this process's requests present, grant actions to a holder and withdraw a holder's grant.";
	private readonly grants = new Map<string, string[]>();

	cycles: IStepperCycles = { getConcerns: () => ({ domains: [FAKE_HOLDER_DOMAIN] }) };

	steps = declareSteps({
		presentAuthorityAs: {
			description: TEST_STEP,
			gwta: `present authority as {holder: ${DOMAIN_FAKE_HOLDER}}`,
			action: ({ holder }) => this.withAuthority((authority) => authority.registerInvoker(new FakeInvoker(holder))),
		},
		acceptAuthority: {
			description: TEST_STEP,
			gwta: `accept authority from {holder: ${DOMAIN_FAKE_HOLDER}} for {actions: ${DOMAIN_ACTIONS}}`,
			action: ({ holder, actions }) =>
				this.withAuthority((authority) => {
					this.grants.set(holder, actions);
					authority.registerVerifier(new FakeVerifier(this.grants));
				}),
		},
		withdrawAuthority: {
			description: TEST_STEP,
			gwta: `withdraw authority from {holder: ${DOMAIN_FAKE_HOLDER}}`,
			action: ({ holder }) =>
				this.withAuthority((authority) => {
					this.grants.delete(holder);
					authority.revoked(fakeGrant(holder));
				}),
		},
	});

	private withAuthority(register: (authority: NonNullable<ReturnType<typeof getAuthority>>) => void) {
		register(heldAuthority(this.getWorld().runtime, "registering a stand-in"));
		return Promise.resolve(OK);
	}
}
