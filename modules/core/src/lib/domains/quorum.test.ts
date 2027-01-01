import { describe, expect, it } from "vitest";
import {
	AGENTS_UNCOUNTED,
	ATTESTER_KINDS_UNSTATED,
	declareQuorum,
	DeclaredQuorumSchema,
	eligibleAttesters,
	invokedOnly,
	isReachable,
	StatedQuorumSchema,
	StatedQuorumTextSchema,
	twoQuorumsRefusal,
	UNCOUNTED_QUORUM,
	type TDeclaredQuorum,
} from "./quorum.js";
import { HOLDER_KIND } from "./caveats.js";
import { ActionSchema } from "./actions.js";
import { getDefaultWorld } from "../test/lib.js";
import { causeSaid, REFUSAL_CAUSE, RefusalCauseSchema } from "./refusal.js";
import { Access } from "./access-levels.js";

const COUNTED = { required: 2, attesterKinds: [HOLDER_KIND.person], agentKeys: [] };
const QUORUM = { ...COUNTED, actions: ["Issuer:issue"], invokeStep: "Autonomic-invokeGranted", proposeStep: "Autonomic-proposeChange" };

/** The messages of the issues a stated quorum's parse returns. */
const issuesOf = (stated: Record<string, unknown>) => StatedQuorumSchema.safeParse(stated).error?.issues.map(({ message }) => message);

describe("a stated quorum", () => {
	const [keiko, reviewer] = ["did:key:keiko", "did:key:reviewer"];
	it("states the kinds of attester it counts where it counts any, with no default", () => {
		expect(issuesOf(COUNTED)).toBeUndefined();
		expect(issuesOf({ ...COUNTED, attesterKinds: [] })).toEqual([ATTESTER_KINDS_UNSTATED]);
		expect(StatedQuorumSchema.safeParse({ required: 2, agentKeys: [] }).success).toBe(false);
		expect(issuesOf({ ...COUNTED, attesterKinds: ["prov:Organization"] })).toHaveLength(1);
		expect(StatedQuorumTextSchema.parse(JSON.stringify(UNCOUNTED_QUORUM))).toEqual(UNCOUNTED_QUORUM);
	});
	it("names agent keys only where it counts software agents", () => {
		expect(issuesOf({ ...COUNTED, agentKeys: [reviewer] })).toEqual([AGENTS_UNCOUNTED]);
		expect(issuesOf({ ...COUNTED, attesterKinds: [HOLDER_KIND.agent], agentKeys: [reviewer] })).toBeUndefined();
	});
	it("is reached by the owners where it counts persons, and by the agents it names, each once", () => {
		const both = { required: 2, attesterKinds: [HOLDER_KIND.person, HOLDER_KIND.agent], agentKeys: [reviewer, reviewer] };
		expect([...eligibleAttesters(COUNTED, [keiko, keiko])]).toEqual([keiko]);
		expect([...eligibleAttesters({ ...both, attesterKinds: [HOLDER_KIND.agent] }, [keiko])]).toEqual([reviewer]);
		expect([...eligibleAttesters(both, [keiko])]).toEqual([keiko, reviewer]);
	});
	it("is reachable where as many distinct attesters as it requires can attest, and where it counts none", () => {
		expect(isReachable(COUNTED, [keiko, keiko]), "one person's key stated twice").toBe(false);
		expect(isReachable({ ...COUNTED, attesterKinds: [HOLDER_KIND.person, HOLDER_KIND.agent], agentKeys: [reviewer] }, [keiko])).toBe(true);
		expect(isReachable(UNCOUNTED_QUORUM, [])).toBe(true);
	});
});

describe("a declared quorum", () => {
	it("lists actions that each name one action, and none at a quorum of 1", () => {
		expect(DeclaredQuorumSchema.safeParse(QUORUM).success).toBe(true);
		for (const action of ["*", "Issuer:*", `Read:${Access.confidential}`]) expect(DeclaredQuorumSchema.safeParse({ ...QUORUM, actions: [action] }).success, action).toBe(false);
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
