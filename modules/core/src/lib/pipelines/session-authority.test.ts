import { afterEach, describe, expect, it, vi } from "vitest";

import {
	NO_VERIFIER_FOR_REVOCATIONS,
	NO_VERIFIER_TO_VERIFY_EVIDENCE,
	SessionAuthority,
	audienceScopeReservedRefusal,
	invalidHoldExpiryRefusal,
	noSignerRefusal,
	unreadLimitsRefusal,
} from "./session-authority.js";
import { readingAt, requestInCall, runAuthorizedWith, runAsInstance, runInCall, runReadingAt } from "../domains/capability-context.js";
import { activeSitePrincipal } from "../domains/host-id.js";
import { runSigningAs } from "../domains/acting-party.js";
import { EVERY_ACTION, invokedUnheldRefusal, readAction, widening } from "../domains/actions.js";
import { AUTHORITY_CAPABILITIES } from "../domains/actions.js";
import { Access, LinkRelations } from "../domains/resources.js";
import { REFUSAL_CAUSE, RELOAD } from "../domains/refusal-terms.js";
import {
	COMPONENTS_PATH,
	componentPath,
	type IAuthorityVerifier,
	type TActingFor,
	type TAuthorityEvidence,
	type TOutgoingRequest,
	type TVerdict,
} from "../domains/authority-types.js";
import { FAKE_UNDELEGATED, stubVerifier } from "../test/fake-authority.js";
import { actualityClock } from "../actuality/root.js";
import { callOfTest, getDefaultWorld } from "../test/lib.js";
import { RECORDS_PATH } from "../domains/resource-identity.js";

describe("SessionAuthority", () => {
	describe("evidence from outside this process", () => {
		const evidence: TAuthorityEvidence = { kind: "document", document: { id: "urn:cap:1" }, action: "read", target: "urn:res:1", presenter: { root: true } };

		it("refuses evidence when a verifier isn't registered, and doesn't verify it in this process", async () => {
			const authority = new SessionAuthority(actualityClock());
			const result = await authority.verifyEvidence(evidence);
			expect(result).toMatchObject({ ok: false, error: NO_VERIFIER_TO_VERIFY_EVIDENCE });
		});

		it("passes evidence to the registered verifier and returns the principal the verifier proved", async () => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION], principal: "did:example:holder" }) }));
			const result = await authority.verifyEvidence(evidence);
			expect(result).toEqual({ ok: true, allowedAction: [EVERY_ACTION], principal: "did:example:holder" });
		});

		it("refuses a chain that limits its use to whoever doesn't state that the gate reads its limits, and returns the limits to whoever does", async () => {
			const authority = new SessionAuthority(actualityClock());
			for (const limits of [{ steps: ["Notes-read"] }, { partOf: ["https://a.example/records/Turn/t1"] }]) {
				authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION], limits }) }));
				expect(await authority.verifyEvidence(evidence)).toEqual({ ok: false, error: unreadLimitsRefusal(limits) });
				expect(await authority.verifyEvidence({ kind: "request", method: "POST", url: "https://a.example/rpc", headers: {} }), "a signed request").toMatchObject({ ok: false });
				expect(await authority.verifyEvidence({ ...evidence, readsLimits: true })).toMatchObject({ ok: true, limits });
			}
		});

		it("refuses a verdict that doesn't list the actions its chain allows, or lists none, with a typed cause and a reload of authority as the remedy", async () => {
			const verdictOf = async (allowedAction: unknown) => {
				const authority = new SessionAuthority(actualityClock());
				authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: true, allowedAction }) as TVerdict }));
				return await authority.verifyEvidence(evidence);
			};
			const refusal = (issue: string) => ({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: LinkRelations.ALLOWED_ACTION.rel, issue }, remedy: RELOAD.authority });
			expect(await verdictOf(undefined), "a verdict without the field").toMatchObject(refusal("invalid_type"));
			expect(await verdictOf([]), "a verdict that lists no action").toMatchObject(refusal("too_small"));
		});

		it("refuses a verdict whose invoked action its chain's held actions don't allow, as a call that lacks the action, whatever its verifier compared", async () => {
			const verdictOf = async (allowedAction: string[], invoked: string) => {
				const authority = new SessionAuthority(actualityClock());
				authority.registerVerifier(stubVerifier({ verify: () => Promise.resolve({ ok: true, allowedAction, invoked }) }));
				return await authority.verifyEvidence(evidence);
			};
			expect(await verdictOf(["Pool:enter"], "Pool:leave")).toEqual({ ok: false, error: invokedUnheldRefusal("Pool:leave"), ...widening("Pool:leave") });
			expect(await verdictOf(["Pool:enter"], "Pool:*"), "an invoked action that allows a held one stands, and its request is allowed the held one").toMatchObject({ ok: true });
			expect(await verdictOf([EVERY_ACTION], "Pool:leave")).toMatchObject({ ok: true });
		});

		it("refuses an audience scope under the components' targets, in any letter case, since every audience is outside them", () => {
			const authority = new SessionAuthority(actualityClock());
			for (const route of [componentPath("inbox"), "/Components/inbox", COMPONENTS_PATH])
				expect(() => authority.registerAudienceScope(route, () => "https://a.example/actors/circle"), route).toThrow(audienceScopeReservedRefusal(route));
		});

		it("states the audience of a narrowed target that a registered scope names, and omits it for another narrowed path", async () => {
			const CIRCLE = "https://a.example/actors/circle";
			const narrowedTo = async (invocationTarget: string) => {
				const authority = new SessionAuthority(actualityClock());
				authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION], invocationTarget }) }));
				authority.registerAudienceScope("/actors/:identifier", (target) => (target === CIRCLE ? CIRCLE : undefined));
				return await authority.verifyEvidence(evidence);
			};
			expect(await narrowedTo(CIRCLE)).toEqual({ ok: true, allowedAction: [EVERY_ACTION], invocationTarget: CIRCLE, audience: CIRCLE });
			expect(await narrowedTo("https://a.example/reports"), "a path a capability narrows to").not.toHaveProperty("audience");
		});

		it("states the one record a narrowed target is the address of, no record for another address under the records' path, and omits them for another narrowed path", async () => {
			const narrowedTo = async (invocationTarget: string) => {
				const authority = new SessionAuthority(actualityClock(), (lowerLabel) => (lowerLabel === "note" ? "Note" : undefined));
				authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION], invocationTarget }) }));
				return await authority.verifyEvidence(evidence);
			};
			const records = `https://a.example${RECORDS_PATH}`;
			expect(await narrowedTo(`${records}note/n1`)).toMatchObject({ ok: true, records: [{ label: "Note", id: "n1" }] });
			for (const unnamed of ["note", "note/", "note/n1/content", "ledger/l1", "", "note/n1/../../ledger/l1"])
				expect(await narrowedTo(`${records}${unnamed}`), `a holder of a capability over ${unnamed} reads no confidential record`).toMatchObject({ ok: true, records: [] });
			expect(await narrowedTo("https://a.example/reports"), "a path a capability narrows to").not.toHaveProperty("records");
		});

		it("names no record for a record's address where it isn't given the types the instance declares", async () => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(stubVerifier({ verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION], invocationTarget: `https://a.example${RECORDS_PATH}note/n1` }) }));
			expect(await authority.verifyEvidence(evidence)).toMatchObject({ ok: true, records: [] });
		});

		it("verifies evidence and reads delegations without the read ceiling of the enclosing call", async () => {
			const authority = new SessionAuthority(actualityClock());
			const readAt: unknown[] = [];
			authority.registerVerifier(
				stubVerifier({
					verify: async () => (readAt.push(readingAt() ?? "unbounded"), { ok: true, allowedAction: [EVERY_ACTION] }),
					delegationsTo: async () => (readAt.push(readingAt() ?? "unbounded"), { delegations: [] }),
				}),
			);
			await runReadingAt(Access.unrestricted, async () => {
				await authority.verifyEvidence(evidence);
				await authority.delegationsTo("did:key:zHolder");
			});
			expect(readAt, "the verifier reads a chain and a key's delegations without a read ceiling").toEqual(["unbounded", "unbounded"]);
		});
	});

	describe("recording and revoking a delegation", () => {
		const AT = "2026-09-24T00:00:00.000Z";
		const UNRECORDED = "urn:cap:unrecorded";
		/** A verifier that records each act with its principal and its read level. */
		const recording = () => {
			const acts: Array<{ act: string; by: TActingFor; readAt: unknown }> = [];
			const verifier: IAuthorityVerifier = {
				verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION] }),
				delegationsTo: async () => ({ delegations: [] }),
				record: async (document, by) => (
					acts.push({ act: `record ${String(document.id)}`, by, readAt: readingAt() ?? "unbounded" }), { ok: true, id: String(document.id), at: AT }
				),
				revoke: async (id, by) => (acts.push({ act: `revoke ${id}`, by, readAt: readingAt() ?? "unbounded" }), { ok: true, id, at: AT }),
				revokedIn: async () => undefined,
				delegatedBy: async () => FAKE_UNDELEGATED,
			};
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(verifier);
			return { authority, acts };
		};

		it("acts for the root where the call holds every action and for the proved key where the call holds less, and reads as the instance", async () => {
			const { authority, acts } = recording();
			await runAuthorizedWith([EVERY_ACTION], () => authority.recordDelegation({ id: "urn:cap:owner" }));
			await runAuthorizedWith([AUTHORITY_CAPABILITIES.revoke, readAction(Access.unrestricted)], () =>
				runInCall({ ...callOfTest(), principal: "did:key:zLauncher", step: undefined }, () => runReadingAt(Access.unrestricted, () => authority.revoke("urn:cap:panel"))),
			);
			expect(acts).toEqual([
				{ act: "record urn:cap:owner", by: { root: true }, readAt: "unbounded" },
				{ act: "revoke urn:cap:panel", by: { root: false, controller: "did:key:zLauncher" }, readAt: "unbounded" },
			]);
		});

		it("refuses a caller that didn't prove a key and holds less than every action, and refuses where a verifier isn't registered", async () => {
			const { authority, acts } = recording();
			expect(await runAuthorizedWith([AUTHORITY_CAPABILITIES.delegate], () => authority.recordDelegation({ id: UNRECORDED }))).toEqual({
				ok: false,
				error: "a caller that didn't prove a key and holds less than every action doesn't record or revoke a delegation",
			});
			expect(acts).toEqual([]);
			expect(await new SessionAuthority(actualityClock()).revoke(UNRECORDED)).toEqual({ ok: false, error: "a verifier isn't registered to record or revoke a delegation" });
		});
	});

	describe("a call held open", () => {
		afterEach(() => vi.useRealTimers());

		it("ends when a capability it rests on is revoked and names that capability, and a call that rests on others stays open", () => {
			const authority = new SessionAuthority(actualityClock());
			const delegated = authority.holdWhile({ capabilities: ["urn:root", "urn:cap:extension"] });
			const other = authority.holdWhile({ capabilities: ["urn:root", "urn:cap:page"] });
			authority.revoked("urn:cap:extension");
			expect(delegated.signal.aborted).toBe(true);
			expect(delegated.signal.reason).toBe("urn:cap:extension was revoked");
			expect(other.signal.aborted, "resting on another capability").toBe(false);
			authority.revoked("urn:root");
			expect(other.signal.reason, "and on a revoked ancestor").toBe("urn:root was revoked");
		});

		it("ends when a revocation also ends a capability it rests on, as the verifier's records state, or where they can't be read", async () => {
			const authority = new SessionAuthority(actualityClock());
			const ended = new Set<string>();
			authority.registerVerifier(
				stubVerifier({
					verify: () => Promise.reject(new Error("the test presents no evidence")),
					revokedIn: (ids) => (ids.includes("urn:cap:unread") ? Promise.reject(new Error("the store is closed")) : Promise.resolve(ids.find((id) => ended.has(id)))),
				}),
			);
			const [paired, other, unread] = ["urn:cap:paired", "urn:cap:other", "urn:cap:unread"].map((id) => authority.holdWhile({ capabilities: [id] }).signal);
			ended.add("urn:cap:paired");
			authority.revoked("urn:cap:owner");
			await vi.waitFor(() => expect([paired, unread].map((signal) => signal?.aborted)).toEqual([true, true]));
			expect(paired?.reason).toBe("urn:cap:paired");
			expect(String(unread?.reason)).toContain("the store is closed");
			expect(other?.aborted).toBe(false);
		});

		it("ends when its authority expires after more than the longest setTimeout delay", () => {
			vi.useFakeTimers({ now: Date.parse("2026-01-01T00:00:00Z") });
			const authority = new SessionAuthority(actualityClock());
			const expires = "2026-02-01T00:00:00.000Z";
			const held = authority.holdWhile({ capabilities: ["urn:cap:1"], expires });
			vi.advanceTimersByTime(30 * 24 * 60 * 60 * 1000);
			expect(held.signal.aborted, "a day before it expires").toBe(false);
			vi.advanceTimersByTime(24 * 60 * 60 * 1000);
			expect(held.signal.reason).toBe(`the authority it rests on expired at ${expires}`);
			expect(authority.holdWhile({ capabilities: ["urn:cap:1"], expires }).signal.aborted, "one already expired ends at once").toBe(true);
		});

		it("doesn't end on a revocation after its release, and refuses an expiry that isn't a time", () => {
			const authority = new SessionAuthority(actualityClock());
			const held = authority.holdWhile({ capabilities: ["urn:cap:1"] });
			held.release();
			authority.revoked("urn:cap:1");
			expect(held.signal.aborted).toBe(false);
			expect(() => authority.holdWhile({ capabilities: ["urn:cap:1"], expires: "soon" })).toThrow(invalidHoldExpiryRefusal("soon"));
		});
	});

	describe("a chain read again at a nested step", () => {
		it("lapses once its expiry passed or a capability of it was revoked, as the verifier's records state, and holds otherwise", async () => {
			const authority = new SessionAuthority(actualityClock());
			authority.registerVerifier(
				stubVerifier({
					verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION] }),
					revokedIn: async (ids) => (ids.includes("urn:cap:revoked") ? "urn:cap:revoked was revoked" : undefined),
				}),
			);
			expect(await authority.lapsed({ capabilities: ["urn:cap:1"], expires: "2099-01-01T00:00:00.000Z" })).toBeUndefined();
			expect(await authority.lapsed({ capabilities: ["urn:cap:1"], expires: "2020-01-01T00:00:00.000Z" })).toBe("the authority it rests on expired at 2020-01-01T00:00:00.000Z");
			expect(await authority.lapsed({ capabilities: ["urn:root", "urn:cap:revoked"] })).toBe("urn:cap:revoked was revoked");
			await expect(new SessionAuthority(actualityClock()).lapsed({ capabilities: ["urn:cap:1"] }), "without a verifier").rejects.toThrow(NO_VERIFIER_FOR_REVOCATIONS);
		});
	});

	describe("authority this process presents elsewhere", () => {
		const request: TOutgoingRequest = { method: "POST", url: "http://peer.example/rpc/m", headers: { "content-type": "application/json" }, body: "{}" };

		it("refuses to sign when a signer isn't registered, and names the action and the URL", () => {
			expect(() => new SessionAuthority(actualityClock()).signRequest(request, "Peer:act", requestInCall())).toThrow(noSignerRefusal("Peer:act", request.url));
		});

		it("passes the request, the action and the caller it acts for to the registered invoker, and exposes its held signers", async () => {
			const authority = new SessionAuthority(actualityClock());
			expect(authority.signers()).toEqual([]);
			authority.registerInvoker({
				sign: (signed, action, act) => Promise.resolve({ ...signed.headers, "capability-invocation": `signed action="${action}" for ${JSON.stringify(act)}` }),
				signers: () => ["did:key:first", "did:key:second"],
			});
			expect(authority.signers()).toEqual(["did:key:first", "did:key:second"]);
			expect(await authority.signRequest(request, "Peer:act", { delegator: "did:a" })).toEqual({
				"content-type": "application/json",
				"capability-invocation": 'signed action="Peer:act" for {"delegator":"did:a"}',
			});
			const world = getDefaultWorld();
			const itself = activeSitePrincipal(world);
			expect(await runAsInstance(() => runSigningAs(world, { did: itself }, () => authority.signRequest(request, "Peer:act", requestInCall()))), "the key the call names").toEqual({
				"content-type": "application/json",
				"capability-invocation": `signed action="Peer:act" for {"signer":"${itself}"}`,
			});
		});
	});
});
