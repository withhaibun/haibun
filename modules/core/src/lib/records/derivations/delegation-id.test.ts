import { describe, expect, it } from "vitest";
import { CAPABILITY_IDENTITY, CAPABILITY_LABEL, EVERY_ACTION, newProofNonce } from "../../domains/actions.js";
import { delegationIdOf } from "./delegation-id.js";
import { identifiedBy } from "./record-id.js";
import { Access } from "../../domains/access-levels.js";

const DELEGATION = {
	parentCapability: "urn:zcap:root:https%3A%2F%2Fsite.test",
	controller: "did:key:z6MkTurn",
	invocationTarget: "https://site.test",
	expires: "2027-01-01T00:00:00Z",
};
const DELEGATOR = "did:key:z6MkPage";
const NONCE = "bm9uY2Utb2YtYS1wcm9vZg";

describe("a delegation's id", () => {
	it("is the id its record's identity gives from the record a store holds of it, which states the key that signed it and its proof's nonce", () => {
		const record = { ...DELEGATION, delegator: DELEGATOR, nonce: NONCE, allowedAction: [`Read:${Access.confidential}`] };
		expect(delegationIdOf({ ...DELEGATION, allowedAction: [`Read:${Access.confidential}`] }, [`Read:${Access.confidential}`], DELEGATOR, NONCE)).toBe(
			identifiedBy(CAPABILITY_LABEL, CAPABILITY_IDENTITY, record),
		);
		expect(delegationIdOf(DELEGATION, [EVERY_ACTION], DELEGATOR, NONCE), "a document that leaves out allowedAction is keyed by the actions its signer states").toBe(
			identifiedBy(CAPABILITY_LABEL, CAPABILITY_IDENTITY, { ...record, allowedAction: [EVERY_ACTION] }),
		);
	});

	it("differs where another key signs the same terms, or the same key signs them again in the same millisecond", () => {
		expect(delegationIdOf(DELEGATION, [EVERY_ACTION], "did:key:z6MkOther", NONCE)).not.toBe(delegationIdOf(DELEGATION, [EVERY_ACTION], DELEGATOR, NONCE));
		expect(delegationIdOf(DELEGATION, [EVERY_ACTION], DELEGATOR, newProofNonce())).not.toBe(delegationIdOf(DELEGATION, [EVERY_ACTION], DELEGATOR, newProofNonce()));
	});

	it("is the id a root states, which ZCAP-LD derives from its target", () => {
		expect(identifiedBy(CAPABILITY_LABEL, CAPABILITY_IDENTITY, { id: DELEGATION.parentCapability, controller: DELEGATOR, invocationTarget: DELEGATION.invocationTarget })).toBe(
			DELEGATION.parentCapability,
		);
	});
});
