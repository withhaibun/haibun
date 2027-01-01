/**
 * Tests the action a step requires and what a caller's actions allow. Every step requires an action. Holding a read at
 * one level allows every narrower read.
 */
import Haibun from "../../steps/haibun-stepper.js";
import { describe, expect, it, vi } from "vitest";
import {
	DELEGATION_PURPOSE,
	EVERY_ACTION,
	actionUnder,
	signedUnder,
	documentActions,
	ZCAP_ROOT_PREFIX,
	ActionSchema,
	capabilityAllows,
	ACTION_CAVEAT,
	ACTIONS_ISSUE,
	actionsWithin,
	delegatedActions,
	isWidening,
	LISTED_ALONE,
	listedActions,
	statedActions,
	attenuationOf,
	widenedAction,
	ZCAP_CAVEAT,
	NEVER_EXPIRES,
	delegatorAllowing,
	delegatorsOf,
	lackedAction,
	mayCall,
	mayReadAt,
	narrowing,
	type TDelegation,
	type TStatedActions,
	readAction,
	readCeilingOf,
	READS_NOTHING_ITSELF,
	requiredAction,
	unstatedReadRefusal,
	stepRequirements,
	actionsRequired,
	isRead,
	isSafe,
	leavesRecord,
	outlivesFeature,
	writeAction,
	writesAtEveryLevel,
	writtenAt,
	derivedUndeclaredLevelRefusal,
	narrowedAudience,
	followedUndeclaredLevelRefusal,
	undeclaredLevelRefusal,
} from "./actions.js";
import { STORED_RECORD_WITHOUT_LEVEL, unknownAccessLevelRefusal, VISIBILITIES, visibilityOf, readMoreWidely, ACCESS_BROADEST_FIRST, VisibilitySchema } from "./access-levels.js";
import { Access, type AccessLevel, levelsWithin, withinAccess } from "./resources.js";
import { REFUSAL_CAUSE } from "./refusal.js";
import { OUTSIDE_ACTION, type TOutsideAction } from "./vocabularies.js";
import { recordChange } from "../steps/domains/contract.js";
import { declareSteps, PROCESS_GRANT } from "../steps/domains/stepper.js";
import { refusalOf } from "../test/refusals.js";
import { TEST_STEP } from "../test/test-step.js";
import { OK } from "./protocol.js";

/** The time the tests read delegations at: after every expiry in the past the tests state, and before every expiry in the future. */
const NOW = Date.parse("2050-01-01T00:00:00Z");

describe("what a step requires", () => {
	it("is the action it declares", () => {
		expect(requiredAction("Pool", "swim", { capability: ActionSchema.parse("Pool:enter") })).toBe("Pool:enter");
	});

	it("is a read at the level a read states", () => {
		expect(requiredAction("Pool", "hours", { contract: {}, readsAt: Access.confidential })).toBe(`Read:${Access.confidential}`);
	});

	it("refuses a read that states neither a level of what it reads nor an action of its own, so no level is taken in its place", () => {
		const unstated = [
			{ contract: {} },
			{ contract: {}, capability: readAction(Access.confidential) },
			{ contract: { products: "pool-view", changes: [] } },
			{ contract: { actionType: OUTSIDE_ACTION.view, products: "pool-view" } },
		];
		for (const step of unstated) expect(() => requiredAction("Pool", "hours", step)).toThrow(unstatedReadRefusal("Pool", "hours"));
	});

	it("doesn't compile a declared read that states neither, whatever its contract states beside the read", () => {
		const read = { description: TEST_STEP, action: () => OK };
		const declared = () => [
			// @ts-expect-error a read without a level or an action
			declareSteps({ hours: { ...read, exact: "hours", contract: {} } }),
			// @ts-expect-error a read that returns products
			declareSteps({ hours: { ...read, exact: "hours", contract: { products: "pool-hours" } } }),
			// @ts-expect-error a view, by the Action type its stepper states for each step
			declareSteps({ hours: { ...read, exact: "hours", contract: {} } }, OUTSIDE_ACTION.view),
			// @ts-expect-error a read action, which says who may call the read and not what it reads
			declareSteps({ hours: { ...read, exact: "hours", contract: {}, capability: readAction(Access.confidential) } }),
			declareSteps({ hours: { ...read, exact: "hours", contract: {}, readsAt: Access.unrestricted } }),
			declareSteps({ hours: { ...read, exact: "hours", contract: {}, readsRecordsAt: Access.unrestricted } }),
			declareSteps({ hours: { ...read, exact: "hours", contract: {}, capability: "Pool:look" } }),
			declareSteps({ hours: { ...read, exact: "hours", contract: {}, capability: READS_NOTHING_ITSELF } }),
			declareSteps({ drain: { ...read, exact: "drain", contract: { actionType: OUTSIDE_ACTION.update } } }),
			declareSteps({ drain: { ...read, exact: "drain", contract: {} } }, OUTSIDE_ACTION.update),
			declareSteps({ fill: { ...read, exact: "fill", contract: { changes: [recordChange("Lane")] } } }),
			declareSteps({ drain: { ...read, exact: "drain" } }),
		];
		expect(declared).toBeTypeOf("function");
	});

	it("is the step's own name for a step without a contract, or one that writes or acts outside the store", () => {
		expect(requiredAction("Pool", "drain", {})).toBe("Pool:drain");
		expect(requiredAction("Pool", "hours", { readsAt: Access.unrestricted }), "a step without a contract").toBe("Pool:hours");
		expect(requiredAction("Pool", "fill", { contract: { written: "create", products: "water" } })).toBe("Pool:fill");
	});

	it("is every action it states, of which a caller that lacks one is refused the first", () => {
		const [enter, key] = [ActionSchema.parse("Pool:enter"), ActionSchema.parse("Storage:key")];
		const step = stepRequirements("Pool", "swim", { capability: enter, readsAt: Access.confidential, alsoRequires: [key] });
		expect(actionsRequired(step)).toEqual([enter, readAction(Access.confidential), key]);
		expect(lackedAction([], step)).toBe(enter);
		expect(lackedAction([enter], step)).toBe(readAction(Access.confidential));
		expect(lackedAction([enter, readAction(Access.confidential)], step)).toBe(key);
		expect(lackedAction(actionsRequired(step), step)).toBeUndefined();
		expect(actionsRequired(stepRequirements("Pool", "hours", { contract: {}, readsAt: Access.confidential })), "a read's action is its read").toEqual([
			readAction(Access.confidential),
		]);
		const both = { contract: {}, readsAt: Access.unrestricted, readsRecordsAt: Access.confidential };
		expect(actionsRequired(stepRequirements("Pool", "hours", both)), "the most restricted of the levels it states").toEqual([readAction(Access.confidential)]);
	});
});

describe("whether a step is a read", () => {
	const VIEW = { contract: { products: "pool-view", changes: [] } } as const;
	it("is derived: a step that writes nothing and does nothing outside the store, such as a view opener, is a read", () => {
		expect(isRead(VIEW)).toBe(true);
		expect(isRead({ contract: { actionType: OUTSIDE_ACTION.read } }), "a ReadAction of a page").toBe(true);
	});

	it("isn't a read where the step writes the store, acts outside it, or starts a process", () => {
		expect(isRead({ contract: { changes: [recordChange("Lane")] } }), "a store write").toBe(false);
		expect(isRead({ contract: { written: "merge", products: "lane" } }), "products written").toBe(false);
		expect(isRead({ contract: { changes: [], actionType: OUTSIDE_ACTION.control } }), "a click on actuality's page").toBe(false);
		expect(isRead({ contract: { changes: [], actionType: OUTSIDE_ACTION.send } }), "a mail send with changes: []").toBe(false);
		expect(isRead({ contract: {}, processGrants: ["child-process"] }), "a step that starts a process").toBe(false);
		expect(isRead({}), "a step without a contract").toBe(false);
	});

	it("is the read a descriptor carries, which the derivation set, so a page and an RPC call read the same value", () => {
		expect(isRead({ contract: { read: true } })).toBe(true);
		expect(isRead({ contract: { read: false } }), "a descriptor whose step writes, though its contract lists no write").toBe(false);
	});

	it("is safe for a CheckAction, which a waypoint's proof may run and which a caller holding a read may not call", () => {
		const probe = { contract: { actionType: OUTSIDE_ACTION.check } };
		expect([isSafe(probe), isRead(probe)]).toEqual([true, false]);
		expect(isSafe({ contract: { actionType: OUTSIDE_ACTION.send } })).toBe(false);
	});

	it("leaves a record unless it is a read or a page's report, whose record would prompt another report", () => {
		expect([leavesRecord(VIEW), leavesRecord({ contract: { actionType: OUTSIDE_ACTION.inform } }), leavesRecord({ contract: { actionType: OUTSIDE_ACTION.control } })]).toEqual([
			false,
			false,
			true,
		]);
	});

	it("leaves a record of a ViewAction, which stays a read that a caller holding a read calls, as its descriptor states", () => {
		const opened = { capability: READS_NOTHING_ITSELF, contract: { actionType: OUTSIDE_ACTION.view, products: "pool-view" } } as const;
		expect([isRead(opened), isSafe(opened), leavesRecord(opened), outlivesFeature(opened)]).toEqual([true, true, true, false]);
		expect(requiredAction("Pool", "showPool", opened), "the least read, as an unrecorded view's").toBe(`Read:${Access.unrestricted}`);
		expect(leavesRecord({ contract: { read: true, actionType: OUTSIDE_ACTION.view } }), "the descriptor a page and an RPC caller read").toBe(true);
	});

	it("outlives its feature where it acts outside the store other than on actuality itself", () => {
		const outlives = [OUTSIDE_ACTION.control, OUTSIDE_ACTION.activate, OUTSIDE_ACTION.send, OUTSIDE_ACTION.create].map((actionType) =>
			outlivesFeature({ contract: { actionType } }),
		);
		expect(outlives).toEqual([false, false, true, true]);
		expect(outlivesFeature({ contract: { changes: [recordChange("Lane")] } }), "a store write stays in the store").toBe(false);
		expect(outlivesFeature(new Haibun().steps.atStore), "a named store, such as an archive's file, outlives the feature").toBe(true);
	});

	it("ends with its feature where it changes nothing, as a read of the page of a browser it starts or a check of the environment doesn't, or reports to actuality's log", () => {
		const childProcess = [PROCESS_GRANT.childProcess];
		const ends = [OUTSIDE_ACTION.read, OUTSIDE_ACTION.inform, OUTSIDE_ACTION.check].map((actionType) =>
			outlivesFeature({ contract: { actionType, changes: [] }, processGrants: childProcess }),
		);
		expect(ends).toEqual([false, false, false]);
	});

	it("is called, recorded and proven under the same rules whether or not what it does outlives its feature", () => {
		const gates = (actionType: TOutsideAction) => {
			const step = { contract: { actionType, changes: [] } };
			return [isRead(step), isSafe(step), leavesRecord(step), requiredAction("Pool", "drain", step)];
		};
		for (const outlives of [OUTSIDE_ACTION.create, OUTSIDE_ACTION.send, OUTSIDE_ACTION.update]) expect(gates(OUTSIDE_ACTION.control)).toEqual(gates(outlives));
	});
});

describe("whether a caller may call a step", () => {
	it("is whether what it holds allows the action the step requires", () => {
		expect(mayCall([`Read:${Access.confidential}`], { capability: ActionSchema.parse(`Read:${Access.unrestricted}`) })).toBe(true);
		expect(mayCall(["Pool:enter"], { capability: ActionSchema.parse("Pool:drain") })).toBe(false);
		expect(mayCall(undefined, { capability: ActionSchema.parse(`Read:${Access.unrestricted}`) }), "and not holding an action doesn't allow a call").toBe(false);
	});

	it("names the action it lacks: the step's required action, or else a read at the step's level", () => {
		const readsThePage = { capability: ActionSchema.parse("Pool:look"), readsAt: Access.confidential };
		expect(lackedAction([`Read:${Access.unrestricted}`], readsThePage)).toBe("Pool:look");
		expect(lackedAction(["Pool:look", `Read:${Access.unrestricted}`], readsThePage)).toBe(readAction(Access.confidential));
		expect(lackedAction(["Pool:look", `Read:${Access.confidential}`], readsThePage)).toBeUndefined();
		expect(mayCall(["Pool:look", `Read:${Access.unrestricted}`], readsThePage)).toBe(false);
	});
});

describe("what an action held allows", () => {
	it("allows the action itself, every action for *, and each action a prefix ending in * matches", () => {
		expect(capabilityAllows("Pool:enter", "Pool:enter")).toBe(true);
		expect(capabilityAllows(["*"], "Pool:enter")).toBe(true);
		expect(capabilityAllows(["Pool:*"], "Pool:enter")).toBe(true);
		expect(capabilityAllows(["Pool:drain"], "Pool:enter")).toBe(false);
		expect(capabilityAllows(undefined, "Pool:enter"), "and not holding an action doesn't allow one").toBe(false);
	});

	it("allows a read at the level held and at each narrower level through mayReadAt, and refuses read actions in capabilityAllows at compile time", () => {
		expect(mayReadAt([readAction(Access.confidential)], Access.unrestricted, undefined, () => false)).toBe(true);
		expect(mayReadAt([readAction(Access.confidential)], Access.disclosed, undefined, () => false)).toBe(true);
		expect(
			mayReadAt([readAction(Access.unrestricted)], Access.disclosed, undefined, () => false),
			"a disclosed record is read as an unrestricted one is",
		).toBe(true);
		expect(
			mayReadAt([readAction(Access.unrestricted)], Access.confidential, undefined, () => false),
			"and doesn't allow a broader one",
		).toBe(false);
		expect(
			mayReadAt(["Read:everything"], Access.unrestricted, undefined, () => false),
			"and a level that doesn't exist doesn't allow a read",
		).toBe(false);
		// @ts-expect-error direct readAction is rejected by capabilityAllows
		void capabilityAllows(["*"], readAction(Access.unrestricted));
		const indirectRead = readAction(Access.confidential);
		// @ts-expect-error indirect TReadAction binding is rejected by capabilityAllows
		void capabilityAllows(["*"], indirectRead);
		// @ts-expect-error literal Read:... action is rejected by capabilityAllows
		void capabilityAllows(["*"], `Read:${Access.unrestricted}`);
	});
});

describe("the level of a read or a write action", () => {
	it("is confidential or unrestricted alone, by the type of what builds it, and an action that states opened reads and writes nothing", () => {
		// @ts-expect-error a reader of unrestricted records reads each disclosed one, so no action reads at disclosed
		readAction(Access.disclosed);
		// @ts-expect-error a record is opened by a write at unrestricted of a record that was confidential
		writeAction(Access.disclosed);
		const atOpened = [readAction, writeAction].map((action) => action(Access.unrestricted).replace(Access.unrestricted, Access.disclosed));
		expect(readCeilingOf(atOpened)).toBeUndefined();
		expect(mayReadAt(atOpened, Access.disclosed, undefined, () => false)).toBe(false);
		expect(ACCESS_BROADEST_FIRST.map(visibilityOf)).toEqual([Access.confidential, Access.unrestricted, Access.unrestricted]);
		expect(VisibilitySchema.options).toEqual(VISIBILITIES);
	});
});

describe("the broadest level a caller reads", () => {
	it("is the broadest read it holds", () => {
		expect(readCeilingOf(["*"])).toBe(Access.confidential);
		expect(readCeilingOf(["Read:*"])).toBe(Access.confidential);
		expect(readCeilingOf(["Pool:enter", readAction(Access.confidential), readAction(Access.unrestricted)])).toBe(Access.confidential);
		expect(readCeilingOf([readAction(Access.unrestricted)])).toBe(Access.unrestricted);
	});

	it("is undefined for a caller that doesn't hold a read", () => {
		expect(readCeilingOf(["Pool:enter"])).toBeUndefined();
		expect(readCeilingOf([])).toBeUndefined();
	});
});

describe("the action a delegation lets its holder invoke for a call", () => {
	const delegation = {
		parentCapability: `${ZCAP_ROOT_PREFIX}pool`,
		invocationTarget: "https://pool.example",
		allowedAction: ["Pool:*", `Read:${Access.confidential}`],
		expires: "2099-01-01T00:00:00Z",
	};

	it("is an action it lists that allows the call's required action, since a delegation is matched on the actions it names", () => {
		expect(actionUnder(delegation, "Pool:enter", "https://pool.example/rpc/Pool-enter", NOW)).toBe("Pool:*");
		expect(actionUnder(delegation, `Read:${Access.unrestricted}`, "https://pool.example/rpc/Pool-hours", NOW)).toBe(`Read:${Access.confidential}`);
		expect(actionUnder(delegation, "Gym:enter", "https://pool.example/rpc/Gym-enter", NOW), "and undefined where it doesn't list an action that allows it").toBeUndefined();
	});

	it("is undefined at a target outside its invocation target, or after it expires", () => {
		expect(actionUnder(delegation, "Pool:enter", "https://pool.example.net/rpc/Pool-enter", NOW)).toBeUndefined();
		expect(actionUnder({ ...delegation, expires: "2000-01-01T00:00:00Z" }, "Pool:enter", "https://pool.example/rpc/Pool-enter", NOW)).toBeUndefined();
		expect(actionUnder({ ...delegation, expires: undefined }, "Pool:enter", "https://pool.example/rpc/Pool-enter", NOW), "a delegation states when it expires").toBeUndefined();
	});

	it("is one that a single delegation gives, the first that holds every action the call requires, and the actions of two are never joined", () => {
		const enter = { capability: ActionSchema.parse("Pool:enter"), alsoRequires: [ActionSchema.parse("Gym:enter")] };
		const allowing = (...allowedAction: string[]) => ({ ...delegation, allowedAction });
		const [pool, gym, both] = [allowing("Pool:enter"), allowing("Gym:enter"), allowing("Pool:enter", "Gym:enter")];
		const under = (held: (typeof delegation)[], without: string[] = []) => signedUnder(held, enter, "https://pool.example/rpc/Pool-enter", NOW, without);
		expect(under([pool, both])).toEqual({ delegation: both, invoked: "Pool:enter", lacks: undefined });
		expect(under([pool, gym]), "the call is signed under one, whose refusal states what it lacks").toEqual({ delegation: pool, invoked: "Pool:enter", lacks: "Gym:enter" });
		expect(under([pool], ["Gym:enter"])?.lacks, "an action that needs no delegation is held beside each").toBeUndefined();
		expect(under([gym])).toBeUndefined();
	});
});

describe("what a delegation lists", () => {
	it("omits allowedAction for every action, and a delegation without allowedAction allows every action", () => {
		expect(documentActions({ allowedAction: ["*"], actionCaveat: LISTED_ALONE }, []), "zcap-LD reads a listed * as an action's name").toEqual({ [ZCAP_CAVEAT]: [] });
		expect(documentActions({ allowedAction: ["Pool:enter"], actionCaveat: LISTED_ALONE }, [])).toEqual({ allowedAction: ["Pool:enter"], [ZCAP_CAVEAT]: [] });
		expect(listedActions({ allowedAction: ["Pool:enter"] })).toEqual(["Pool:enter"]);
	});

	describe("a received document without allowedAction", () => {
		const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent("https://pool.example")}`;
		const parent = { id: "urn:cap:parent", parentCapability: ROOT, allowedAction: ["Pool:enter"] };
		const carrying = (carried: Record<string, unknown>) => ({
			id: "urn:cap:child",
			parentCapability: carried.id,
			proof: { proofPurpose: DELEGATION_PURPOSE, capabilityChain: [ROOT, carried] },
		});

		it("allows every action under the root capability, as zcap-LD reads it", () => {
			expect(delegatedActions({ id: "urn:cap:first", parentCapability: ROOT })).toEqual([EVERY_ACTION]);
			expect(delegatedActions({ id: ROOT }), "and a root allows every action").toEqual([EVERY_ACTION]);
		});

		it("allows only its parent's actions where its parent lists one action, never every action", () => {
			expect(delegatedActions(carrying(parent))).toEqual(["Pool:enter"]);
			const target = "https://pool.example";
			const second = { ...carrying({ ...parent, invocationTarget: target, expires: "2099-01-01T00:00:00Z" }), invocationTarget: target, expires: "2099-01-01T00:00:00Z" };
			expect(actionUnder(second, "Pool:enter", `${target}/rpc/Pool-enter`, NOW), "so it allows the parent's action").toBe("Pool:enter");
			expect(actionUnder(second, "Gym:enter", `${target}/rpc/Gym-enter`, NOW), "and no action its parent doesn't list").toBeUndefined();
		});

		it("reads a parent without the field as that parent's own parent does, up to the root", () => {
			const middle = { id: "urn:cap:middle", parentCapability: ROOT };
			expect(delegatedActions(carrying(middle))).toEqual([EVERY_ACTION]);
		});

		it("refuses a document whose parent isn't the root and that doesn't carry its parent, with a typed cause", () => {
			expect(refusalOf(() => delegatedActions({ id: "urn:cap:orphan", parentCapability: "urn:cap:elsewhere" }))).toEqual({
				refused: { cause: REFUSAL_CAUSE.invalid, field: "allowedAction", issue: "invalid_type" },
				remedy: { do: "reload", what: "authority" },
			});
		});
	});

	it("refuses an empty allowedAction with a typed cause, and doesn't read it as every action", () => {
		expect(refusalOf(() => delegatedActions({ id: "urn:cap:empty", parentCapability: "urn:zcap:root:x", allowedAction: [] }))).toEqual({
			refused: { cause: REFUSAL_CAUSE.invalid, field: "allowedAction", issue: "too_small" },
			remedy: { do: "reload", what: "authority" },
		});
	});

	it("invokes the action required under a delegation that doesn't restrict an action", () => {
		const unrestricted = { parentCapability: `${ZCAP_ROOT_PREFIX}site`, invocationTarget: "http://site.test", expires: "2099-01-01T00:00:00Z" };
		expect(actionUnder(unrestricted, "Pool:enter", "http://site.test/rpc/x", NOW)).toBe("Pool:enter");
	});
});

describe("the keys that delegated a chain", () => {
	const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent("https://pool.example")}`;
	const [OWNER, LIFEGUARD] = ["did:key:zOwner", "did:key:zLifeguard"];
	const signedBy = (key: string, capabilityChain: unknown[]) => ({ proofPurpose: DELEGATION_PURPOSE, verificationMethod: `${key}#keys-1`, capabilityChain });
	const lifeguard = { id: "urn:cap:lifeguard", parentCapability: ROOT, controller: LIFEGUARD, allowedAction: ["Pool:*"], proof: signedBy(OWNER, [ROOT]) };
	const swimmer = { id: "urn:cap:swimmer", parentCapability: lifeguard.id, allowedAction: ["Pool:enter"], proof: signedBy(LIFEGUARD, [ROOT, lifeguard]) };

	it("are the signer of each delegation, the nearest first, each with the actions the delegation it signs from allows", () => {
		expect(delegatorsOf(swimmer)).toEqual([
			{ key: LIFEGUARD, allowedAction: ["Pool:*"] },
			{ key: OWNER, allowedAction: [EVERY_ACTION] },
		]);
	});

	it("are read from the proof that delegates, and not from another proof the document carries, which a holder can add", () => {
		const added = { proofPurpose: "assertionMethod", verificationMethod: "did:key:zAdded#zAdded" };
		expect(delegatorsOf({ ...swimmer, proof: [added, swimmer.proof] })).toEqual(delegatorsOf(swimmer));
		expect(delegatorsOf({ ...lifeguard, proof: added })).toEqual([]);
	});

	it("are none for a root, for a document without a proof, and past a parent the document doesn't carry", () => {
		expect(delegatorsOf({ id: ROOT, controller: OWNER })).toEqual([]);
		expect(delegatorsOf({ ...lifeguard, proof: undefined })).toEqual([]);
		expect(delegatorsOf({ ...swimmer, proof: signedBy(LIFEGUARD, [ROOT, lifeguard.id]) })).toEqual([]);
	});

	it("name the nearest that may delegate an action, or none where none may", () => {
		const delegators = delegatorsOf(swimmer);
		expect(delegatorAllowing(delegators, "Pool:drain")).toBe(LIFEGUARD);
		expect(delegatorAllowing(delegators, "Gym:enter")).toBe(OWNER);
		expect(delegatorAllowing(delegators.slice(0, 1), "Gym:enter")).toBeUndefined();
	});
});

describe("what a holder delegates to another key", () => {
	const target = "https://pool.example";
	const [POOL, ENTER_POOL] = ["Pool:*", "Pool:enter"];
	const [VISITOR_ENDS, LIFEGUARD_ENDS, ASKED_EARLIER, ASKED_LATER] = ["2099-01-01T00:00:00Z", "2099-06-01T00:00:00Z", "2098-01-01T00:00:00Z", "2100-01-01T00:00:00Z"];
	const ROOT = `${ZCAP_ROOT_PREFIX}${encodeURIComponent(target)}`;
	const lifeguard = { id: "urn:cap:lifeguard", parentCapability: ROOT, invocationTarget: target, allowedAction: [POOL, readAction(Access.confidential)], expires: LIFEGUARD_ENDS };
	/** A delegation from `parent` that states `stated`, carrying its parent as zcap-LD embeds it. */
	const under = (parent: TDelegation, stated: TStatedActions, id = "urn:cap:child") => ({
		id,
		parentCapability: String(parent.id),
		invocationTarget: target,
		expires: VISITOR_ENDS,
		...documentActions(stated, []),
		proof: { proofPurpose: DELEGATION_PURPOSE, capabilityChain: [ROOT, parent] },
	});
	const caveated = (action: string[]): TStatedActions["actionCaveat"] => [{ type: ACTION_CAVEAT, action: action.map((named) => ActionSchema.parse(named)) }];
	const visitor = { id: "urn:cap:visitor", parentCapability: ROOT, invocationTarget: target, allowedAction: [readAction(Access.unrestricted)], expires: VISITOR_ENDS };

	it("narrows the first delegation that allows every requested action, and the delegation holds the requested actions and nothing else its parent lists", () => {
		const narrowed = narrowing([visitor, lifeguard], { wanted: [ENTER_POOL, readAction(Access.unrestricted)], expires: ASKED_LATER, target, now: NOW });
		if (isWidening(narrowed)) throw new Error("the narrowing was refused");
		expect(narrowed).toMatchObject({ parent: lifeguard, allowedAction: lifeguard.allowedAction, expires: LIFEGUARD_ENDS });
		expect(narrowed.actionCaveat, "with a caveat of the requested actions, since the parent lists other actions that allow them").toEqual([
			{ type: ACTION_CAVEAT, action: [ENTER_POOL, readAction(Access.unrestricted)] },
		]);
		expect(delegatedActions(under(lifeguard, narrowed))).toEqual([ENTER_POOL, readAction(Access.unrestricted)]);
		expect(
			narrowing([visitor], { wanted: [readAction(Access.unrestricted)], expires: ASKED_EARLIER, target, now: NOW }),
			"and at the requested expiry where that is earlier",
		).toMatchObject({ expires: ASKED_EARLIER });
	});

	it("lists the requested actions themselves, without a caveat, under a parent that restricts nothing, and holds an area's action it requested", () => {
		const owner = { id: "urn:cap:owner", parentCapability: ROOT, invocationTarget: target, expires: LIFEGUARD_ENDS };
		const narrowed = narrowing([owner], { wanted: [ENTER_POOL, readAction(Access.unrestricted)], expires: ASKED_EARLIER, target, now: NOW });
		expect(narrowed).toMatchObject({ allowedAction: [ENTER_POOL, readAction(Access.unrestricted)], actionCaveat: LISTED_ALONE });
		const whole = narrowing([lifeguard], { wanted: [POOL], expires: ASKED_EARLIER, target, now: NOW });
		expect(whole, "and an action the parent lists is delegated whole without a caveat").toMatchObject({ allowedAction: [POOL], actionCaveat: LISTED_ALONE });
	});

	it("bounds what a delegation holds by each caveat of its chain, the narrower of two where one is within the other", () => {
		const guard = under(lifeguard, { allowedAction: [POOL], actionCaveat: caveated([ENTER_POOL, "Pool:leave"]) }, "urn:cap:guard");
		expect(delegatedActions(guard)).toEqual([ENTER_POOL, "Pool:leave"]);
		expect(listedActions(guard), "and it lists what zcap-LD compares").toEqual([POOL]);
		const inner = under(guard, { allowedAction: [POOL], actionCaveat: caveated([ENTER_POOL]) });
		expect(delegatedActions(inner), "an inner caveat that is narrower bounds it").toEqual([ENTER_POOL]);
		const wider = under(guard, { allowedAction: [POOL], actionCaveat: caveated([POOL]) });
		expect(delegatedActions(wider), "and an inner caveat that is wider holds what the outer one allows").toEqual([ENTER_POOL, "Pool:leave"]);
		const uncaveated = under(guard, { allowedAction: [POOL], actionCaveat: LISTED_ALONE });
		expect(delegatedActions(uncaveated), "as a delegation that lists its own actions and states no caveat does").toEqual([ENTER_POOL, "Pool:leave"]);
		expect(
			delegatedActions(under(lifeguard, { allowedAction: [readAction(Access.confidential)], actionCaveat: caveated([readAction(Access.unrestricted)]) })),
			"a read is bounded to a narrower level",
		).toEqual([readAction(Access.unrestricted)]);
		expect(actionUnder(inner, "Pool:leave", target, NOW), "so a holder invokes nothing for an action outside the caveat").toBeUndefined();
		expect(actionUnder(inner, ENTER_POOL, target, NOW), "and invokes the action it lists for one within it").toBe(POOL);
	});

	it("refuses a caveat that names an action its capability doesn't list, a chain that holds no action, and a caveat that isn't a list of actions", () => {
		const issueOf = (stated: TStatedActions, parent: TDelegation = lifeguard) => refusalOf(() => delegatedActions(under(parent, stated))).refused;
		expect(issueOf({ allowedAction: [ENTER_POOL], actionCaveat: caveated([POOL]) })).toEqual({ cause: REFUSAL_CAUSE.invalid, field: ZCAP_CAVEAT, issue: ACTIONS_ISSUE.widens });
		const guard = under(lifeguard, { allowedAction: [POOL], actionCaveat: caveated([ENTER_POOL]) }, "urn:cap:guard");
		expect(issueOf({ allowedAction: [POOL], actionCaveat: caveated(["Pool:leave"]) }, guard)).toEqual({
			cause: REFUSAL_CAUSE.invalid,
			field: ZCAP_CAVEAT,
			issue: ACTIONS_ISSUE.holdsNothing,
		});
		expect(refusalOf(() => delegatedActions({ ...guard, [ZCAP_CAVEAT]: [{ type: ACTION_CAVEAT, action: [] }] })).refused).toMatchObject({ field: ZCAP_CAVEAT, issue: "too_small" });
		expect(refusalOf(() => delegatedActions({ ...guard, proof: undefined })).refused, "and a delegation that lists its actions and doesn't carry its parent").toMatchObject({
			issue: "invalid_type",
		});
	});

	it("names the action a delegation would give beyond its parent: one the parent doesn't list, one its caveat widens, or one the parent doesn't hold", () => {
		const guard = under(lifeguard, { allowedAction: [POOL], actionCaveat: caveated([ENTER_POOL]) }, "urn:cap:guard");
		expect(widenedAction({ allowedAction: [ENTER_POOL], actionCaveat: LISTED_ALONE }, guard), "zcap-LD compares the listed actions by their text").toBe(ENTER_POOL);
		expect(widenedAction({ allowedAction: [POOL], actionCaveat: LISTED_ALONE }, guard), "a listed action isn't delegated onward without the caveat that bounds it").toBe(POOL);
		expect(widenedAction({ allowedAction: [POOL], actionCaveat: caveated(["Pool:leave"]) }, guard)).toBe("Pool:leave");
		expect(widenedAction({ allowedAction: [POOL], actionCaveat: caveated(["Gym:enter"]) }, guard), "a caveat names only what the delegation lists").toBe("Gym:enter");
		expect(widenedAction({ allowedAction: [POOL], actionCaveat: caveated([ENTER_POOL]) }, guard)).toBeUndefined();
		expect(widenedAction(statedActions(guard), lifeguard), "and a document's stated actions are read from it").toBeUndefined();
	});

	it("states what it narrowed of what it is delegated from: the actions, the target and the end, each as its parent allows it and as it does", () => {
		const swimmer = { ...under(lifeguard, { allowedAction: [POOL], actionCaveat: caveated([ENTER_POOL]) }), invocationTarget: `${target}/lanes` };
		expect(attenuationOf(swimmer), "the actions are the held ones, so a caveat narrows them where the listed actions are the parent's").toEqual({
			action: { from: [POOL, readAction(Access.confidential)], to: [ENTER_POOL] },
			target: { from: target, to: `${target}/lanes` },
			expires: { from: LIFEGUARD_ENDS, to: VISITOR_ENDS },
		});
		expect(attenuationOf(lifeguard), "the root allows every action at its target, without an end").toEqual({
			action: { from: [EVERY_ACTION], to: [POOL, readAction(Access.confidential)] },
			expires: { from: NEVER_EXPIRES, to: LIFEGUARD_ENDS },
		});
	});

	it("states nothing of what it passes on whole, and nothing of a root, which is delegated from none", () => {
		expect(attenuationOf({ ...under(lifeguard, statedActions(lifeguard)), expires: LIFEGUARD_ENDS })).toEqual({});
		expect(attenuationOf({ id: ROOT, controller: "did:key:zOwner" })).toEqual({});
	});

	it("holds in common only what both of two lists of actions allow", () => {
		expect(actionsWithin([EVERY_ACTION], [ENTER_POOL, readAction(Access.unrestricted)])).toEqual([ENTER_POOL, readAction(Access.unrestricted)]);
		expect(actionsWithin([POOL, readAction(Access.confidential)], [ENTER_POOL, "Gym:enter", readAction(Access.unrestricted)])).toEqual([
			ENTER_POOL,
			readAction(Access.unrestricted),
		]);
		expect(actionsWithin([ENTER_POOL], ["Pool:leave"])).toEqual([]);
	});

	it("refuses a delegation that would widen its parent, naming the action and its request as the remedy", () => {
		expect(narrowing([visitor], { wanted: [ENTER_POOL], expires: VISITOR_ENDS, target, now: NOW })).toEqual({
			refused: { cause: REFUSAL_CAUSE.lacksAction, action: ENTER_POOL },
			remedy: { do: "request", action: ENTER_POOL },
		});
		expect(narrowing([], { wanted: [ENTER_POOL], expires: VISITOR_ENDS, target, now: NOW }), "and where the holder holds no delegation").toMatchObject({
			refused: { cause: REFUSAL_CAUSE.lacksAction, action: ENTER_POOL },
		});
		const swimmer = { id: "urn:cap:swimmer", parentCapability: ROOT, invocationTarget: target, allowedAction: [ENTER_POOL], expires: VISITOR_ENDS };
		expect(
			narrowing([visitor, swimmer], { wanted: [readAction(Access.unrestricted), ENTER_POOL], expires: VISITOR_ENDS, target, now: NOW }),
			"and where each action is held by another delegation, the first one the first delegation lacks",
		).toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action: ENTER_POOL } });
	});
});

describe("the level of a written record", () => {
	const [READS_PRIVATE, PUBLISHES] = [readAction(Access.confidential), writeAction(Access.unrestricted)];
	const run = { ceiling: undefined, held: undefined };
	const reader = { ceiling: Access.confidential, held: [READS_PRIVATE] };
	const publicReader = { ceiling: Access.unrestricted, held: [readAction(Access.unrestricted)] };
	const PUBLISHED = { type: "Published", levels: [Access.unrestricted] };
	const KEPT = { type: "Kept", levels: [Access.confidential] };
	const EVERY = { type: "Every", levels: [Access.confidential, Access.disclosed, Access.unrestricted] };

	it("is the one level a type declares, stated or not, and refuses a write that states another level", () => {
		expect(writtenAt(undefined, PUBLISHED, run)).toBe(Access.unrestricted);
		expect(writtenAt(Access.unrestricted, PUBLISHED, run)).toBe(Access.unrestricted);
		expect(() => writtenAt(Access.confidential, PUBLISHED, run), "a type's one level holds for an unbounded write too").toThrow(
			undeclaredLevelRefusal(PUBLISHED.type, Access.confidential, PUBLISHED.levels),
		);
		expect(() => writtenAt(Access.unrestricted, KEPT, run)).toThrow(undeclaredLevelRefusal(KEPT.type, Access.unrestricted, KEPT.levels));
	});

	it("writes a type's one level for a writer whose ceiling is narrower, and refuses it to a writer that reads more and doesn't hold its write", () => {
		expect(writtenAt(undefined, KEPT, publicReader), "an unrestricted reader's record of a confidential type is confidential").toBe(Access.confidential);
		expect(() => writtenAt(undefined, PUBLISHED, reader)).toThrow(PUBLISHES);
		expect(writtenAt(undefined, PUBLISHED, { ...reader, held: [READS_PRIVATE, PUBLISHES] })).toBe(Access.unrestricted);
		expect(writtenAt(undefined, PUBLISHED, { ...reader, held: [EVERY_ACTION] }), "as it is for a writer holding every action").toBe(Access.unrestricted);
	});

	it("is a stated level a type of several levels declares, and refuses a level it doesn't declare", () => {
		expect(writtenAt(Access.disclosed, EVERY, run)).toBe(Access.disclosed);
		expect(() => writtenAt(Access.disclosed, { type: "Shared", levels: [Access.confidential, Access.unrestricted] }, run)).toThrow(
			undeclaredLevelRefusal("Shared", Access.disclosed, [Access.confidential, Access.unrestricted]),
		);
	});

	it("is no more widely read than the arguments its step read where it states none, and the one most readers read of those the type declares", () => {
		const derived = (levels: AccessLevel[], argumentsAt: AccessLevel) => writtenAt(undefined, { type: "Derived", levels }, { ...publicReader, argumentsAt });
		expect(derived(EVERY.levels, Access.confidential)).toBe(Access.confidential);
		expect(derived(EVERY.levels, Access.disclosed), "what is derived from a disclosed value is a new record, which every reader reads as it reads the value").toBe(
			Access.unrestricted,
		);
		expect(derived(KEPT.levels, Access.disclosed)).toBe(Access.confidential);
		expect(() => derived(PUBLISHED.levels, Access.confidential)).toThrow(derivedUndeclaredLevelRefusal("Derived", Access.confidential, PUBLISHED.levels));
		expect(writtenAt(Access.unrestricted, EVERY, { ...publicReader, argumentsAt: Access.confidential }), "a level the write states").toBe(Access.unrestricted);
	});

	it("is the narrower of a type's broadest level and the writer's ceiling where a write to a type of several levels doesn't state one, so the writer reads back what it wrote", () => {
		expect(writtenAt(undefined, EVERY, run)).toBe(Access.confidential);
		expect(writtenAt(undefined, EVERY, publicReader)).toBe(Access.unrestricted);
		expect(writtenAt(undefined, EVERY, reader)).toBe(Access.confidential);
		expect(() =>
			writtenAt(undefined, { type: "Shared", levels: [Access.confidential, Access.disclosed] }, { ceiling: Access.unrestricted, held: [readAction(Access.unrestricted)] }),
		).toThrow(followedUndeclaredLevelRefusal("Shared", Access.unrestricted, [Access.confidential, Access.disclosed]));
	});

	it("refuses a stated level more unrestricted than the writer's ceiling and names the action it requires", () => {
		expect(() => writtenAt(Access.unrestricted, EVERY, reader)).toThrow(PUBLISHES);
		expect(() => writtenAt(Access.unrestricted, undefined, reader), "as it does for a quad of a type that doesn't declare levels").toThrow(PUBLISHES);
	});

	it("doesn't refuse a level to a writer that a ceiling doesn't bound or that holds every action, so a store doesn't read a record's level for either writer", () => {
		expect(writesAtEveryLevel(run)).toBe(true);
		expect(writesAtEveryLevel({ ...reader, held: [EVERY_ACTION] })).toBe(true);
		expect(writesAtEveryLevel(reader)).toBe(false);
	});
});

describe("what a read returns", () => {
	it("is the records a reader of that visibility reads, so an unrestricted reader reads each disclosed record and each unrestricted one", () => {
		expect(levelsWithin(Access.unrestricted)).toEqual([Access.disclosed, Access.unrestricted]);
		expect(levelsWithin(Access.confidential)).toEqual([Access.confidential, Access.disclosed, Access.unrestricted]);
	});

	it("refuses a record whose level isn't one of the levels, and a record that doesn't state one", () => {
		expect(() => withinAccess("Confidential", Access.unrestricted)).toThrow(unknownAccessLevelRefusal("Confidential"));
		expect(() => withinAccess(undefined, Access.unrestricted), "and a record that doesn't state a level").toThrow(STORED_RECORD_WITHOUT_LEVEL);
	});
});

describe("the audience a call reads within", () => {
	const CIRCLE = "https://a.example/actors/circle";
	it("is the one audience that the path, the capability and the envelope state", () => {
		expect(narrowedAudience(undefined, undefined, undefined)).toEqual({});
		expect(narrowedAudience(CIRCLE, undefined, CIRCLE)).toEqual({ audience: CIRCLE });
		expect(narrowedAudience(undefined, CIRCLE)).toEqual({ audience: CIRCLE });
	});

	it("refuses a call that two audiences confine", () => {
		expect(narrowedAudience(CIRCLE, "https://a.example/actors/other")).toEqual({
			refused: `the call is confined to ${CIRCLE} and https://a.example/actors/other. A call can read the confidential records of only one audience. Make the call within one of them`,
		});
	});
});

describe("exhaustive audience and level checks", () => {
	const LEVELS = [Access.unrestricted, Access.disclosed, Access.confidential] as const;
	const AUD_A = "urn:group:a";
	const AUD_B = "urn:group:b";

	it("evaluates mayReadAt across every held read action, record level, audience, and membership tuple", () => {
		const heldCases = [
			{ name: "none", held: [] as string[], reads: new Set<string>() },
			{ name: "star", held: [EVERY_ACTION], reads: new Set(LEVELS) },
			{ name: Access.unrestricted, held: [readAction(Access.unrestricted)], reads: new Set(levelsWithin(Access.unrestricted)) },
			{ name: Access.confidential, held: [readAction(Access.confidential)], reads: new Set(levelsWithin(Access.confidential)) },
		];
		for (const { name, held, reads } of heldCases) {
			for (const level of LEVELS) {
				for (const audience of [undefined, AUD_A]) {
					for (const member of [true, false]) {
						const inAudience = vi.fn(() => member);
						const levelAllowed = reads.has(level);
						const expected = levelAllowed && (audience === undefined || level !== Access.confidential || member);
						expect(mayReadAt(held, level, audience, inAudience), `${name} / ${level} / ${String(audience)} / ${String(member)}`).toBe(expected);
						expect(inAudience).toHaveBeenCalledTimes(levelAllowed && audience !== undefined && level === Access.confidential ? 1 : 0);
					}
				}
			}
		}
	});

	it("evaluates narrowedAudience over all 2- and 3-audience combinations", () => {
		const choices = [undefined, AUD_A, AUD_B] as const;
		const expectedOf = (list: ReadonlyArray<string | undefined>) => {
			const distinct = [...new Set(list.filter((item): item is string => item !== undefined))];
			if (distinct.length > 1) return { refused: true };
			if (distinct.length === 1) return { audience: distinct[0] };
			return {};
		};
		for (const a of choices) {
			for (const b of choices) {
				const out2 = narrowedAudience(a, b);
				const exp2 = expectedOf([a, b]);
				if ("refused" in exp2) expect("refused" in out2).toBe(true);
				else expect(out2).toEqual(exp2);
				for (const c of choices) {
					const out3 = narrowedAudience(a, b, c);
					const exp3 = expectedOf([a, b, c]);
					if ("refused" in exp3) expect("refused" in out3).toBe(true);
					else expect(out3).toEqual(exp3);
				}
			}
		}
	});

	it("evaluates writesAtEveryLevel and writtenAt across every ceiling, stated level, and write action", () => {
		const writeChoices: string[][] = [
			[],
			[EVERY_ACTION],
			[writeAction(Access.unrestricted)],
			[writeAction(Access.confidential)],
			[writeAction(Access.confidential), writeAction(Access.unrestricted)],
		];
		for (const ceiling of [undefined, ...VISIBILITIES]) {
			for (const held of writeChoices) {
				const bound = { ceiling, held };
				const canEverywhere =
					ceiling === undefined || held.includes(EVERY_ACTION) || VISIBILITIES.every((level) => !readMoreWidely(level, ceiling) || held.includes(writeAction(level)));
				expect(writesAtEveryLevel(bound), `writesAtEveryLevel ${String(ceiling)} ${held.join(",")}`).toBe(canEverywhere);
				for (const stated of LEVELS) {
					const declared = { type: "Note", levels: LEVELS };
					const mayWriteStated = ceiling === undefined || held.includes(EVERY_ACTION) || !readMoreWidely(stated, ceiling) || held.includes(writeAction(visibilityOf(stated)));
					if (mayWriteStated) expect(writtenAt(stated, declared, bound)).toBe(stated);
					else expect(() => writtenAt(stated, declared, bound)).toThrow();
				}
			}
		}
	});
});
