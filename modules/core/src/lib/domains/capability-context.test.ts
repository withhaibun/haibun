/**
 * A capability covers the calls a step makes. It doesn't cover work that outlives the step.
 *
 * The async context carries the capability down a call chain. A step dispatched inside another step therefore runs
 * under the same authority. The same mechanism would carry the capability into work that a step starts and leaves
 * running. Work that ticks on its own therefore runs under a capability it sets instead of the step's.
 */
import { PROVE_KEY, REMEDY } from "../transport/domains/rpc-wire.js";
import { readFileSync } from "node:fs";
import { recordChange, stepWrites } from "../steps/domains/contract.js";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
	runActingFor,
	actingFor,
	attributedFor,
	admitApart,
	admitSpawn,
	apartRefusal,
	callBounds,
	confirmingOf,
	runConfirming,
	actsAsItself,
	isOwnWork,
	callConfinement,
	callerAt,
	confinedCall,
	recordingTheCall,
	turnBound,
	turnTaken,
	writeBound,
	requestInCall,
	ANOTHERS_REQUEST_REFUSAL,
	inCall,
	inStep,
	mayRun,
	nestedOf,
	stepAttributedTo,
	readingAt,
	WITHOUT_READ_REFUSAL,
	runAnothersText,
	laterCall,
	type TEnclosing,
	startedCall,
	callBearer,
	runBearing,
	runAuthorizedWith,
	RUN_AUTHORITY,
	runInCall,
	runInTurn,
	runStatementReadingAt,
	readCeilingWithin,
	readLevelWithin,
	runReadingAt,
	writesInFlight,
	outlivedFeature,
	writingAsCycle,
	shownTo,
	callInvokedBy,
	runInvoked,
	runAsInstance,
	attributedAgentOf,
	attributedCall,
	callAttribution,
	CALLER_KIND,
	resumingCall,
	runAssuming,
	runAttributedTo,
	runNested,
	runUnrecorded,
	verifiedCallerAt,
	callSignedRequest,
	REQUEST_CALL,
	actingOutsideCallRefusal,
	UNSIGNED_OUTSIDE_CALL_REFUSAL,
	type TCallAttribution,
	type TCallContext,
} from "./capability-context.js";
import { writerOf, writesManually } from "../records/derivations/recall.js";
import { ASSUMING_MODE, EARL_LABEL, EARL_MODE } from "./earl.js";
import { PRINCIPAL_LABEL } from "./record-labels.js";
import { isRefusal } from "./util.js";
import { callOfTest, aTurn, personCall, TURN_MODEL } from "../test/lib.js";
import { ActionSchema, EVERY_ACTION, NamedActionSchema, readAction, writeAction } from "./actions.js";
import { Access, AccessQuery, NOTE_LABEL, ceilingFor } from "./resources.js";
import { HOLDER_KIND, type THolderKind } from "./caveats.js";
import type { TRestsOn } from "./authority-types.js";
import type { DispatchContext } from "../actuality/pipelines/step-dispatch.js";

const MODEL = "did:example:model";
/** What a capability that reads confidential records states. */
const READS = [readAction(Access.confidential)];
describe("the capability a step runs under", () => {
	it("is undefined outside a dispatch", () => {
		expect(inCall()?.capabilityAction).toBeUndefined();
	});

	it("reaches the calls the step makes, including asynchronous ones", async () => {
		const seen = await runAuthorizedWith("Instance:run", async () => {
			await new Promise((resolve) => setTimeout(resolve, 1));
			return inCall()?.capabilityAction;
		});
		expect(seen).toBe("Instance:run");
	});

	it("ends with the step, so a later call doesn't inherit it", async () => {
		await runAuthorizedWith("Instance:run", () => Promise.resolve(undefined));
		expect(inCall()?.capabilityAction).toBeUndefined();
	});

	it("is replaced in work that a step starts and leaves running", async () => {
		let ticked: string | string[] | undefined = "unset";
		// The timer schedules work that outlives the step. That work sets an undefined capability, as a tick sets its own.
		await runAuthorizedWith("Instance:run", () => {
			setTimeout(() => void runAuthorizedWith(undefined, () => Promise.resolve(void (ticked = inCall()?.capabilityAction))), 1);
			return Promise.resolve();
		});
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(ticked, "a timer left running would otherwise hold the authority of whoever started it").toBeUndefined();
	});

	it("nests: an inner call may run under a narrower capability without changing the outer one", async () => {
		await runAuthorizedWith("Instance:run", async () => {
			await runAuthorizedWith("Instance:read", async () => expect(inCall()?.capabilityAction).toBe("Instance:read"));
			expect(inCall()?.capabilityAction).toBe("Instance:run");
		});
	});
});

describe("the steps a listing shows", () => {
	it("are those the caller holds, where it doesn't act for another caller", async () => {
		expect(await runAuthorizedWith(`Read:${Access.unrestricted}`, () => Promise.resolve(shownTo()))).toBe(`Read:${Access.unrestricted}`);
	});

	it("are those another caller holds where the caller acts for it, and the caller still calls only what it holds", async () => {
		const seen = await runAuthorizedWith(["*"], () =>
			runInCall({ ...callOfTest(), shown: inCall()?.capabilityAction }, () =>
				runAuthorizedWith(`Read:${Access.unrestricted}`, () => Promise.resolve({ shown: shownTo(), held: inCall()?.capabilityAction })),
			),
		);
		expect(seen).toEqual({ shown: ["*"], held: `Read:${Access.unrestricted}` });
	});
});

describe("the ceiling a read runs under", () => {
	it("is what the boundary set, and a read outside one isn't bounded", async () => {
		expect(readingAt(), "a line of actuality's own features isn't bounded by a ceiling").toBeUndefined();
		// biome-ignore lint/suspicious/useAwait: runReadingAt takes a () => Promise<T>, and the scope doesn't await a promise
		await runReadingAt(Access.unrestricted, async () => {
			expect(readingAt()).toBe(Access.unrestricted);
		});
		expect(readingAt(), "and the ceiling ends with the call that set it").toBeUndefined();
	});

	it("isn't widened by a scope inside it, and an inner scope may only narrow it", async () => {
		// A model turn runs its tool calls at its context's resolved level, inside the ceiling the web boundary set for the
		// caller. The turn's level may be wider than the caller's ceiling. A read inside the turn stays within both.
		await runReadingAt(Access.unrestricted, async () => {
			// biome-ignore lint/suspicious/useAwait: runReadingAt takes a () => Promise<T>, and the scope doesn't await a promise
			await runReadingAt(Access.confidential, async () => {
				expect(readingAt(), "a read scoped above the ceiling reads at the ceiling").toBe(Access.unrestricted);
			});
			// biome-ignore lint/suspicious/useAwait: runReadingAt takes a () => Promise<T>, and the scope doesn't await a promise
			await runReadingAt(undefined, async () => {
				expect(readingAt(), "a scope that doesn't state a level keeps the ceiling in force").toBe(Access.unrestricted);
			});
		});
		await runReadingAt(Access.confidential, async () => {
			// biome-ignore lint/suspicious/useAwait: runReadingAt takes a () => Promise<T>, and the scope doesn't await a promise
			await runReadingAt(Access.unrestricted, async () => {
				expect(readingAt(), "a read scoped below the ceiling reads at its own level").toBe(Access.unrestricted);
			});
		});
	});
});

describe("the level a typed value of a call states", () => {
	it("is the narrower of the call's ceiling and the stated level, and the call's ceiling where the value states none", async () => {
		// biome-ignore lint/suspicious/useAwait: runReadingAt takes a () => Promise<T>, and the scope doesn't await a promise
		await runReadingAt(Access.unrestricted, async () => {
			expect(readCeilingWithin(Access.unrestricted), "the stated level").toBe(Access.unrestricted);
			expect(readCeilingWithin(Access.confidential), "a wider stated level doesn't widen").toBe(Access.unrestricted);
			expect(readCeilingWithin(undefined)).toBe(Access.unrestricted);
			expect(readLevelWithin(Access.unrestricted), "the level of what the call may have read, within the stated one").toBe(Access.unrestricted);
			expect(readLevelWithin(Access.confidential)).toBe(Access.unrestricted);
			expect(readLevelWithin(undefined)).toBe(Access.unrestricted);
		});
	});

	it("is the stated level for actuality's own work, and the limit that reaches every level where the value states none", () => {
		expect(readCeilingWithin(Access.unrestricted)).toBe(Access.unrestricted);
		expect(readCeilingWithin(undefined)).toBe(ceilingFor(AccessQuery.all));
	});
});

describe("a cycle that writes as its own act", () => {
	const changes = [recordChange("Delivery")];

	it("writes under its own changes in place of the contract of the step in flight, which leaves them out", () => {
		const stepContract = stepWrites({ contract: { changes: [recordChange("Note")] } }, "Writer", () => undefined);
		const writes = runInCall(inStep(inCall(), { seqPath: "0.1", reportsAt: undefined, writes: stepContract }), () => writingAsCycle("Cycler", changes, () => writesInFlight()));
		expect(writes?.step, "the cycle's writes").toBe("Cycler");
		expect(writes?.changes).toEqual(stepWrites({ contract: { changes } }, "Cycler", () => undefined)?.changes);
	});

	it("runs as it is outside a call", () => {
		expect(writingAsCycle("Cycler", changes, () => inCall())).toBeUndefined();
	});
});

describe("an act that outlives its feature", () => {
	it("is stated to the step it is done in, also from a cycle beside the step, and states nothing outside a step", () => {
		let stated = 0;
		const outlived = () => void stated++;
		const inAStep = (within: () => void) => runInCall(inStep(inCall(), { seqPath: "0.1", reportsAt: undefined, outlived }), within);
		outlivedFeature();
		expect(stated).toBe(0);
		inAStep(outlivedFeature);
		inAStep(() => writingAsCycle("Cycler", [recordChange("Widget")], outlivedFeature));
		expect(stated).toBe(2);
	});
});

describe("the outermost step of a call", () => {
	const step = (seqPath: string) => ({ seqPath, reportsAt: undefined });

	it("is the call's first step, for every step inside the call", () => {
		const inner = runInCall(inStep(inCall(), step("0.1")), () => runInCall(inStep(inCall(), step("0.1.1")), () => inCall()?.step));
		expect(inner).toEqual({ seqPath: "0.1.1", reportsAt: undefined, outermost: "0.1", turns: [], ends: [] });
	});

	it("begins again where a call proves its principal, since that call isn't part of the step during which it arrived", async () => {
		const arrived = await runInCall(inStep(inCall(), step("0.1")), () =>
			runInCall({ ...callOfTest(), principal: "did:example:caller", step: undefined }, () => Promise.resolve(runInCall(inStep(inCall(), step("0.9")), () => inCall()?.step))),
		);
		expect(arrived?.outermost).toBe("0.9");
	});
});

describe("a call that leaves no record", () => {
	it("is outside the step in progress and states that its steps aren't recorded, in the call in force or without one", () => {
		const within = runInCall(inStep({ ...callOfTest(), principal: "did:example:caller" }, { seqPath: "0.1", reportsAt: undefined }), () => runUnrecorded(() => inCall()));
		expect({ principal: within?.principal, step: within?.step, unrecorded: within?.unrecorded }).toEqual({ principal: "did:example:caller", step: undefined, unrecorded: true });
		expect(runUnrecorded(() => inCall()?.unrecorded)).toBe(true);
	});
});

describe("the agent a step acts for", () => {
	it("is the agent of the step's call, which the work beneath the step keeps, so a write beneath it is the agent's", () => {
		const turn = attributedCall(REQUEST_CALL, "openai:thinker");
		const acts = runInCall(nestedOf(turn, { seqPath: "0.1", reportsAt: undefined, attributedTo: turn.attributedTo }), () => ({
			call: inCall()?.attributedTo,
			step: stepAttributedTo(),
			beneath: runInCall(nestedOf(inCall(), { seqPath: "0.1.1", reportsAt: undefined }), () => stepAttributedTo()),
			outside: runUnrecorded(() => stepAttributedTo()),
		}));
		expect(acts).toEqual({ call: "openai:thinker", step: "openai:thinker", beneath: "openai:thinker", outside: "openai:thinker" });
	});
});

describe("a caller a boundary states", () => {
	it("replaces the authority, the principal and the read scope of the code that reached the boundary", async () => {
		const held = [readAction(Access.unrestricted)];
		const seen = await runAuthorizedWith(["*"], () =>
			runReadingAt(undefined, () =>
				runInCall({ ...callOfTest(), principal: "did:example:instance", step: undefined }, () =>
					runInCall(callerAt({ held, principal: "did:example:wallet" }), async () => ({
						authorized: inCall()?.capabilityAction,
						held: inCall()?.held,
						as: inCall()?.principal,
						at: readingAt(),
					})),
				),
			),
		);
		expect(seen).toEqual({ authorized: held, held, as: "did:example:wallet", at: Access.unrestricted });
	});

	it("refuses each read where the caller doesn't hold one", async () => {
		await expect(runInCall(callerAt({ held: [], principal: undefined }), async () => readingAt())).rejects.toThrow(WITHOUT_READ_REFUSAL);
	});
});

describe("the audience and the types a call reads and writes within", () => {
	const CIRCLE = "https://a.example/actors/circle";
	const confined = callerAt({ held: [readAction(Access.confidential)], principal: undefined, audience: CIRCLE });

	it("states the audience in the write bound, and both in the envelope to another instance", async () => {
		expect(await runInCall(confined, () => Promise.resolve({ writes: writeBound().audience, sends: callConfinement() }))).toEqual({ writes: CIRCLE, sends: { audience: CIRCLE } });
		const ofTypes = callerAt({ held: [readAction(Access.confidential)], principal: undefined, reads: [NOTE_LABEL] });
		expect(await runInCall(ofTypes, () => Promise.resolve(callConfinement())), "a component's call").toEqual({ reads: [NOTE_LABEL] });
		expect(
			await runInCall(callerAt({ held: [readAction(Access.confidential)], principal: undefined }), () => Promise.resolve(callConfinement())),
			"a call nothing confines",
		).toEqual({});
	});

	it("runs a boundary caller that states a model's turn inside that turn's bound", async () => {
		const opened = { ...aTurn(Access.confidential), audience: CIRCLE };
		const turn = callerAt({ held: [readAction(Access.unrestricted)], principal: undefined, turn: opened });
		expect(await runInCall(turn, () => Promise.resolve(turnBound()))).toEqual(opened);
		expect(await runInCall(turn, () => Promise.resolve(callBounds())), "and sends that turn on to the next instance").toEqual({ turn: opened });
		expect(
			await runInCall(callerAt({ held: [readAction(Access.confidential)], principal: undefined }), () => Promise.resolve(turnBound())),
			"a caller outside a turn",
		).toBeUndefined();
	});

	it("bounds a turn by what it opened at, whichever qualifier a call inside the turn states", async () => {
		const reader = callerAt({ held: [readAction(Access.confidential)], principal: undefined });
		const inTurn = <T>(within: () => Promise<T>): Promise<T> =>
			runInCall(reader, () => runReadingAt(Access.confidential, () => runInTurn({ agent: TURN_MODEL, ask: "turn-1" }, within)));
		const bound = () => Promise.resolve(turnBound());
		const opened = aTurn(Access.confidential);
		expect(await inTurn(bound)).toEqual(opened);
		expect(await inTurn(() => runStatementReadingAt(Access.unrestricted, bound)), `reading at ${Access.unrestricted}`).toMatchObject(opened);
		expect(await inTurn(() => runAuthorizedWith([readAction(Access.unrestricted)], () => runNested(bound))), "holding only an unrestricted read").toMatchObject(opened);
		expect(await inTurn(() => runReadingAt(Access.unrestricted, () => runInTurn({ agent: "example:other", ask: "turn-2" }, bound))), "a turn the first one asked").toEqual({
			...opened,
			agents: ["example:other"],
		});
		const overCircle = (within: () => Promise<unknown>) => {
			const confined = confinedCall(inCall(), { held: READS, audience: CIRCLE });
			if (isRefusal(confined)) throw new Error(confined.refused);
			return runInCall(confined, within);
		};
		expect(await inTurn(() => overCircle(bound)), "holding a capability over one audience").not.toHaveProperty("audience");
	});

	it("keeps the audience of a caller that doesn't hold a read action, in its write bound and in the work beneath it", async () => {
		const writer = callerAt({ held: [writeAction(Access.confidential)], principal: undefined, audience: CIRCLE });
		expect(await runInCall(writer, () => Promise.resolve(writeBound().audience))).toBe(CIRCLE);
		expect(await runInCall(nestedOf(writer), () => Promise.resolve(writeBound().audience)), "the work of a step it dispatches").toBe(CIRCLE);
	});

	it("doesn't bound actuality's record of the call, which keeps the call's ceiling", async () => {
		const held = [readAction(Access.confidential)];
		for (const call of [confined, callerAt({ held, principal: undefined, reads: [NOTE_LABEL] })])
			expect(await runInCall(call, () => recordingTheCall(() => Promise.resolve(writeBound())))).toEqual({ ceiling: Access.confidential, held, readsRecords: true });
	});

	it("states whether the writer reads records, which a caller without a read action doesn't", async () => {
		expect(await runInCall(callerAt({ held: [], principal: undefined }), () => Promise.resolve(writeBound()))).toEqual({ ceiling: undefined, held: [], readsRecords: false });
		expect(writeBound().readsRecords, "the instance outside a call").toBe(true);
	});

	it("narrows to the audience of a presented capability, and refuses a second audience", () => {
		expect(confinedCall(callerAt({ held: [readAction(Access.confidential)], principal: undefined }), { held: READS, audience: CIRCLE })).toMatchObject({
			readScope: { ceiling: Access.confidential, audience: CIRCLE },
		});
		expect(confinedCall(confined, { held: READS }), "a capability over every audience").toMatchObject({ readScope: { audience: CIRCLE } });
		expect(confinedCall(confined, { held: READS, audience: CIRCLE })).toMatchObject({ readScope: { audience: CIRCLE } });
		expect(confinedCall(confined, { held: READS, audience: "https://a.example/actors/other" })).toEqual({
			refused: `the call is confined to ${CIRCLE} and https://a.example/actors/other. A call can read the confidential records of only one audience. Make the call within one of them`,
		});
	});
});

/** The record of a delegation a proof presents. */
const DELEGATION = { label: "Capability", id: "urn:c" };

describe("the record of an outside caller", () => {
	const READ = [readAction(Access.unrestricted)];
	it.each([
		[
			"invokes what its request presented, and holds what its chain allows",
			{ held: ["*"], capabilityAction: ["A:run"], principal: "did:a" },
			{ capabilityAction: ["A:run"], held: ["*"], principal: "did:a" },
		],
		["invokes what it holds where its request doesn't state a narrower action", { held: READ, principal: undefined }, { capabilityAction: READ, held: READ }],
		[
			"rests on the capabilities its proof states, under the delegation its proof presents",
			{ held: READ, principal: "did:a", restsOn: { capabilities: ["urn:c"], controllers: ["did:a"], delegators: [], delegation: DELEGATION, holder: HOLDER_KIND.agent } },
			{ restsOn: { capabilities: ["urn:c"], controllers: ["did:a"], delegators: [], delegation: DELEGATION, holder: HOLDER_KIND.agent }, delegation: DELEGATION },
		],
	])("%s", (_, caller, expected) => {
		expect(callerAt(caller)).toMatchObject({ ...expected, outside: true });
	});

	it("reads at the broadest read it holds, and is refused each read where it doesn't hold one", () => {
		expect(callerAt({ held: READ, principal: undefined }).readScope).toEqual({ ceiling: Access.unrestricted, from: READ });
		expect(() => runInCall(callerAt({ held: [], principal: undefined }), readingAt)).toThrow(WITHOUT_READ_REFUSAL);
	});

	it("doesn't carry the step, the ask or the statement of the code that reached the boundary", () => {
		const reached = inStep({ ask: "ask-1", stated: { scope: undefined }, held: ["*"], callerKind: CALLER_KIND.instance }, { seqPath: "0.1", reportsAt: undefined });
		expect(runInCall(reached, () => callerAt({ held: READ, principal: undefined }))).not.toHaveProperty("step");
	});
});

describe("the record of a step dispatched beneath another", () => {
	const call = callerAt({ held: ["*"], capabilityAction: ["A:run"], principal: "did:a" });
	it.each([
		["holds what the caller holds, as the caller", nestedOf(call), { held: ["*"], principal: "did:a", outside: true }],
		["keeps the read scope in force as the statement's scope", nestedOf(call), { stated: { scope: call.readScope }, readScope: call.readScope }],
		[
			"is inside the step, whose call's first step stays outermost",
			nestedOf(inStep(call, { seqPath: "0.1", reportsAt: undefined }), { seqPath: "0.1.1", reportsAt: undefined }),
			{ step: { seqPath: "0.1.1", reportsAt: undefined, outermost: "0.1" } },
		],
	])("%s", (_, nested, expected) => {
		expect(nested).toMatchObject(expected);
	});

	it("doesn't state a capabilityAction, since a caller didn't name it", () => {
		expect(nestedOf(call)).not.toHaveProperty("capabilityAction");
	});

	it("keeps the agent the call is attributed to, and the call's kind, so the work beneath an agent's call is the agent's", () => {
		const attributed = attributedCall({ ...call, delegation: DELEGATION }, "a-model");
		expect(nestedOf(attributed)).toMatchObject({ delegation: DELEGATION, attributedTo: "a-model", callerKind: CALLER_KIND.agent });
	});

	it("reads at the broadest read a narrower holding allows", () => {
		const narrowed = { ...call, held: [readAction(Access.unrestricted)] };
		expect(nestedOf(narrowed).readScope).toEqual({ ceiling: Access.unrestricted, from: narrowed.held });
	});
});

describe("the gate of a dispatched step", () => {
	const ENSURE = ActionSchema.parse("WayfareStepper:ensure");
	const WAYPOINT = ActionSchema.parse("WayfareStepper:applyWaypoint");
	const entry = (capabilityAction: string[], held: string[]): TCallContext => callerAt({ capabilityAction, held, principal: "did:a" });
	const nested = (held: string[]): TCallContext => nestedOf(entry([ENSURE], held), { seqPath: "0.1", reportsAt: undefined });
	it.each([
		["runs the step a call names under the action it presented", entry([ENSURE], ["*"]), ENSURE, undefined],
		["refuses the step a call names where the presented action doesn't allow it, though the caller holds it", entry([WAYPOINT], ["*"]), ENSURE, ENSURE],
		["runs a nested step under the held action that allows it", nested(["*"]), WAYPOINT, undefined],
		["refuses a nested step the caller's chain doesn't allow, and names the action it lacks", nested([ENSURE]), WAYPOINT, WAYPOINT],
		["refuses a step to a call that doesn't hold an action", undefined, ENSURE, ENSURE],
	])("%s", (_, call, capability, lacked) => {
		expect(mayRun(call, { capability })).toBe(lacked);
	});

	it("refuses a nested step that reads above the caller's read, and names the read", () => {
		expect(mayRun(nested([WAYPOINT, readAction(Access.unrestricted)]), { capability: WAYPOINT, readsAt: Access.confidential })).toBe(readAction(Access.confidential));
	});

	it("refuses what the instance itself holds above public to a caller confined to an audience or to types, whose records the store confines", () => {
		const HELD = readAction(Access.confidential);
		const confined = [{ audience: "https://a.example/actors/circle" }, { reads: ["Note"] }].map((within) => callerAt({ held: [HELD], principal: "did:a", ...within }));
		const whole = callerAt({ held: [HELD], principal: "did:a" });
		for (const call of confined) {
			expect(mayRun(call, { capability: HELD, readsAt: Access.confidential })).toBe(HELD);
			expect(mayRun(call, { capability: HELD, readsAt: Access.confidential, readsRecordsAt: Access.unrestricted }), "the stricter of the two a step states").toBe(HELD);
			expect(mayRun(call, { capability: HELD, readsRecordsAt: Access.confidential })).toBeUndefined();
			expect(mayRun(call, { capability: HELD, readsAt: Access.unrestricted }), "what every reader within its ceiling reads").toBeUndefined();
		}
		expect(mayRun(whole, { capability: HELD, readsAt: Access.confidential })).toBeUndefined();
	});
});

describe("how a call was made", () => {
	const KEY = "did:key:keiko";
	const ROOT = "urn:zcap:root:instance";
	/** A verified chain from the instance's root through `capabilities`: a person's, proven by a passkey's assertion, or a software agent's. */
	const chainOf = (holder: THolderKind, ...capabilities: string[]): TRestsOn => {
		const links = { capabilities: [ROOT, ...capabilities], controllers: [ROOT, ...capabilities].map((capability) => `${capability}#controller`), delegators: [] };
		const delegation = { label: "Capability", id: capabilities.at(-1) ?? ROOT };
		return holder === HOLDER_KIND.agent
			? { ...links, delegation, holder }
			: { ...links, delegation, holder, person: "did:key:zDnaePasskey", provenBy: "urn:webauthn:assertion:keiko", perCall: false };
	};
	const chain = (...capabilities: string[]) => chainOf(HOLDER_KIND.person, ...capabilities);
	const agentChain = (...capabilities: string[]) => chainOf(HOLDER_KIND.agent, ...capabilities);
	const person = writerOf({ root: false, controller: KEY }, () => undefined);
	const ASSUMED = {
		set: { label: EARL_LABEL.assertionSet, id: "set-1" },
		mode: ASSUMING_MODE.inAdditionTo,
		testMode: EARL_MODE.manual,
		members: [],
		maker: { label: PRINCIPAL_LABEL, id: KEY },
		accessLevel: Access.confidential,
		generatedAtTime: "2026-12-07T00:00:00.000Z",
	};
	/** The call `confinedCall` returns, which a test that confines to one audience reads. */
	const confined = (call: TCallContext | undefined): TCallContext => {
		const within = confinedCall(call, { held: READS, audience: "circle" });
		if ("refused" in within) throw new Error(within.refused);
		return within;
	};
	/** Each function that derives a call from the call in force, as the work it runs reads it. */
	const DERIVED: [string, (within: () => Promise<TCallAttribution>) => Promise<TCallAttribution>][] = [
		["nestedOf", (within) => runInCall(nestedOf(inCall(), { seqPath: "0.1", reportsAt: undefined }), within)],
		["runNested", (within) => runNested(within)],
		["runUnrecorded", (within) => runUnrecorded(within)],
		["confinedCall", (within) => runInCall(confined(inCall()), within)],
		["runAuthorizedWith", (within) => runAuthorizedWith(["*"], within)],
		["runInvoked", (within) => runInvoked({ grant: "Note:g1", confirmed: false, actions: [ActionSchema.parse("Issuer:issue")] }, within)],
		["runAssuming", (within) => runAssuming(ASSUMED, [readAction(Access.confidential)], within)],
		["resumingCall", (within) => resumingCall()(within)],
		["runAttributedTo", (within) => runAttributedTo(MODEL, within)],
		["runReadingAt", (within) => runReadingAt(Access.unrestricted, within)],
	];
	/** The attribution of the call the derived call `derive` runs `within`, from the call `call`. */
	const derivedFrom = (call: TCallContext, derive: (within: () => Promise<TCallAttribution>) => Promise<TCallAttribution>) =>
		runInCall(call, () => derive(() => Promise.resolve(callAttribution(inCall()))));

	it("carries the signed request the boundary verified into the call and the work beneath it, and only from the verifying boundary", async () => {
		const signedRequest = { method: "POST", url: "http://space.test/rpc/grant", headers: { host: "space.test" }, body: "{}" };
		const verified = verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: chain("urn:cap:keiko"), signedRequest });
		expect(verified.signedRequest).toEqual(signedRequest);
		expect(await runInCall(verified, () => runNested(() => Promise.resolve(callSignedRequest()))), "a step dispatched beneath the call").toEqual(signedRequest);
		expect(callerAt({ held: ["*"], principal: KEY, signedRequest }).signedRequest, "a boundary that doesn't verify a request").toBeUndefined();
	});

	it("states a request direct, at the request-verification boundary alone, where its verified chain states a person as its holder", () => {
		expect(verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: chain("urn:cap:keiko") }).callerKind, "the root's delegation to a person's key").toBe(CALLER_KIND.direct);
		expect(verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: chain("urn:cap:keiko", "urn:cap:second-device") }).callerKind, "a person's second device").toBe(
			CALLER_KIND.direct,
		);
		expect(verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: agentChain() }).callerKind, "the key's own root, which doesn't state a holder").toBe(CALLER_KIND.agent);
		expect(verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: agentChain("urn:cap:keiko", "urn:cap:turn") }).callerKind, "a turn's key").toBe(CALLER_KIND.agent);
		expect(
			verifiedCallerAt({ held: ["*"], principal: "did:key:instance-a", restsOn: agentChain("urn:cap:keiko", "urn:cap:forwarded") }).callerKind,
			"a call another host forwarded",
		).toBe(CALLER_KIND.agent);
		expect(verifiedCallerAt({ held: ["*"], principal: undefined, restsOn: chain("urn:cap:component") }).callerKind, "a caller that didn't prove a key").toBe(CALLER_KIND.agent);
		expect(verifiedCallerAt({ held: ["*"], principal: KEY }).callerKind, "a key without a chain").toBe(CALLER_KIND.agent);
		expect(callerAt({ held: ["*"], principal: KEY, restsOn: chain("urn:cap:keiko") }).callerKind, "a boundary that doesn't verify a request").toBe(CALLER_KIND.agent);
		expect(
			runAsInstance(() => inCall()?.callerKind),
			"actuality acting as itself",
		).toBe(CALLER_KIND.instance);
	});

	it.each(DERIVED)("never makes an agent's call, the instance's call or a forwarded call manual, and keeps the agent: %s", async (_, derive) => {
		const direct = verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: chain("urn:cap:keiko") });
		const byAgent = await derivedFrom(attributedCall(direct, MODEL), derive);
		expect(byAgent.agent, "the agent stays").toBe(MODEL);
		expect(writesManually(person, byAgent)).toBe(false);
		const byInstance = await runAsInstance(() => runActingFor(KEY, () => derivedFrom(callOfTest(), derive)));
		expect(byInstance.callerKind).not.toBe(CALLER_KIND.direct);
		expect(writesManually(person, byInstance)).toBe(false);
		const forwarded = verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: agentChain("urn:cap:keiko", "urn:cap:forwarded") });
		expect(writesManually(person, await derivedFrom(forwarded, derive)), "a call another host forwarded").toBe(false);
	});

	it("keeps a person's direct call manual through each derived call but the agent's", async () => {
		const direct = verifiedCallerAt({ held: ["*"], principal: KEY, restsOn: chain("urn:cap:keiko") });
		const kept = await Promise.all(DERIVED.map(async ([name, derive]) => [name, writesManually(person, await derivedFrom(direct, derive))] as const));
		expect(Object.fromEntries(kept)).toEqual(Object.fromEntries(DERIVED.map(([name]) => [name, name !== "runAttributedTo"])));
	});

	it("keeps the agent a call states once, and narrows the call to agent", () => {
		const attributed = attributedCall(attributedCall(REQUEST_CALL, MODEL), "did:example:another");
		expect(attributedAgentOf(attributed)).toBe(MODEL);
		expect(attributed.callerKind).toBe(CALLER_KIND.agent);
		expect(attributedAgentOf(nestedOf(attributed))).toBe(MODEL);
		expect(attributedAgentOf(REQUEST_CALL)).toBeUndefined();
		expect(callAttribution(undefined), "actuality's own work outside every call").toEqual({ callerKind: CALLER_KIND.instance, agent: undefined });
	});
});

describe("actuality acting as itself", () => {
	it.each([
		["holds every action without an outside caller", { held: ["*"], callerKind: CALLER_KIND.instance }, true],
		["isn't an outside caller that holds every action", callerAt({ held: ["*"], principal: "did:a" }), false],
		["isn't a statement that holds less than every action", { held: [readAction(Access.unrestricted)], callerKind: CALLER_KIND.instance }, false],
	])("%s", (_, call, itself) => {
		expect(actsAsItself(call)).toBe(itself);
		expect(isOwnWork(call)).toBe(itself);
	});

	it("does its own work outside every call too, and none of its own in a call attributed to an agent, such as a model's turn", () => {
		expect(isOwnWork(undefined)).toBe(true);
		expect(isOwnWork({ held: ["*"], callerKind: CALLER_KIND.agent, attributedTo: "did:example:model" })).toBe(false);
	});

	it("does none of its own work in the call of a granted change request, whose arguments the request's writer stated, nor beneath it", () => {
		const within = runAuthorizedWith(RUN_AUTHORITY, async () =>
			runInvoked({ grant: "Note:g1", actions: [ActionSchema.parse("Issuer:issue")], confirmed: false }, () => [isOwnWork(inCall()), isOwnWork(nestedOf(inCall()))]),
		);
		return expect(within).resolves.toEqual([false, false]);
	});

	it("does none of its own work in text that another party wrote, in a statement, a step beneath it or a tick that it started, and signs no request of it", async () => {
		const own = { held: RUN_AUTHORITY, callerKind: CALLER_KIND.instance };
		for (const call of [undefined, own, nestedOf(own), startedCall(own, [readAction(Access.unrestricted)])]) {
			const within = <T>(read: () => T) => runInCall(call ?? own, () => runAnothersText([readAction(Access.unrestricted)], async () => read()));
			expect(await within(() => [isOwnWork(inCall()), isOwnWork(nestedOf(inCall()))])).toEqual([false, false]);
			await expect(within(requestInCall)).rejects.toMatchObject({ refusal: { error: ANOTHERS_REQUEST_REFUSAL, remedy: { do: REMEDY.call, step: "AuthorityStepper-signingAs" } } });
		}
		expect(runInCall({ ...own, anothersText: true, qualified: { signingAs: "did:b" } }, requestInCall), "a statement around it that names a key").toEqual({ signer: "did:b" });
		expect(runInCall({ ...callerAt({ held: ["*"], principal: "did:a" }), anothersText: true }, requestInCall), "under the caller's own delegation").toEqual({ delegator: "did:a" });
	});

	it("presents its own delegation elsewhere, and an outside caller presents only its own delegation to the instance's key", () => {
		expect(runInCall({ held: ["*"], callerKind: CALLER_KIND.instance }, requestInCall)).toEqual({ signer: undefined });
		const outside = callerAt({ held: ["*"], principal: "did:a" });
		expect(runInCall(outside, requestInCall)).toEqual({ delegator: "did:a" });
		expect(runInCall({ ...outside, qualified: { signingAs: "did:b" } }, requestInCall), "a statement of the caller that names a key").toEqual({ signer: "did:b" });
		expect(runInCall({ held: [readAction(Access.confidential)], callerKind: CALLER_KIND.instance }, requestInCall), "a statement of its own that holds less").toEqual({
			signer: undefined,
		});
		const unsigned = () => runInCall(callerAt({ held: ["*"], principal: undefined }), requestInCall);
		expect(unsigned, "a caller that didn't prove a key").toThrow(
			expect.objectContaining({ refusal: expect.objectContaining({ error: UNSIGNED_OUTSIDE_CALL_REFUSAL, remedy: PROVE_KEY }) }),
		);
	});
});

describe("a model's turn", () => {
	it("sends each request as its agent's act, whoever asked for the turn and whichever key a statement around it named, and names the caller from outside that asked", () => {
		const outside = callerAt({ held: ["*"], principal: "did:a" });
		const asked = (call: TCallContext) => runInCall(attributedCall(call, MODEL), requestInCall);
		expect(asked({ held: ["*"], callerKind: CALLER_KIND.instance })).toEqual({ agent: MODEL, signer: undefined });
		expect(asked(outside)).toEqual({ agent: MODEL, signer: undefined });
		expect(asked({ ...outside, qualified: { signingAs: "did:b" } })).toEqual({ agent: MODEL, signer: "did:b" });
	});
});

describe("the call record", () => {
	it("is held by one store, and a dispatch context doesn't hold authority", () => {
		const source = readFileSync(new URL("./capability-context.ts", import.meta.url), "utf8");
		expect(source.match(/new AsyncLocalStorage/g)).toHaveLength(1);
		expectTypeOf<keyof DispatchContext>().toEqualTypeOf<"registry" | "world" | "steppers">();
	});
});

describe("acting for a principal", () => {
	it("narrows a call to the principal it states, holding what the call holds, and refuses outside a call", () => {
		const held = [readAction(Access.confidential)];
		const acting = runInCall(callerAt({ held, principal: undefined }), () => runActingFor("did:example:sender", () => [actingFor(), inCall()?.held]));
		expect(acting).toEqual([{ root: false, controller: "did:example:sender" }, held]);
		expect(() => runActingFor("did:example:sender", () => undefined)).toThrow(actingOutsideCallRefusal("did:example:sender"));
	});
	it("isn't the principal's direct call, whoever made the call, and the instance's own call stays the instance's", () => {
		const kindOf = () => runActingFor("did:example:sender", () => inCall()?.callerKind);
		expect(runInCall(personCall("did:example:person", [EVERY_ACTION]), kindOf)).toBe(CALLER_KIND.agent);
		expect(runAsInstance(kindOf)).toBe(CALLER_KIND.instance);
	});
	it("names the person a proved key's delegation rests on beside the key, and no person for a software agent's", () => {
		const held = [readAction(Access.confidential)];
		const id = "urn:cap:keiko";
		const links = { capabilities: [id], controllers: [`${id}#controller`], delegators: [], delegation: { label: "Capability", id } };
		const [controller, person] = ["did:example:page", "did:key:zDnaePasskey"];
		const byPerson: TRestsOn = { ...links, holder: HOLDER_KIND.person, person, provenBy: "urn:webauthn:assertion:keiko", perCall: false };
		expect(runInCall(callerAt({ held, principal: controller, restsOn: byPerson }), () => actingFor())).toEqual({ root: false, controller, person });
		expect(runInCall(callerAt({ held, principal: controller, restsOn: { ...links, holder: HOLDER_KIND.agent } }), () => actingFor())).toEqual({ root: false, controller });
	});
	it("attributes a write of actuality's own call that a statement narrows to the instance, without its authority, and an outside call's to no one", async () => {
		const held = [readAction(Access.confidential)];
		const narrowed = await runAuthorizedWith(RUN_AUTHORITY, () => runAuthorizedWith(held, () => Promise.resolve([attributedFor(), actingFor()])));
		expect(narrowed, "a narrowed call doesn't hold the instance's authority").toEqual([{ root: true }, undefined]);
		expect(runInCall(callerAt({ held, principal: undefined }), () => attributedFor())).toBeUndefined();
		expect(runInCall(callerAt({ held, principal: "did:example:caller" }), () => attributedFor())).toEqual({ root: false, controller: "did:example:caller" });
	});
});

describe("the change request a call carries out", () => {
	const INVOKED = { grant: "Note:grant-1", confirmed: false, actions: [ActionSchema.parse("Issuer:issue")] };
	it("is stated by runInvoked alone, and kept by the work beneath the call", async () => {
		expect(await runAuthorizedWith(RUN_AUTHORITY, async () => callInvokedBy())).toBeUndefined();
		expect(runInvoked(INVOKED, () => callInvokedBy())).toEqual(INVOKED);
		expect(runInvoked(INVOKED, () => nestedOf(inCall()).invokedBy)).toEqual(INVOKED);
		expect(() => runInvoked({ ...INVOKED, actions: [ActionSchema.parse("Issuer:notify")], grantedBy: "did:example:owner" } as never, () => undefined)).toThrow();
	});
	it("isn't stated by a boundary's caller or by the instance's own call, whatever the code that reached it carried", () => {
		const outside = runInvoked(INVOKED, () => callerAt({ held: ["*"], principal: "did:example:caller", invokedBy: INVOKED } as never));
		expect(outside.invokedBy).toBeUndefined();
		expect(runInvoked(INVOKED, () => runAsInstance(() => callInvokedBy()))).toBeUndefined();
	});
});

describe("what leaves a call whose statement states a person confirms an action", () => {
	const CONFIRMED = NamedActionSchema.parse("Records:delete");
	const holder = callerAt({ held: [EVERY_ACTION], principal: undefined });
	const PUBLIC_READER = callerAt({ held: [readAction(Access.unrestricted)], principal: undefined });
	const ruled = <T>(within: () => T, call = holder): T => runInCall(call, () => runConfirming([CONFIRMED], within));

	it("holds a call it sends to another instance to that action", () => {
		const sent = ruled(callBounds);
		expect(sent).toEqual({ confirming: [CONFIRMED] });
		expect(confirmingOf(callerAt({ held: [EVERY_ACTION], principal: undefined, ...sent }))).toEqual([CONFIRMED]);
	});

	it("holds to that action what carries its turn, as a page does, where a statement inside the turn states it", () => {
		const inTurn = <T>(within: () => T): T => runInCall(inStep(holder, { seqPath: "0.1", reportsAt: undefined }), () => runInTurn({ agent: TURN_MODEL }, within));
		expect(inTurn(() => runConfirming([CONFIRMED], turnBound))).toMatchObject({ agents: [TURN_MODEL], confirming: [CONFIRMED] });
		expect(inTurn(() => [runConfirming([CONFIRMED], () => undefined), turnBound()]).at(1), "after the statement").not.toHaveProperty("confirming");
	});

	it("holds to that action the call of a page whose turn states it", () => {
		const paged = callerAt({ held: [EVERY_ACTION], principal: undefined, turn: { ...aTurn(Access.confidential), confirming: [CONFIRMED] } });
		expect(confirmingOf(paged)).toEqual([CONFIRMED]);
		expect(runInCall(paged, callBounds)).toEqual({ turn: aTurn(Access.confidential), confirming: [CONFIRMED] });
	});

	it("keeps what the call writes the act of its own turn's model, beside another turn that the step opened", () => {
		const taken = runInCall(inStep(holder, { seqPath: "0.1", reportsAt: undefined }), () => {
			runInTurn({ agent: "example:other" }, () => undefined);
			return runInTurn({ agent: TURN_MODEL }, () => runConfirming([CONFIRMED], () => turnTaken()));
		});
		expect(taken?.agents).toEqual([TURN_MODEL]);
	});

	it("doesn't start a process, whose own calls nobody confirms, unless a person confirmed the call that starts it", () => {
		const start = () => admitSpawn("a process", { executable: "node", host: "127.0.0.1", port: 8080 });
		const refusal = apartRefusal("a process", [CONFIRMED]);
		expect(() => ruled(start)).toThrow(refusal);
		expect(() => ruled(() => runInTurn({ agent: TURN_MODEL }, start), PUBLIC_READER), "in a model's turn that opened there").toThrow(refusal);
		const invoked = (confirmed: boolean) => () => ruled(() => runInvoked({ grant: "Note:g1", confirmed, actions: [CONFIRMED] }, start));
		expect(invoked(false)).toThrow(refusal);
		expect(invoked(true)).not.toThrow();
		expect(() => runInCall(holder, start), "outside the statement").not.toThrow();
	});

	it("doesn't start what is known to reach the action, by its name, a prefix or every action, and starts what reaches others", () => {
		for (const reached of [CONFIRMED, "Records:*", EVERY_ACTION])
			expect(() => ruled(() => admitApart("a delegation", [reached])), reached).toThrow(apartRefusal("a delegation", [CONFIRMED]));
		for (const reached of ["Records:create", readAction(Access.confidential)]) expect(() => ruled(() => admitApart("a delegation", [reached])), reached).not.toThrow();
	});
});

describe("the bearer token a statement states for its HTTP requests", () => {
	const own: TCallContext = { held: ["*"], callerKind: CALLER_KIND.instance };
	it("is held by the calls of the statement, and by no call outside it", () => {
		expect(runInCall(own, () => [runBearing("a-token", callBearer), callBearer()])).toEqual(["a-token", undefined]);
	});
	it("isn't held by a model's turn the statement opens, nor by work the statement starts for later", () => {
		expect(runInCall(own, () => runBearing("a-token", () => runInTurn({ agent: TURN_MODEL }, callBearer)))).toBeUndefined();
		expect(runInCall(own, () => runBearing("a-token", () => startedCall(inCall(), ["*"]).qualified))).toBeUndefined();
	});
});

describe("a later proof of a statement", () => {
	const wrapping =
		(mark: string): TEnclosing =>
		async () =>
		(within) =>
			runInCall({ ...inCall(), ask: [inCall()?.ask, mark].filter(Boolean).join(" in ") } as TCallContext, within);
	const around = { ...callerAt({ held: [EVERY_ACTION], principal: "did:key:zCaller" }), enclosing: [wrapping("outer"), wrapping("inner")] };

	it("is proved inside each statement around it, outermost first, and holds the actions of its own call alone", async () => {
		const later = await runInCall(around, () => laterCall(["Widget:read"]))(async () => inCall());
		expect(later).toMatchObject({ ask: "outer in inner", held: ["Widget:read"], principal: "did:key:zCaller" });
		expect(later?.enclosing, "a proof that it leaves for later too is inside them").toHaveLength(2);
	});

	it("is refused where a statement around it no longer opens", async () => {
		const lapsed: TEnclosing = () => Promise.reject(new Error("the capability lapsed"));
		await expect(runInCall({ ...around, enclosing: [lapsed] }, () => laterCall([]))(async () => inCall())).rejects.toThrow("the capability lapsed");
	});

	it("isn't inside the statements around a model's turn, where the turn leaves it", async () => {
		const turned = await runInCall(around, () => runInTurn({ agent: TURN_MODEL }, () => laterCall([])))(async () => inCall());
		expect(turned?.ask).toBeUndefined();
	});
});
