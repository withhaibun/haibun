import { describe, expect, it } from "vitest";
import { declareQuorum, DeclaredQuorumSchema, invokedOnly, twoQuorumsRefusal, type TDeclaredQuorum } from "./quorum.js";
import { ActionSchema } from "./actions.js";
import { getDefaultWorld } from "../test/lib.js";
import { causeSaid, REFUSAL_CAUSE, RefusalCauseSchema } from "./refusal.js";

const QUORUM = { required: 2, actions: ["Issuer:issue"], invokeStep: "Autonomic-invokeGranted", proposeStep: "Autonomic-proposeChange" };

describe("a declared quorum", () => {
	it("lists actions that each name one action, and none at a quorum of 1", () => {
		expect(DeclaredQuorumSchema.safeParse(QUORUM).success).toBe(true);
		for (const action of ["*", "Issuer:*", "Read:private"]) expect(DeclaredQuorumSchema.safeParse({ ...QUORUM, actions: [action] }).success, action).toBe(false);
		expect(DeclaredQuorumSchema.safeParse({ ...QUORUM, required: 1 }).success).toBe(false);
		expect(DeclaredQuorumSchema.safeParse({ ...QUORUM, required: 1, actions: [] }).success).toBe(true);
		expect(DeclaredQuorumSchema.safeParse({ ...QUORUM, required: 0, actions: [] }).success).toBe(false);
		expect(DeclaredQuorumSchema.safeParse({ ...QUORUM, invokedBy: "Note:grant" }).success).toBe(false);
	});
	it("lists the actions that run only as an invoked change request's call", () => {
		const quorum = DeclaredQuorumSchema.parse(QUORUM);
		expect(invokedOnly(quorum, ActionSchema.parse("Issuer:issue"))).toBe(true);
		expect(invokedOnly(quorum, ActionSchema.parse("Issuer:notify"))).toBe(false);
	});
	it("is declared once: the same quorum again is kept, and another is refused", () => {
		const { runtime } = getDefaultWorld();
		const quorum = DeclaredQuorumSchema.parse(QUORUM);
		declareQuorum(runtime, quorum);
		declareQuorum(runtime, quorum);
		expect(runtime.quorum).toEqual(quorum);
		const other: TDeclaredQuorum = { ...quorum, actions: [] };
		expect(() => declareQuorum(runtime, other)).toThrow(twoQuorumsRefusal(quorum, other));
		expect(runtime.quorum).toEqual(quorum);
	});

	it("is refused with the cause quorum, which names the record, the quorum and who attested", () => {
		const refused = { cause: REFUSAL_CAUSE.quorum, record: { persistedAs: "Proposal", id: "p1" }, required: 2, attested: ["did:key:keiko"] };
		expect(causeSaid(RefusalCauseSchema.parse(refused))).toBe("Proposal:p1 needs a quorum of 2, and only did:key:keiko attested");
		expect(causeSaid(RefusalCauseSchema.parse({ ...refused, attested: [] }))).toBe(
			"Proposal:p1 needs a quorum of 2, and no principal that is allowed the grant action has attested",
		);
		expect(RefusalCauseSchema.safeParse({ ...refused, required: 0 }).success, "a quorum of at least 1").toBe(false);
	});
});
