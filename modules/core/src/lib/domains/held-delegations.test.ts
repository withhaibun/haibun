/** Several delegations of one caller: what a step may do is read from one of them, and none states a read of every confidential record where its target names records. */
import { describe, expect, it } from "vitest";
import { Access } from "./access-levels.js";
import { ActionSchema, capabilityAllows, EVERY_ACTION, mayReadAt, readAction, readCeilingOf } from "./actions.js";
import {
	accessBound,
	callerAt,
	confinedCall,
	mayRun,
	nestedOf,
	readsHeld,
	returnedLevel,
	runAnothersText,
	runInCall,
	runReadingAt,
	type TCallContext,
} from "./capability-context.js";
import { confinedToRecords, readsNamed, stepDelegation, turnRecords, type THeldDelegation } from "./held-delegations.js";

const [PUBLIC, PRIVATE] = [readAction(Access.unrestricted), readAction(Access.confidential)];
const SAVE = "Saving:save";
const CONVERSATION = { label: "Conversation", id: "c1" };
const OTHER = { label: "Conversation", id: "c2" };
const requires = (action: string, readsRecordsAt?: typeof Access.confidential) => ({
	capability: ActionSchema.parse(action),
	...(readsRecordsAt === undefined ? {} : { readsRecordsAt }),
});

/** What a delegation of `held` over the one record `record` states. */
const over = (held: string[], record: typeof CONVERSATION): THeldDelegation => {
	const own = confinedToRecords({ held }, [record]);
	if ("refused" in own) throw new Error(own.refused);
	return own;
};
const whole = (...held: string[]): THeldDelegation => ({ held });

describe("a delegation whose target names a record", () => {
	it("states its read of confidential records by the record, and no list of its actions holds that read", () => {
		for (const held of [[PRIVATE], [PRIVATE, PUBLIC], [EVERY_ACTION], ["Read:*"]]) {
			const own = over(held, CONVERSATION);
			expect(own).toEqual({ held: [PUBLIC], records: [CONVERSATION] });
			expect(readCeilingOf(own.held), "the ceiling of the list").toBe(Access.unrestricted);
			expect(
				mayReadAt(own.held, Access.confidential, undefined, () => false),
				"what a subscription compares",
			).toBe(false);
		}
		expect(over([PRIVATE, SAVE], CONVERSATION).held).toEqual([PUBLIC, SAVE]);
	});

	it("names no record where it doesn't allow a read of confidential records", () => {
		expect(over([PUBLIC], CONVERSATION)).toEqual({ held: [PUBLIC], records: [] });
	});

	it("keeps what it states once it is confined again, and refuses a record it doesn't name", () => {
		const own = over([PRIVATE], CONVERSATION);
		expect(confinedToRecords(own, [CONVERSATION])).toEqual(own);
		expect(confinedToRecords(own, undefined)).toEqual(own);
		expect(confinedToRecords(own, [OTHER])).toHaveProperty("refused");
	});
});

describe("a call under a delegation whose target names a record", () => {
	const call: TCallContext = callerAt({ ...over([PRIVATE, SAVE], CONVERSATION), records: [CONVERSATION], held: [PUBLIC, SAVE], principal: undefined });
	const bound = { ceiling: Access.confidential, records: [CONVERSATION] };

	it("reads the record at confidential in the step, beneath it and in saved lines, and no longer where a statement reads at unrestricted", async () => {
		const within = () => Promise.resolve(accessBound());
		expect(await runInCall(call, within)).toMatchObject(bound);
		expect(await runInCall(nestedOf(call), within)).toMatchObject(bound);
		expect(await runInCall(call, () => runAnothersText([PUBLIC], within))).toMatchObject(bound);
		expect(await runInCall(call, () => runReadingAt(Access.unrestricted, within))).toMatchObject({ ceiling: Access.unrestricted });
	});

	it("is refused a step that reads confidential records of the whole store, and is returned a value that states no level at unrestricted", async () => {
		expect(mayRun(call, requires(SAVE))).toBeUndefined();
		expect(mayRun(call, requires(SAVE, Access.confidential))).toBe(PRIVATE);
		expect(mayRun(call, requires(PRIVATE))).toBe(PRIVATE);
		expect(await runInCall(call, () => Promise.resolve([returnedLevel(Access.confidential), readsHeld()]))).toEqual([Access.unrestricted, [PUBLIC]]);
	});

	it("isn't given the read by an action of the call that a capability over a record is presented in", () => {
		const presented = confinedCall(callerAt({ held: [PRIVATE, SAVE], principal: undefined }), over([PRIVATE], CONVERSATION));
		expect(presented).toMatchObject({ held: [PUBLIC], capabilityAction: [PUBLIC], readScope: { ceiling: Access.confidential, records: [CONVERSATION] } });
		const publicReader = confinedCall(callerAt({ held: [PUBLIC], principal: undefined }), over([PRIVATE], CONVERSATION));
		expect(publicReader, "a caller that reads unrestricted records").toMatchObject({ readScope: { ceiling: Access.unrestricted } });
	});
});

describe("the delegations of a turn", () => {
	const instance = whole(PUBLIC, SAVE);
	const conversation = over([PRIVATE, "Deleting:delete"], CONVERSATION);

	it("allow a step by one of them, that over the instance where the turn holds one, and never by an action held at a record", () => {
		expect(stepDelegation([conversation, instance], requires(SAVE))).toBe(instance);
		expect(stepDelegation([conversation, instance], requires("Deleting:delete"))).toBeUndefined();
		expect(stepDelegation([conversation, instance], requires(PRIVATE))).toBeUndefined();
		expect(stepDelegation([conversation], requires(PUBLIC))).toBe(conversation);
		const another = whole("Deleting:delete");
		const both = stepDelegation([instance, another], requires("Deleting:delete"));
		expect(both, "of two over the instance, the one that allows it").toBe(another);
		expect(capabilityAllows(both?.held as string[], SAVE), "which holds nothing of the other").toBe(false);
	});

	it("read the confidential records that each names, with the conversation where one of them reads confidential records whole", () => {
		expect(turnRecords([instance, conversation], CONVERSATION, true)).toEqual({ records: [CONVERSATION] });
		expect(turnRecords([instance, over([PRIVATE], OTHER), conversation], CONVERSATION, false), "the conversation first").toEqual({ records: [CONVERSATION, OTHER] });
		expect(turnRecords([instance], CONVERSATION, false), "a turn without a delegation that covers its conversation").toEqual({ records: [] });
		expect(turnRecords([whole(PRIVATE)], CONVERSATION, true)).toEqual({});
		expect(turnRecords([whole(PRIVATE)], CONVERSATION, false)).toEqual({ records: [CONVERSATION] });
		expect(turnRecords(undefined, CONVERSATION, false), "the instance's own statement").toEqual({ records: [CONVERSATION] });
	});

	it("cover a conversation that one of them names, or that one reads whole", () => {
		expect(readsNamed([instance, conversation], CONVERSATION)).toBe(true);
		expect(readsNamed([instance, conversation], OTHER)).toBe(false);
		expect(readsNamed([instance], CONVERSATION)).toBe(false);
		expect(readsNamed([whole(PRIVATE)], OTHER)).toBe(true);
	});
});
