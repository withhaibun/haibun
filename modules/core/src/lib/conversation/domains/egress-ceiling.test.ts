import { aTurn, TURN_MODEL } from "../../test/lib.js";
import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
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
		expect((thrown as StatedRefusalError).message).toBe(contextRefusal(target(Access.public), [at("d", Access.private)]));
	});

	it("refuses what a turn sends to a target that doesn't receive what the turn reads, with the level as what the person corrects", () => {
		expect(turnRefusal(target(Access.public), { ceiling: Access.opened }), "a public target and a turn that reads opened records").toBeUndefined();
		expect(turnRefusal(target(Access.private, CIRCLE), { ceiling: Access.private, audience: CIRCLE }), "a turn within the target's audience").toBeUndefined();
		const refused = { cause: REFUSAL_CAUSE.sendsAbove, to: "the group Circle", receives: { ceiling: Access.public }, turn: { ceiling: Access.private } };
		expect(turnRefusal(target(Access.public), { ceiling: Access.private })).toEqual({ refused, remedy: { do: REMEDY.edit, field: "readingAt" } });
		expect(causeSaid(RefusalCauseSchema.parse(refused))).toBe(
			"the model's turn reads at private, and the group Circle receives records at public. A model writes what it sends from what its turn reads. Ask the question again at public",
		);
		const elsewhere = turnRefusal(target(Access.private, CIRCLE), { ceiling: Access.private, audience: "https://a.example/federation/actors/other" });
		expect(elsewhere?.refused).toMatchObject({ receives: { ceiling: Access.private, audience: CIRCLE }, turn: { audience: "https://a.example/federation/actors/other" } });
		expect(() => refuseTurnAbove(target(Access.public), undefined), "a post outside a turn").not.toThrow();
		expect(() => refuseTurnAbove(target(Access.public), { ceiling: Access.private })).toThrow(expect.objectContaining({ refused }));
	});
});

describe("exhaustive egress matrix", () => {
	const LEVELS = [Access.public, Access.opened, Access.private] as const;
	const OTHER = "https://a.example/federation/actors/other";
	const AUDIENCES = [undefined, CIRCLE, OTHER] as const;

	const levelAdmitted = (recordLevel: (typeof LEVELS)[number], targetCeiling: (typeof LEVELS)[number]): boolean => {
		const effective = recordLevel === Access.opened ? Access.public : recordLevel;
		if (targetCeiling === Access.private) return true;
		if (targetCeiling === Access.opened) return effective === Access.public;
		return effective === Access.public;
	};

	it("evaluates all 81 context combinations and holds opened records identical to public records across all 27 target and record audience pairs", () => {
		let checked = 0;
		let openedPairs = 0;
		for (const ceiling of LEVELS) {
			for (const tAud of AUDIENCES) {
				for (const rAud of AUDIENCES) {
					const tgt = target(ceiling, tAud);
					for (const rLevel of LEVELS) {
						checked++;
						const rec = at("rec-1", rLevel, rAud);
						const ok = levelAdmitted(rLevel, ceiling) && (tAud === undefined || rLevel !== Access.private || rAud === tAud);
						const above = contextAbove(tgt, [rec]);
						const refusal = contextRefusal(tgt, [rec]);
						expect(above, `${ceiling}/${String(tAud)} <- ${rLevel}/${String(rAud)}`).toEqual(ok ? undefined : rec);
						expect(refusal !== undefined).toBe(!ok);
					}
					openedPairs++;
					expect(contextAbove(tgt, [at("o", Access.opened, rAud)]) === undefined).toBe(contextAbove(tgt, [at("o", Access.public, rAud)]) === undefined);
					expect(contextRefusal(tgt, [at("o", Access.opened, rAud)]) !== undefined).toBe(contextRefusal(tgt, [at("o", Access.public, rAud)]) !== undefined);
				}
			}
		}
		expect(checked).toBe(81);
		expect(openedPairs).toBe(27);
	});

	it("evaluates all 81 turnRefusal combinations across target and turn bounds", () => {
		let checked = 0;
		for (const ceiling of LEVELS) {
			for (const tAud of AUDIENCES) {
				const tgt = target(ceiling, tAud);
				for (const turnLevel of LEVELS) {
					for (const bAud of AUDIENCES) {
						checked++;
						const expectedAdmitted = levelAdmitted(turnLevel, ceiling) && (tAud === undefined || turnLevel !== Access.private || bAud === tAud);
						const refusal = turnRefusal(tgt, { ceiling: turnLevel, ...(bAud === undefined ? {} : { audience: bAud }) });
						expect(refusal === undefined, `${ceiling}/${String(tAud)} <- turn ${turnLevel}/${String(bAud)}`).toBe(expectedAdmitted);
					}
				}
			}
		}
		expect(checked).toBe(81);
	});

	it("holds a call stated to run in two turns to what each may send, and refuses it where neither reads what the other does", () => {
		const limits = LEVELS.flatMap((ceiling) => AUDIENCES.map((audience) => ({ ...aTurn(ceiling), ...(audience === undefined ? {} : { audience }) })));
		const targets = limits.map(({ ceiling, audience }) => target(ceiling, audience));
		const refusedBy = (turn: TReaderLimit) => targets.filter((one) => turnRefusal(one, turn) !== undefined);
		for (const one of limits) {
			for (const other of limits) {
				const narrowed = narrowedTurn(one, other);
				if (isRefusal(narrowed)) expect([one.ceiling, other.ceiling], "two turns that read private records of two audiences").toEqual([Access.private, Access.private]);
				else expect(narrowed.turn && new Set(refusedBy(narrowed.turn)), `${limitSaid(one)} and ${limitSaid(other)}`).toEqual(new Set([...refusedBy(one), ...refusedBy(other)]));
			}
			expect([narrowedTurn(one, undefined), narrowedTurn(undefined, one)]).toEqual([{ turn: one }, { turn: one }]);
		}
		expect(narrowedTurn(undefined, undefined)).toEqual({});
		expect(narrowedTurn({ ...aTurn(Access.private), audience: "one" }, { ...aTurn(Access.private), audience: "other" })).toHaveProperty("refused");
		expect(narrowedTurn(aTurn(Access.public), { ceiling: Access.private, agents: ["example:other"] }), "the models of both").toEqual({
			turn: { ceiling: Access.private, agents: [TURN_MODEL, "example:other"] },
		});
	});
});
