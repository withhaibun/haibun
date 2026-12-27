/**
 * A delegation an instance doesn't sign, since the page's key controls its parent, is signed by the page with its key (a delegate remedy):
 * the page signs the remedy's delegation as a child of the remedy's parent, stating the id its record's identity gives, and refuses a parent
 * another key controls, naming both keys, without signing.
 */
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { delegationIdOf } from "@haibun/core/lib/records/derivations/delegation-id.js";
import type { TDelegate, TSign } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { forgetPageAuthority, openPageAuthority } from "../../controllers/page-authority-controller.js";
import { authorityScope } from "../../root.js";
import type { TDelegationSigner } from "../ports.js";
import { PageDelegation } from "./delegate.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const ROOT = "urn:zcap:root:https%3A%2F%2Fprovince.example%2Feducation";
const delegation = {
	controller: "did:web:school.example",
	invocationTarget: "https://province.example/education/region-y",
	allowedAction: ["education:enroll"],
	expires: "2028-06-30T00:00:00Z",
};
const remedyFor = (controller: string): TDelegate => ({
	do: REMEDY.delegate,
	step: stepMethodName("DelegationStepper", "recordDelegation"),
	parent: { id: ROOT, controller, invocationTarget: "https://province.example/education" },
	delegation,
});

/** A signer that returns the document it is given with the parent and the nonce it signed under, and keeps each call. */
const recordingSigner = () => {
	const signed: { document: Record<string, unknown>; parent: Record<string, unknown>; controller: string; nonce: string }[] = [];
	const signer: TDelegationSigner = {
		sign: (document, parent, key, nonce) => (signed.push({ document, parent, controller: key.controller, nonce }), Promise.resolve(document)),
		signCredential: (credential, key, nonce) => (signed.push({ document: credential, parent: {}, controller: key.controller, nonce }), Promise.resolve(credential)),
	};
	return { signer, signed };
};

afterEach(() => forgetPageAuthority());

describe("a delegate remedy's delegation", () => {
	it("is signed by the page's key as a child of the remedy's parent, stating the id its record's identity gives", async () => {
		const { controller } = await openPageAuthority(() => Promise.resolve({ delegations: [] }), []);
		const { signer, signed } = recordingSigner();
		const document = await new PageDelegation(authorityScope(), signer).signRemedied(remedyFor(controller));
		const [call] = signed;
		const child = { ...delegation, parentCapability: ROOT };
		expect(call?.parent.id).toBe(ROOT);
		expect(call?.controller).toBe(controller);
		expect(document).toEqual({ id: delegationIdOf(child, delegation.allowedAction, controller, String(call?.nonce)), ...child });
	});

	it("is refused, naming both keys, where another key controls the parent, and the page doesn't sign", async () => {
		const { controller } = await openPageAuthority(() => Promise.resolve({ delegations: [] }), []);
		const { signer, signed } = recordingSigner();
		await expect(new PageDelegation(authorityScope(), signer).signRemedied(remedyFor("did:key:zOther"))).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "controller", expected: "did:key:zOther", stated: controller },
		});
		expect(signed).toEqual([]);
	});
});

describe("a sign remedy's credential", () => {
	const issued = (issuer: string): TSign => ({ do: REMEDY.sign, step: stepMethodName("Credentials", "record"), credential: { issuer, id: "urn:uuid:worker" }, nonce: "nonce-1" });

	it("is signed by the page's key, its proof stating the nonce the remedy gives", async () => {
		const { controller } = await openPageAuthority(() => Promise.resolve({ delegations: [] }), []);
		const { signer, signed } = recordingSigner();
		await new PageDelegation(authorityScope(), signer).signIssuance(issued(controller));
		expect(signed).toEqual([{ document: { issuer: controller, id: "urn:uuid:worker" }, parent: {}, controller, nonce: "nonce-1" }]);
	});

	it("is refused, naming both keys, where another key is its issuer, and the page doesn't sign", async () => {
		const { controller } = await openPageAuthority(() => Promise.resolve({ delegations: [] }), []);
		const { signer, signed } = recordingSigner();
		await expect(new PageDelegation(authorityScope(), signer).signIssuance(issued("did:key:zOther"))).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "issuer", expected: controller, stated: "did:key:zOther" },
		});
		expect(signed).toEqual([]);
	});
});
