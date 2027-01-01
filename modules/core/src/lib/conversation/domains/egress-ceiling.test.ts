import { aTurn, TURN_MODEL } from "../../test/lib.js";
import { describe, expect, it } from "vitest";
import { Access, ACCESS_BROADEST_FIRST, type AccessLevel, type Visibility, VISIBILITIES } from "../../domains/access-levels.js";
import { limitSaid, type TReaderLimit } from "../../domains/readable.js";
import { isRefusal, StatedRefusalError } from "../../domains/util.js";
import { causeSaid, REFUSAL_CAUSE, RefusalCauseSchema, REMEDY } from "../../domains/refusal.js";
import {
	CONTEXT_REFUSED_STATUS,
	contextAbove,
	contextRefusal,
	narrowedTurn,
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
	it("admits a context whose records are each at or below the target's ceiling, a disclosed record leaving as an unrestricted one", () => {
		expect(contextAbove(target(Access.unrestricted), [at("a", Access.unrestricted), at("b", Access.disclosed)])).toBeUndefined();
		expect(contextRefusal(target(Access.confidential), [at("c", Access.confidential)]), "a target without an audience receives each confidential record").toBeUndefined();
		expect(() => refuseContextAbove(target(Access.unrestricted), [])).not.toThrow();
	});

	it("refuses a context that names a record above the ceiling, naming the record, its level and what to do next", () => {
		expect(contextAbove(target(Access.unrestricted), [at("a", Access.disclosed), at("b", Access.confidential)])).toEqual(at("b", Access.confidential));
		expect(contextRefusal(target(Access.unrestricted), [at("b", Access.confidential)])).toBe(
			"the group Circle receives records at disclosed, unrestricted, and the context names Email b, stored at confidential: remove the record from the context, or send the turn to a target that receives it",
		);
	});

	it("admits to an audience's target the confidential records posted in that audience alone, and each unrestricted and disclosed record", () => {
		const circle = target(Access.confidential, CIRCLE);
		expect(
			contextAbove(circle, [at("note", Access.confidential, CIRCLE), at("p", Access.unrestricted), at("o", Access.disclosed, "https://a.example/federation/actors/other")]),
		).toBeUndefined();
		expect(contextAbove(circle, [at("mail", Access.confidential)]), "a confidential record outside any audience").toEqual(at("mail", Access.confidential));
		expect(contextRefusal(circle, [at("elsewhere", Access.confidential, "https://a.example/federation/actors/other")])).toContain(`and confidential records only from ${CIRCLE}`);
	});

	it("throws the refusal as a stated refusal with its status, which a route returns as it is", () => {
		let thrown: unknown;
		try {
			refuseContextAbove(target(Access.unrestricted), [at("d", Access.confidential)]);
		} catch (err) {
			thrown = err;
		}
		expect(thrown).toBeInstanceOf(StatedRefusalError);
		expect((thrown as StatedRefusalError).status).toBe(CONTEXT_REFUSED_STATUS);
		expect((thrown as StatedRefusalError).message).toBe(contextRefusal(target(Access.unrestricted), [at("d", Access.confidential)]));
	});

	it("refuses what a turn sends to a target that doesn't receive what the turn reads, with the level as what the person corrects", () => {
		expect(
			turnRefusal(target(Access.unrestricted), { ceiling: Access.unrestricted }),
			"an unrestricted target and a turn that reads unrestricted and disclosed records",
		).toBeUndefined();
		expect(turnRefusal(target(Access.confidential, CIRCLE), { ceiling: Access.confidential, audience: CIRCLE }), "a turn within the target's audience").toBeUndefined();
		const refused = { cause: REFUSAL_CAUSE.sendsAbove, to: "the group Circle", receives: { ceiling: Access.unrestricted }, turn: { ceiling: Access.confidential } };
		expect(turnRefusal(target(Access.unrestricted), { ceiling: Access.confidential })).toEqual({ refused, remedy: { do: REMEDY.edit, field: "readingAt" } });
		expect(causeSaid(RefusalCauseSchema.parse(refused))).toBe(
			"the model's turn reads at confidential, and the group Circle receives records at disclosed, unrestricted. A model writes what it sends from what its turn reads. Ask the question again at unrestricted",
		);
		const elsewhere = turnRefusal(target(Access.confidential, CIRCLE), { ceiling: Access.confidential, audience: "https://a.example/federation/actors/other" });
		expect(elsewhere?.refused).toMatchObject({ receives: { ceiling: Access.confidential, audience: CIRCLE }, turn: { audience: "https://a.example/federation/actors/other" } });
		expect(() => refuseTurnAbove(target(Access.unrestricted), undefined), "a post outside a turn").not.toThrow();
		expect(() => refuseTurnAbove(target(Access.unrestricted), { ceiling: Access.confidential })).toThrow(expect.objectContaining({ refused }));
	});
});

describe("exhaustive egress matrix", () => {
	const LEVELS = ACCESS_BROADEST_FIRST;
	const OTHER = "https://a.example/federation/actors/other";
	const AUDIENCES = [undefined, CIRCLE, OTHER] as const;

	const levelAdmitted = (recordLevel: AccessLevel, targetCeiling: Visibility): boolean => targetCeiling === Access.confidential || recordLevel !== Access.confidential;

	it("evaluates all 54 context combinations and holds disclosed records identical to unrestricted records across all 18 target and record audience pairs", () => {
		let checked = 0;
		let openedPairs = 0;
		for (const ceiling of VISIBILITIES) {
			for (const tAud of AUDIENCES) {
				for (const rAud of AUDIENCES) {
					const tgt = target(ceiling, tAud);
					for (const rLevel of LEVELS) {
						checked++;
						const rec = at("rec-1", rLevel, rAud);
						const ok = levelAdmitted(rLevel, ceiling) && (tAud === undefined || rLevel !== Access.confidential || rAud === tAud);
						const above = contextAbove(tgt, [rec]);
						const refusal = contextRefusal(tgt, [rec]);
						expect(above, `${ceiling}/${String(tAud)} <- ${rLevel}/${String(rAud)}`).toEqual(ok ? undefined : rec);
						expect(refusal !== undefined).toBe(!ok);
					}
					openedPairs++;
					expect(contextAbove(tgt, [at("o", Access.disclosed, rAud)]) === undefined).toBe(contextAbove(tgt, [at("o", Access.unrestricted, rAud)]) === undefined);
					expect(contextRefusal(tgt, [at("o", Access.disclosed, rAud)]) !== undefined).toBe(contextRefusal(tgt, [at("o", Access.unrestricted, rAud)]) !== undefined);
				}
			}
		}
		expect(checked).toBe(54);
		expect(openedPairs).toBe(18);
	});

	it("evaluates all 36 turnRefusal combinations across target and turn bounds", () => {
		let checked = 0;
		for (const ceiling of VISIBILITIES) {
			for (const tAud of AUDIENCES) {
				const tgt = target(ceiling, tAud);
				for (const turnLevel of VISIBILITIES) {
					for (const bAud of AUDIENCES) {
						checked++;
						const expectedAdmitted = levelAdmitted(turnLevel, ceiling) && (tAud === undefined || turnLevel !== Access.confidential || bAud === tAud);
						const refusal = turnRefusal(tgt, { ceiling: turnLevel, ...(bAud === undefined ? {} : { audience: bAud }) });
						expect(refusal === undefined, `${ceiling}/${String(tAud)} <- turn ${turnLevel}/${String(bAud)}`).toBe(expectedAdmitted);
					}
				}
			}
		}
		expect(checked).toBe(36);
	});

	it("holds a call stated to run in two turns to what each may send, and refuses it where neither reads what the other does", () => {
		const limits = VISIBILITIES.flatMap((ceiling) => AUDIENCES.map((audience) => ({ ...aTurn(ceiling), ...(audience === undefined ? {} : { audience }) })));
		const targets = limits.map(({ ceiling, audience }) => target(ceiling, audience));
		const refusedBy = (turn: TReaderLimit) => targets.filter((one) => turnRefusal(one, turn) !== undefined);
		for (const one of limits) {
			for (const other of limits) {
				const narrowed = narrowedTurn(one, other);
				if (isRefusal(narrowed))
					expect([one.ceiling, other.ceiling], "two turns that read confidential records of two audiences").toEqual([Access.confidential, Access.confidential]);
				else expect(narrowed.turn && new Set(refusedBy(narrowed.turn)), `${limitSaid(one)} and ${limitSaid(other)}`).toEqual(new Set([...refusedBy(one), ...refusedBy(other)]));
			}
			expect([narrowedTurn(one, undefined), narrowedTurn(undefined, one)]).toEqual([{ turn: one }, { turn: one }]);
		}
		expect(narrowedTurn(undefined, undefined)).toEqual({});
		expect(narrowedTurn({ ...aTurn(Access.confidential), audience: "one" }, { ...aTurn(Access.confidential), audience: "other" })).toHaveProperty("refused");
		expect(narrowedTurn(aTurn(Access.unrestricted), { ceiling: Access.confidential, agents: ["example:other"] }), "the models of both").toEqual({
			turn: { ceiling: Access.confidential, agents: [TURN_MODEL, "example:other"] },
		});
	});
});
