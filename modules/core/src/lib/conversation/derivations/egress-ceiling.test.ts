import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import { StatedRefusalError } from "../../domains/util.js";
import {
	CONTEXT_REFUSED_STATUS,
	contextAbove,
	contextRefusal,
	refuseContextAbove,
	refuseTurnAbove,
	type TContextRecord,
	type TEgressTarget,
	turnRefusal,
} from "./egress-ceiling.js";

const at = (id: string, accessLevel: TContextRecord["accessLevel"], audience?: string): TContextRecord => ({
	label: "Email",
	id,
	accessLevel,
	...(audience === undefined ? {} : { audience }),
});
const CIRCLE = "https://a.example/federation/actors/circle";
const target = (ceiling: TEgressTarget["ceiling"], audience?: string): TEgressTarget => ({ name: "the group Circle", ceiling, ...(audience === undefined ? {} : { audience }) });

describe("the egress rule of a conversation target", () => {
	it("admits a context whose records are each at or below the target's ceiling, an opened record leaving as a public one", () => {
		expect(contextAbove(target(Access.opened), [at("a", Access.public), at("b", Access.opened)])).toBeUndefined();
		expect(contextAbove(target(Access.public), [at("c", Access.opened)]), "a public target receives an opened record").toBeUndefined();
		expect(contextRefusal(target(Access.private), [at("c", Access.private)]), "a target without an audience receives each private record").toBeUndefined();
		expect(() => refuseContextAbove(target(Access.opened), [])).not.toThrow();
	});

	it("refuses a context that names a record above the ceiling, naming the record, its level and what to do next", () => {
		expect(contextAbove(target(Access.opened), [at("a", Access.opened), at("b", Access.private)])).toEqual(at("b", Access.private));
		expect(contextRefusal(target(Access.opened), [at("b", Access.private)])).toBe(
			"the group Circle receives records at opened, public, and the context names Email b, stored at private: remove the record from the context, or send the turn to a target that receives it",
		);
	});

	it("admits to an audience's target the private records posted in that audience alone, and each public and opened record", () => {
		const circle = target(Access.private, CIRCLE);
		expect(contextAbove(circle, [at("note", Access.private, CIRCLE), at("p", Access.public), at("o", Access.opened, "https://a.example/federation/actors/other")])).toBeUndefined();
		expect(contextAbove(circle, [at("mail", Access.private)]), "a private record outside any audience").toEqual(at("mail", Access.private));
		expect(contextRefusal(circle, [at("elsewhere", Access.private, "https://a.example/federation/actors/other")])).toContain(`and private records only from ${CIRCLE}`);
	});

	it("throws the refusal as a stated refusal with its status, which a route returns as it is", () => {
		let thrown: unknown;
		try {
			refuseContextAbove(target(Access.public), [at("d", Access.private)]);
		} catch (err) {
			thrown = err;
		}
		expect(thrown).toBeInstanceOf(StatedRefusalError);
		expect((thrown as StatedRefusalError).status).toBe(CONTEXT_REFUSED_STATUS);
		expect((thrown as StatedRefusalError).message).toContain("Email d, stored at private");
	});

	it("refuses a turn's post to a target that doesn't receive what the turn reads", () => {
		expect(turnRefusal(target(Access.public), { ceiling: Access.opened }), "a public target and a turn that reads opened records").toBeUndefined();
		expect(turnRefusal(target(Access.private, CIRCLE), { ceiling: Access.private, audience: CIRCLE }), "a turn within the target's audience").toBeUndefined();
		expect(turnRefusal(target(Access.public), { ceiling: Access.private })).toBe(
			"the turn reads at private, and the group Circle receives records at public. The model writes its post from what the turn reads. Run the turn at public",
		);
		expect(turnRefusal(target(Access.private, CIRCLE), { ceiling: undefined }), "a turn that the instance runs reads every level").toContain("the turn reads at private,");
		expect(turnRefusal(target(Access.private, CIRCLE), { ceiling: Access.private, audience: "https://a.example/federation/actors/other" })).toContain(
			`Run the turn at private within ${CIRCLE}`,
		);
		expect(() => refuseTurnAbove(target(Access.public), undefined), "a post outside a turn").not.toThrow();
		expect(() => refuseTurnAbove(target(Access.public), { ceiling: Access.private })).toThrow(StatedRefusalError);
	});
});
