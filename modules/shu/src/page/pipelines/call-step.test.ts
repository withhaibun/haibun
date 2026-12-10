/**
 * A call refused without the person's approval of that very request is signed again without being sent, held by the instance under
 * a challenge, and linked by the approval page's address at that challenge alone.
 */
import { describe, expect, it } from "vitest";
import { APPROVAL_REQUEST_PARAM, APPROVE_FRAGMENT, REMEDY, RpcCallSchema, type TApproveCall } from "@haibun/core/lib/rpc-wire.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { TestConduit } from "../../test/setup.js";
import { heldForApproval, type TCallScope } from "./call-step.js";

const REMEDY_APPROVE: TApproveCall = { do: REMEDY.approve, step: "Holder-holdForApproval", page: "/approve" };
const GRANT = { method: "Quorum-grant", params: { noteId: "urn:note:1" } };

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
