import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import { StatedRefusalError } from "../../domains/util.js";
import { CONTEXT_REFUSED_STATUS, contextAbove, contextRefusal, refuseContextAbove, type TContextRecord } from "./egress-ceiling.js";

const at = (id: string, accessLevel: TContextRecord["accessLevel"]): TContextRecord => ({ label: "Email", id, accessLevel });
const TARGET = "the group Circle";

describe("the egress rule of a conversation target", () => {
	it("admits a context whose records are each at or below the target's ceiling", () => {
		expect(contextAbove(Access.opened, [at("a", Access.public), at("b", Access.opened)])).toBeUndefined();
		expect(contextRefusal(TARGET, Access.private, [at("c", Access.private)]), "a target that receives private records receives each").toBeUndefined();
		expect(() => refuseContextAbove(TARGET, Access.opened, [])).not.toThrow();
	});

	it("refuses a context that names a record above the ceiling, naming the record, its level and what to do next", () => {
		expect(contextAbove(Access.opened, [at("a", Access.opened), at("b", Access.private)])).toEqual(at("b", Access.private));
		expect(contextRefusal(TARGET, Access.opened, [at("b", Access.private)])).toBe(
			"the group Circle receives records at opened, public, and the context names Email b, stored at private: remove the record from the context, or send the turn to a target that receives private",
		);
		expect(contextAbove(Access.public, [at("c", Access.opened)]), "a public target doesn't receive an opened record").toEqual(at("c", Access.opened));
	});

	it("throws the refusal as a stated refusal with its status, which a route returns as it is", () => {
		let thrown: unknown;
		try {
			refuseContextAbove(TARGET, Access.public, [at("d", Access.opened)]);
		} catch (err) {
			thrown = err;
		}
		expect(thrown).toBeInstanceOf(StatedRefusalError);
		expect((thrown as StatedRefusalError).status).toBe(CONTEXT_REFUSED_STATUS);
		expect((thrown as StatedRefusalError).message).toContain("Email d, stored at opened");
	});
});
