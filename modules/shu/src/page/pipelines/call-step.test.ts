/**
 * A call refused without the person's approval of that very request is signed again without being sent, held by the instance under
 * a challenge, and linked by the approval page's address at that challenge alone. A delegation the instance doesn't sign is signed by
 * the key that controls its parent, and recorded by the remedy's step.
 */
import { describe, expect, it } from "vitest";
import {
	APPROVAL_REQUEST_PARAM,
	APPROVE_FRAGMENT,
	CREDENTIAL_PARAM,
	DELEGATION_PARAM,
	REMEDY,
	RpcCallSchema,
	type TApproveCall,
	type TDelegate,
	type TSign,
} from "@haibun/core/lib/rpc-wire.js";
import { DELEGATION_PURPOSE } from "@haibun/core/lib/domains/actions.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { TestConduit } from "../../test/setup.js";
import { heldForApproval, issuingCall, recordingCall, type TCallScope } from "./call-step.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const REMEDY_APPROVE: TApproveCall = { do: REMEDY.approve, step: stepMethodName("Holder", "holdForApproval"), page: "/approve" };
const GRANT = { method: stepMethodName("Quorum", "grant"), params: { noteId: "urn:note:1" } };

describe("heldForApproval", () => {
	it("holds the signed call by the remedy's step, unsent, and links the approval page at the challenge alone", async () => {
		const called: { method: string; params: Record<string, unknown> }[] = [];
		const conduit = new TestConduit((method, params) => (called.push({ method, params }), { challenge: "Y2hhbGxlbmdl" }));
		const scope: TCallScope = {
			steps: () => Promise.resolve({ steps: [], declared: [], domains: {}, concerns: buildConcernCatalog({}, []), predicates: [] }),
			conduit: () => conduit,
			carried: () => undefined,
		};
		const address = await heldForApproval(scope, GRANT, REMEDY_APPROVE);
		expect(address).toBe(`/approve#${APPROVE_FRAGMENT}=Y2hhbGxlbmdl`);
		expect(
			called.map(({ method }) => method),
			"the refused step isn't sent again; only the remedy's step is called",
		).toEqual([REMEDY_APPROVE.step]);
		const held = RpcCallSchema.parse(JSON.parse(String(called[0]?.params[APPROVAL_REQUEST_PARAM])));
		expect(JSON.parse(held.init.body)).toMatchObject(GRANT);
	});
});

describe("recordingCall", () => {
	it("calls the delegate remedy's step with the delegation the parent's controller signed", async () => {
		const remedy: TDelegate = {
			do: REMEDY.delegate,
			step: stepMethodName("Delegation", "record"),
			parent: { id: "urn:zcap:root:x", controller: "did:key:zPage", invocationTarget: "https://x.example" },
			delegation: { controller: "did:key:zChild", invocationTarget: "https://x.example/a", expires: "2099-01-01T00:00:00Z" },
		};
		const signed = { ...remedy.delegation, id: "urn:uuid:child", proof: { proofPurpose: DELEGATION_PURPOSE } };
		expect(await recordingCall(remedy, () => Promise.resolve(signed))).toEqual({ method: remedy.step, params: { [DELEGATION_PARAM]: JSON.stringify(signed) } });
	});
});

describe("issuingCall", () => {
	it("calls the sign remedy's step with the credential its issuer signed", async () => {
		const remedy: TSign = { do: REMEDY.sign, step: stepMethodName("Credentials", "record"), credential: { issuer: "did:key:zPage", id: "urn:uuid:worker" }, nonce: "nonce-1" };
		const signed = { ...remedy.credential, proof: { proofPurpose: "assertionMethod", nonce: remedy.nonce } };
		expect(await issuingCall(remedy, () => Promise.resolve(signed))).toEqual({ method: remedy.step, params: { [CREDENTIAL_PARAM]: JSON.stringify(signed) } });
	});
});
