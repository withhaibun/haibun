/**
 * What a request is allowed to do here, and who it proved itself to be. The proof itself is a specification's
 * business and a consumer registers what reads it; what is checked here is what the boundary does with the verdict:
 * that a failed or unverifiable proof refuses the request, that a proof states who acted, and that a request not presenting
 * authority holds what the deployment allows without a delegation, which is empty unless it states otherwise.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { createHmac } from "node:crypto";
import { describe, it, expect } from "vitest";
import { Hono } from "hono";
import {
	AUTHORITY_GONE,
	authorityFailedVerification,
	endWhenLapsed,
	grantedCapabilityForRequest,
	NO_PROOF_VERIFIER,
	requiring,
	SIGNATURE_MISMATCH,
	SIGNATURE_NOT_DIGEST,
	SIGNATURE_WITHOUT_ADDRESS,
	STORE_CLOSING_REFUSAL,
} from "./capability-verifier.js";
import { OPEN_SERVING } from "../test/server-of-test.js";
import { VISITORS_READ } from "../domains/web-server.js";
import { VISITOR_ACCESS_WITHDRAWN, VisitorAccess } from "../machines/visitor-access.js";
import { StoreClosingError } from "@haibun/core/lib/domains/store-closing.js";
import { readAction, widening } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { DELEGATIONS_READ_ACTION } from "@haibun/core/lib/domains/authority-types.js";
import { REFUSED_INVOCATION, RELOAD, unprovenRefusal } from "@haibun/core/lib/rpc-wire.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import { admitOpening, callConfinement, callerAt, openingOutsideCaveatRefusal, runInCall, runReadingAt, turnBound } from "@haibun/core/lib/domains/capability-context.js";
import { CAVEAT_TYPE, CAVEATED_ACTION, type TOpeningCaveat } from "@haibun/core/lib/domains/caveats.js";
import { boundaryCaller, UNPROVED_TURN } from "./dispatch-call.js";
import { actingPrincipal } from "@haibun/core/lib/pipelines/principal.js";
import type { TRuntime } from "@haibun/core/lib/world.js";
import { aTurn, getDefaultWorld, callOfTest } from "@haibun/core/lib/test/lib.js";
import type { IAuthorityVerifier, TAuthorityEvidence, TRestsOn, TVerdict } from "@haibun/core/lib/domains/authority-types.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";
import { PRESENTED_ASSERTION_HEADER } from "../domains/web-server.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { RECORDS_PATH } from "@haibun/core/lib/domains/resource-identity.js";

const READER = "did:key:zReader";
const ACTION = "note.grant";

/** Stands for whatever a deployment registers: this one accepts a request naming the reader, and refuses the rest. */
const readerVerifier = (): IAuthorityVerifier =>
	stubVerifier({
		verify: (evidence: TAuthorityEvidence): Promise<TVerdict> => {
			const invoked = evidence.kind === "request" ? evidence.headers["capability-invocation"] : undefined;
			// A key invoking its own root holds the read of its own delegations, without a delegated action.
			if (invoked?.includes(DELEGATIONS_READ_ACTION))
				return Promise.resolve({ ok: true, principal: READER, allowedAction: [DELEGATIONS_READ_ACTION], invoked: DELEGATIONS_READ_ACTION });
			return Promise.resolve(
				invoked?.includes(ACTION) ? { ok: true, principal: READER, allowedAction: [ACTION, "note.deny"], invoked: ACTION } : { ok: false, error: "not this one" },
			);
		},
	});

/** What a deployment allows without a delegation when it doesn't state an action, and when anyone may read it. */
const READ_PUBLIC = `Read:${Access.unrestricted}`;
const serving = (allowedWithoutDelegation: string[]) => ({ ...OPEN_SERVING, allowedWithoutDelegation });
const NOBODY = serving([]);
const PUBLIC_SITE = serving([READ_PUBLIC]);

/** A world's runtime, as a test's world holds it, whose keys hold `authority`. */
const runtimeWith = (authority: SessionAuthority): TRuntime => {
	const { runtime } = getDefaultWorld();
	return { ...runtime, keys: { ...runtime.keys, [AUTHORITY_KEY]: authority } };
};

const signedRequest = (action: string) => ({
	method: "POST",
	url: "http://site.test:8123/rpc/ApprovalStepper-grant",
	headers: { "capability-invocation": `zcap capability="urn:uuid:x",action="${action}"` },
});

describe("what a request carries to a boundary", () => {
	it("grants the action a proof invokes, holds what its chain allows, and states who proved it, so what is done under it can name them", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const carried = await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), NOBODY);
		expect(carried.allowedAction, "the action the request invoked, and not another its delegation allows").toEqual([ACTION]);
		expect(carried.held, "what the delegation the request proved allows, which bounds the call").toEqual([ACTION, "note.deny"]);
		expect(carried.principal, "and who proved it, which is who acted").toBe(READER);
	});

	it("grants a request that invokes an action which allows others only the actions its chain holds of it, and refuses one whose chain holds none", async () => {
		const carriedUnder = async (held: string[]) => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(stubVerifier({ verify: () => Promise.resolve({ ok: true, principal: READER, allowedAction: held, invoked: "note.*" }) }));
			return await grantedCapabilityForRequest(signedRequest("note.*"), runtimeWith(authority), NOBODY);
		};
		expect((await carriedUnder([ACTION, "pool.enter"])).allowedAction, "zcap-LD has a holder invoke an action its capability lists, which can allow more than it holds").toEqual([
			ACTION,
		]);
		expect(await carriedUnder(["pool.enter"])).toMatchObject({ allowedAction: [], cause: widening("note.*") });
	});

	it("stores of the signed request only the headers its signature covers, so a proxy's Authorization or a cookie isn't kept", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const signature = 'keyId="did:key:zReader#zReader",headers="(request-target) capability-invocation",signature="abc"';
		const admitting = { authorization: "Basic cmVhZGVyOnNlY3JldA==", cookie: "session=secret", "x-forwarded-for": "10.0.0.1" };
		const assertion = { [PRESENTED_ASSERTION_HEADER]: '{"id":"credential"}' };
		const arrived = { ...signedRequest(ACTION), headers: { ...signedRequest(ACTION).headers, signature, host: "site.test:8123", ...assertion, ...admitting } };
		const carried = await grantedCapabilityForRequest(arrived, runtimeWith(authority), NOBODY);
		const kept = { "capability-invocation": signedRequest(ACTION).headers["capability-invocation"], signature, host: "site.test:8123" };
		expect(carried.signedRequest?.headers, "with a person's assertion of the request, which a count verifies again").toEqual({ ...kept, ...assertion });
	});

	it("carries the cause and remedy a verifier states as data, so the call's refusal links them", async () => {
		const refused = { cause: REFUSAL_CAUSE.mismatch, field: "digest", expected: "the request the person approved", stated: "another" } as const;
		const remedy = { do: REMEDY.call, step: "DelegationStepper-requestCallChallenge" } as const;
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(stubVerifier({ verify: () => Promise.resolve({ ok: false, error: "the request changed", refused, remedy }) }));
		const carried = await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), NOBODY);
		expect(carried.cause).toEqual({ refused, remedy });
	});

	it("carries the audience of a narrowed capability, and omits it for a capability over its root's target", async () => {
		const CIRCLE = "http://site.test:8123/federation/actors/circle";
		const reaching = (audience?: string): IAuthorityVerifier =>
			stubVerifier({
				verify: async (evidence) => {
					const verdict = await readerVerifier().verify(evidence);
					return verdict.ok && audience !== undefined ? { ...verdict, audience } : verdict;
				},
			});
		const carriedBy = async (verifier: IAuthorityVerifier) => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(verifier);
			return await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), NOBODY);
		};
		expect((await carriedBy(reaching(CIRCLE))).audience).toBe(CIRCLE);
		expect(await carriedBy(reaching()), "a site's capability").not.toHaveProperty("audience");
	});

	it("carries a verdict's caveats to the call its steps run in, which refuses an opening a caveat doesn't admit (review C2)", async () => {
		const LOOPBACK: TOpeningCaveat = { type: CAVEAT_TYPE.host, host: ["127.0.0.1"] };
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(
			stubVerifier({
				verify: async (evidence) => {
					const verdict = await readerVerifier().verify(evidence);
					return verdict.ok ? { ...verdict, caveats: [LOOPBACK] } : verdict;
				},
			}),
		);
		const carried = await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), NOBODY);
		expect(carried.caveats).toEqual([LOOPBACK]);
		const caller = boundaryCaller({ delegateOf: () => READER }, carried);
		if ("refused" in caller) throw new Error(caller.refused);
		const opening = { action: CAVEATED_ACTION.listen, what: "the web server for a caller", host: "0.0.0.0", port: 8080 };
		expect(() => runInCall(callerAt(caller), () => admitOpening(opening))).toThrow(openingOutsideCaveatRefusal(opening, LOOPBACK));
		expect(() => runInCall(callerAt(caller), () => admitOpening({ ...opening, host: "127.0.0.1" }))).not.toThrow();
	});

	it("confines a caller whose capability targets a record's address to that record, on a request of any path, and its envelope only narrows the records", async () => {
		const NAMED = { label: "Note", id: "n1" };
		const authority = new SessionAuthority(actualityClock(), () => NAMED.label);
		authority.registerVerifier(
			stubVerifier({
				verify: async (evidence) => {
					const verdict = await readerVerifier().verify(evidence);
					return verdict.ok
						? { ...verdict, allowedAction: [ACTION, readAction(Access.confidential)], invocationTarget: `https://a.example${RECORDS_PATH}note/${NAMED.id}` }
						: verdict;
				},
			}),
		);
		const carried = await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), NOBODY);
		expect(carried.records).toEqual([NAMED]);
		const calledWith = (records?: readonly (typeof NAMED)[]) => boundaryCaller({ delegateOf: () => READER }, carried, undefined, records === undefined ? {} : { records });
		const caller = calledWith();
		if ("refused" in caller) throw new Error(caller.refused);
		expect(runInCall(callerAt(caller), () => callConfinement())).toEqual({ records: [NAMED] });
		expect(calledWith([NAMED])).toMatchObject({ records: [NAMED] });
		expect(calledWith([]), "an envelope that names none of them").toMatchObject({ records: [] });
		expect(calledWith([{ label: "Ledger", id: "secret" }]), "an envelope that names a record the capability doesn't").toHaveProperty("refused");
	});

	it("bounds what a call sends by what the turn its envelope states opened at, though the call itself reads at a narrower level", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const turn = aTurn(Access.confidential);
		const caller = boundaryCaller({ delegateOf: () => READER }, await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), PUBLIC_SITE), undefined, { turn });
		if ("refused" in caller) throw new Error(caller.refused);
		expect(await runInCall(callerAt(caller), () => runReadingAt(Access.unrestricted, () => Promise.resolve(turnBound())))).toEqual(turn);
	});

	it("refuses a call without a proof that acts and states a model's turn, and keeps the turn of one that reads", async () => {
		const turn = aTurn(Access.unrestricted);
		const unproved = await grantedCapabilityForRequest(undefined, runtimeWith(new SessionAuthority(actualityClock())), PUBLIC_SITE);
		const calledAs = (asks?: "read" | "act") => boundaryCaller({ delegateOf: () => undefined }, unproved, undefined, { turn, asks });
		for (const asks of ["act", undefined] as const) expect(calledAs(asks), String(asks)).toEqual({ refused: UNPROVED_TURN });
		expect(calledAs("read")).toMatchObject({ turn });
	});

	it("grants what the deployment allows without a delegation beside what a proof invokes", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		expect((await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(authority), PUBLIC_SITE)).allowedAction).toEqual([READ_PUBLIC, ACTION]);
	});

	it("refuses a request whose proof fails, without granting an action or naming a principal", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const carried = await grantedCapabilityForRequest(signedRequest("note.revoke"), runtimeWith(authority), PUBLIC_SITE);
		expect(carried.refused, "the request is refused, with the verifier's reason").toBe(authorityFailedVerification("not this one"));
		expect(carried.allowedAction, "a refused proof doesn't allow an action, even one that doesn't need a delegation").toEqual([]);
		expect(carried.principal, "and a refusal doesn't name an acting principal").toBeUndefined();
	});

	it("refuses a request whose verifier reads a store that closes as the instance's stop, and lets another throw of the verifier propagate", async () => {
		const throwing = (thrown: Error): SessionAuthority => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(stubVerifier({ verify: () => Promise.reject(thrown) }));
			return authority;
		};
		const closing = await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(throwing(new StoreClosingError("the read of a chain"))), NOBODY);
		expect([closing.refused, closing.allowedAction]).toEqual([STORE_CLOSING_REFUSAL, []]);
		const broken = new Error("the verifier broke");
		await expect(grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(throwing(broken)), NOBODY)).rejects.toBe(broken);
	});

	it("refuses a request presenting a proof that the runtime can't verify", async () => {
		const carried = await grantedCapabilityForRequest(signedRequest(ACTION), runtimeWith(new SessionAuthority(actualityClock())), NOBODY);
		expect(carried.refused).toBe(NO_PROOF_VERIFIER);
	});

	it("holds what doesn't need a delegation and doesn't name a principal for a request that doesn't present authority, whatever else it carries", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const presentingNothing = { method: "POST", url: "http://site.test:8123/rpc/x", headers: { authorization: "Bearer tkn" } };
		expect(await grantedCapabilityForRequest(presentingNothing, runtimeWith(authority), NOBODY), "a secret it carries isn't authority").toEqual({ allowedAction: [], held: [] });
		expect(await grantedCapabilityForRequest(presentingNothing, runtimeWith(authority), PUBLIC_SITE), "and anyone may read a public site").toEqual({
			allowedAction: [READ_PUBLIC],
			held: [READ_PUBLIC],
			untilWithdrawn: PUBLIC_SITE.withdrawn,
		});
	});

	it("doesn't hold what a caller holds without a delegation for a page of another site sending through a reader's browser, where a proof still does", async () => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const fromAnotherSite = { host: "site.test:8123", origin: "https://elsewhere.example" };
		const unproven = { method: "POST", url: "http://site.test:8123/rpc/x", headers: fromAnotherSite };
		expect(await grantedCapabilityForRequest(unproven, runtimeWith(authority), PUBLIC_SITE), "another site's page isn't the caller").toEqual({ allowedAction: [], held: [] });
		const retrieved = { method: "GET", url: "http://site.test:8123/pub/image.png", headers: { host: "site.test:8123", "sec-fetch-site": "cross-site" } };
		const readsPublic = { allowedAction: [READ_PUBLIC], held: [READ_PUBLIC], untilWithdrawn: PUBLIC_SITE.withdrawn };
		for (const allowed of [PUBLIC_SITE, { ...PUBLIC_SITE, allowedWithoutDelegation: ["*"] }, { ...PUBLIC_SITE, allowedWithoutDelegation: [readAction(Access.confidential)] }])
			expect(await grantedCapabilityForRequest(retrieved, runtimeWith(authority), allowed), "another site's page loads what everyone reads, and no more").toEqual(readsPublic);
		expect(await grantedCapabilityForRequest(retrieved, runtimeWith(authority), NOBODY), "where the deployment lets everyone read it").toEqual({ allowedAction: [], held: [] });
		const ofThisSite = { ...unproven, headers: { host: "site.test:8123", origin: "http://site.test:8123" } };
		expect((await grantedCapabilityForRequest(ofThisSite, runtimeWith(authority), PUBLIC_SITE)).allowedAction, "a page of this site is").toEqual([READ_PUBLIC]);
		const proven = { ...signedRequest(ACTION), headers: { ...signedRequest(ACTION).headers, ...fromAnotherSite } };
		expect((await grantedCapabilityForRequest(proven, runtimeWith(authority), PUBLIC_SITE)).allowedAction, "a page can't sign, so a proof is its caller's").toContain(READ_PUBLIC);
	});
});

/** The signature a proxy would state for `url` under `secret`. */
const attested = (url: string, secret: string): string => createHmac("sha256", secret).update(url).digest("hex");
const PROXY_URL = "https://site.test/rpc/ApprovalStepper-grant";
/** The addresses the verifier below checked a proof against, in the order the requests reached it. */
const covered: string[] = [];
/** `readerVerifier`, which records the address each proof was covered by before its verdict. */
const trackingVerifier = (): IAuthorityVerifier => {
	const reader = readerVerifier();
	return stubVerifier({
		verify: (evidence: TAuthorityEvidence): Promise<TVerdict> => {
			covered.push(evidence.kind === "request" ? evidence.url : "unproven");
			return reader.verify(evidence);
		},
	});
};
const runtimeTracking = (): TRuntime => {
	const authority = new SessionAuthority(actualityClock());
	authority.registerVerifier(trackingVerifier());
	return runtimeWith(authority);
};
const SHARED = { ...OPEN_SERVING, originalUrlSecret: "shared" };
const attestation = (url: string, sig: string) => ({ ...signedRequest(ACTION), headers: { ...signedRequest(ACTION).headers, "x-original-url": url, "x-original-url-sig": sig } });

describe("the address a proof covers", () => {
	it("verifies the proof against the attested address where the signature matches the deployment's secret", async () => {
		const carried = await grantedCapabilityForRequest(attestation(PROXY_URL, attested(PROXY_URL, "shared")), runtimeTracking(), SHARED);
		expect(covered.at(-1), "the proof is covered by the address the caller used, not the one the proxy forwarded").toBe(PROXY_URL);
		expect(carried.held).toEqual([ACTION, "note.deny"]);
		expect(carried.principal).toBe(READER);
	});

	it("refuses an attestation made under another secret, and one whose signature is malformed, or stated without the address it signs", async () => {
		const forged = await grantedCapabilityForRequest(attestation(PROXY_URL, attested(PROXY_URL, "another-secret")), runtimeTracking(), SHARED);
		expect(forged.refused).toBe(SIGNATURE_MISMATCH);
		const malformed = await grantedCapabilityForRequest(attestation(PROXY_URL, "zzzz"), runtimeTracking(), SHARED);
		expect(malformed.refused, "non-hex text can't truncate into a partial digest").toBe(SIGNATURE_NOT_DIGEST);
		const truncated = await grantedCapabilityForRequest(attestation(PROXY_URL, attested(PROXY_URL, "shared").slice(0, 62)), runtimeTracking(), SHARED);
		expect(truncated.refused, "a short hex string isn't a digest either").toBe(SIGNATURE_NOT_DIGEST);
		const withoutUrl = await grantedCapabilityForRequest(
			{ ...signedRequest(ACTION), headers: { ...signedRequest(ACTION).headers, "x-original-url-sig": attested(PROXY_URL, "shared") } },
			runtimeTracking(),
			SHARED,
		);
		expect(withoutUrl.refused).toBe(SIGNATURE_WITHOUT_ADDRESS);
	});

	it("refuses a request whose proxy attestation arrives at a server without a secret", async () => {
		const carried = await grantedCapabilityForRequest(attestation(PROXY_URL, attested(PROXY_URL, "other-deployment")), runtimeTracking(), NOBODY);
		expect(carried.refused, "a server that can't check the attestation refuses the request rather than ignoring it").toBe(
			"the request has an original-URL header, but this server has no original-URL secret configured to check it with",
		);
	});

	it("serves the forwarded address where both attestation headers are absent", async () => {
		const forwarded = signedRequest(ACTION);
		const carried = await grantedCapabilityForRequest(forwarded, runtimeTracking(), SHARED);
		expect(covered.at(-1), "without an attestation, what the proxy forwarded is what the proof covers").toBe(forwarded.url);
		expect(carried.held).toEqual([ACTION, "note.deny"]);
	});
});

describe("a route that requires an action", () => {
	/** A route serving only a request that allows the action, at a deployment allowing `allowed` without a delegation. */
	const held = (allowed: string[]) => {
		const authority = new SessionAuthority(actualityClock());
		authority.registerVerifier(readerVerifier());
		const app = new Hono();
		app.get("/held/*", requiring(ACTION, runtimeWith(authority), serving(allowed)), (c) => c.text("held"));
		return (headers: Record<string, string> = {}) => app.request("http://site.test:8123/held/one", { headers });
	};

	it("serves a request whose proof allows the action, or a request that doesn't present authority where the deployment allows it", async () => {
		expect(await (await held([])(signedRequest(ACTION).headers)).text()).toBe("held");
		expect((await held([ACTION])()).status).toBe(200);
	});

	it("refuses a request that doesn't present authority, and one whose proof fails, 403, naming why, so a browser keeps its sign-in", async () => {
		const unproven = await held([])();
		expect(unproven.status).toBe(403);
		expect(await unproven.json()).toEqual(unprovenRefusal("/held/one"));
		const ownKeyOnly = await held([])(signedRequest(DELEGATIONS_READ_ACTION).headers);
		expect(await ownKeyOnly.json(), "a key without a delegated action receives the refusal of a caller without a proof").toEqual(unprovenRefusal("/held/one"));
		const failed = await held([])(signedRequest("note.revoke").headers);
		expect(failed.status).toBe(REFUSED_INVOCATION);
		expect(await failed.json()).toEqual({ error: "/held/one: the presented authority failed verification: not this one", remedy: RELOAD.authority, verdict: VERDICT.unknown });
	});
});

describe("a call held open under an authority", () => {
	it("ends where actuality let go of its authority after the call was allowed, as between features", () => {
		const { runtime } = getDefaultWorld();
		const ended: string[] = [];
		const restsOn: TRestsOn = { capabilities: [], controllers: [], delegators: [], delegation: { label: "Capability", id: "urn:test" }, holder: "prov:SoftwareAgent" };
		endWhenLapsed(runtime, { restsOn }, new AbortController().signal, (reason) => ended.push(reason));
		expect(ended).toEqual([AUTHORITY_GONE]);
	});

	it("ends once what every visitor may do is withdrawn, where the caller may do it as a visitor alone", async () => {
		const visitors = new VisitorAccess();
		visitors.set(VISITORS_READ.unrestricted);
		const site = { ...OPEN_SERVING, allowedWithoutDelegation: visitors.allowed, withdrawn: visitors.withdrawn };
		const verifying = (allowedAction: string[]) => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(stubVerifier({ verify: () => Promise.resolve({ ok: true, principal: READER, allowedAction, invoked: ACTION }) }));
			return runtimeWith(authority);
		};
		const signed = signedRequest(ACTION);
		const callers = {
			visitor: await grantedCapabilityForRequest({ ...signed, headers: {} }, verifying([]), site),
			"holds another action": await grantedCapabilityForRequest(signed, verifying([ACTION]), site),
			"holds the read": await grantedCapabilityForRequest(signed, verifying([ACTION, READ_PUBLIC]), site),
		};
		const ended: string[] = [];
		for (const [caller, authority] of Object.entries(callers))
			endWhenLapsed(getDefaultWorld().runtime, authority, new AbortController().signal, (reason) => ended.push(`${caller}: ${reason}`));
		expect(ended).toEqual([]);
		visitors.set(VISITORS_READ.none);
		expect(ended).toEqual(["visitor", "holds another action"].map((caller) => `${caller}: ${VISITOR_ACCESS_WITHDRAWN}`));
	});
});

describe("who is acting", () => {
	const world = getDefaultWorld();

	it("is whoever proved themselves at the boundary this call came through", async () => {
		await runInCall({ ...callOfTest(), principal: READER, step: undefined }, () => {
			expect(actingPrincipal(world)).toBe(READER);
			return Promise.resolve();
		});
	});

	it("is whoever actuality acts as where the call didn't present a proof, and does not outlast the call that proved it", async () => {
		const ownWorld = getDefaultWorld();
		ownWorld.runtime.keys = { ...ownWorld.runtime.keys, principal: "did:site:0" };
		await runInCall({ ...callOfTest(), principal: READER, step: undefined }, () => {
			expect(actingPrincipal(ownWorld), "a proof about this call speaks for it").toBe(READER);
			return Promise.resolve();
		});
		expect(actingPrincipal(ownWorld), "and actuality is itself again once the call is over").toBe("did:site:0");
	});
});
