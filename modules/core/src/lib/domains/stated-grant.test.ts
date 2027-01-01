/** What a grant to an agent states, and what it allows where it is used. */
import { describe, expect, it } from "vitest";
import { Access } from "./access-levels.js";
import { ActionSchema, readAction, ZCAP_CAVEAT, ZCAP_ROOT_PREFIX } from "./actions.js";
import { CAVEAT_TYPE, HOLDER_KIND } from "./caveats.js";
import { grantAllows, isUseWithin, statedGrant } from "./stated-grant.js";

const AT = "https://bakery.test";
const TALK = `${AT}/records/conversation/talk`;
const WRITE = ActionSchema.parse("Graph:write");
const grant = (caveat: unknown[] = []) =>
	statedGrant({
		id: "urn:grant",
		controller: "did:key:zAgent",
		parentCapability: `${ZCAP_ROOT_PREFIX}bakery`,
		invocationTarget: AT,
		allowedAction: [readAction(Access.confidential), WRITE],
		expires: "2099-01-01T00:00:00Z",
		[ZCAP_CAVEAT]: [...caveat, { type: CAVEAT_TYPE.holder, holder: HOLDER_KIND.agent }],
	});

describe("a stated grant", () => {
	it("states its actions, its target, its end, its steps and what its use is part of", () => {
		const limits = [
			{ type: CAVEAT_TYPE.step, step: ["Graph-save"] },
			{ type: CAVEAT_TYPE.partOf, partOf: TALK },
		];
		expect(grant(limits)).toEqual({
			id: "urn:grant",
			actions: [readAction(Access.confidential), WRITE],
			target: AT,
			expires: "2099-01-01T00:00:00Z",
			steps: ["Graph-save"],
			partOf: [TALK],
		});
	});

	it("allows what its actions allow at its own target alone", () => {
		expect(grantAllows(grant(), { actions: [readAction(Access.unrestricted), WRITE], target: AT })).toBe(true);
		expect(grantAllows(grant(), { actions: [WRITE], target: TALK }), "another target").toBe(false);
		expect(grantAllows(grant(), { actions: [WRITE, ActionSchema.parse("Storage:files.read")], target: AT }), "an action it lacks").toBe(false);
	});

	it("allows its steps alone where it names some, and so nothing that names no step", () => {
		const forSave = grant([{ type: CAVEAT_TYPE.step, step: ["Graph-save"] }]);
		expect([{ step: "Graph-save" }, { step: "Graph-remove" }, {}].map((of) => grantAllows(forSave, { actions: [WRITE], target: AT, ...of }))).toEqual([true, false, false]);
	});

	it("is used within each whole it names, and anywhere where it names none", () => {
		const inTalk = grant([{ type: CAVEAT_TYPE.partOf, partOf: TALK }]);
		expect([isUseWithin(inTalk, [TALK, `${AT}/records/note/q`]), isUseWithin(inTalk, [`${AT}/records/conversation/other`]), isUseWithin(grant(), [])]).toEqual([true, false, true]);
	});
});
