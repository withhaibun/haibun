import { beforeAll, describe, expect, it } from "vitest";
import { AStepper, READING } from "@haibun/core/lib/astepper.js";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { ActionSchema, EVERY_ACTION, NamedActionSchema, readAction, withheldAt } from "@haibun/core/lib/domains/actions.js";
import { aTurn, getDefaultWorld, warmPipeline } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { StepRegistry } from "@haibun/core/lib/step-registry.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import { stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD, actualityFeatureOf, formatRecordName } from "@haibun/core/lib/seq-path.js";
import { Access, LinkRelations, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { callLevelOf, callWriteLevel, requestCallIn, runInCall, type TEnvelopeLevels } from "@haibun/core/lib/domains/capability-context.js";
import type { TCallTurn, TTurn } from "@haibun/core/lib/domains/turn.js";
import type { TRestsOn } from "@haibun/core/lib/domains/authority-types.js";
import { boundaryCaller, NOT_RUN, returnedCall, thrownRefusal, type TCaller } from "./dispatch-call.js";
import * as z from "zod";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { quotedReason } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { lacksActionCallRefused, PROVE_KEY, RefusedCall, type TRpcRequest } from "@haibun/core/lib/rpc-wire.js";
import { lacksActionSaid } from "@haibun/core/lib/domains/refusal.js";
import { revokedReason } from "@haibun/core/lib/pipelines/session-authority.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { HOLDER_KIND } from "@haibun/core/lib/domains/caveats.js";

import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

const RELAY = "Relay:run";
const GUARDED = "Relay:guarded";

/** A step that proves the statement it states as a node of its own proof, and the guarded step that statement names. */
class RelayStepper extends AStepper {
	description = "A step whose statement's node requires an action the step itself doesn't require.";
	steps = declareSteps({
		relay: {
			description: TEST_STEP,
			gwta: "relay {what: statement}",
			capability: RELAY,
			// It acts on actuality, so dispatch records the call and its nested steps.
			contract: { products: { of: "what" }, actionType: OUTSIDE_ACTION.control },
			reading: READING.within,
			context: () => Promise.resolve(<T>(run: () => Promise<T>) => run()),
		},
		guarded: { description: TEST_STEP, gwta: "guarded", capability: GUARDED, action: () => Promise.resolve(OK) },
		returnsUnstated: {
			description: TEST_STEP,
			gwta: "return a value of no stated level",
			capability: RELAY,
			contract: { products: { said: DOMAIN_TEXT }, actionType: OUTSIDE_ACTION.control },
			action: () => actionOKWithProducts(UNSTATED),
		},
		notesItsWriteLevel: { description: TEST_STEP, gwta: "note the write level", capability: RELAY, action: () => (WRITTEN_AT.push(callWriteLevel()), Promise.resolve(OK)) },
		notesItsDerivedLevel: {
			description: TEST_STEP,
			gwta: "note the derived level",
			capability: RELAY,
			action: () => (WRITTEN_AT.push(callLevelOf(PUBLISHED)), Promise.resolve(OK)),
		},
	});
}

/** What a step that acts returns without a stated level, so its value is one at confidential. */
const UNSTATED = { said: "a value nobody stated a level for" };

/** A type whose records are unrestricted, and the record of it that a step which acts returns. */
const LEAFLET = "leaflet";
const LEAFLET_READ = { id: "a", accessLevel: Access.unrestricted };
const leaflet = declareDomain({
	selectors: [LEAFLET],
	schema: z.object({ id: z.string(), accessLevel: z.literal(Access.unrestricted) }),
	description: "A leaflet",
	topology: {
		persistedAs: LEAFLET,
		identity: MADE_HERE,
		id: "id",
		noun: { one: "leaflet", many: "leaflets" },
		accessLevel: Access.unrestricted,
		properties: { id: LinkRelations.IDENTIFIER.rel, accessLevel: LinkRelations.ACCESS_LEVEL.rel },
	},
});

/** A step that acts and returns an unrestricted record. */
class LeafletStepper extends AStepper {
	description = "A step whose value states its own level.";
	cycles = { getConcerns: () => ({ domains: [leaflet] }) };
	steps = declareSteps({
		returnsLeaflet: {
			description: TEST_STEP,
			gwta: "return an unrestricted record",
			capability: RELAY,
			contract: { products: LEAFLET, actionType: OUTSIDE_ACTION.control },
			action: () => actionOKWithProducts(LEAFLET_READ),
		},
	});
}

/** The levels of a type that declares more than one. */
const PUBLISHED = { type: "Published", levels: [Access.disclosed, Access.unrestricted] };
/** The level each call of a noting step read. */
const WRITTEN_AT: Array<string | undefined> = [];

const CALLER = "did:example:caller";
const ROOT_KEY = "did:example:root";
const REVOKED = "urn:cap:revoked";
/** The request whose proof covers what a call states of its turn. */
const signedRequest = { method: "POST", url: "http://space.test/rpc/RelayStepper-relay", headers: { host: "space.test" }, body: "{}" };
/** Returns a branded caller from boundaryCaller for dispatch tests, whose signed request states `turn` where it is given. */
const callerOf = (allowedAction: string[], held: string[], restsOn?: TRestsOn, turn?: TCallTurn, confirming?: TRpcRequest["confirming"]): TCaller => {
	const caller = boundaryCaller({ delegateOf: () => CALLER }, { allowedAction, held, principal: CALLER, restsOn, ...(turn === undefined ? {} : { signedRequest }) }, undefined, {
		turn,
		confirming,
	});
	if ("refused" in caller) throw new Error(caller.refused);
	return caller;
};
/** The chain a caller's proof rests on, whose delegation is `id`. */
const chainOf = (id: string): TRestsOn => ({
	capabilities: ["urn:cap:root", id],
	controllers: [ROOT_KEY, `${id}#controller`],
	delegators: [{ key: ROOT_KEY, allowedAction: [ActionSchema.parse(EVERY_ACTION)] }],
	delegation: { label: "Capability", id },
	holder: HOLDER_KIND.agent,
});

/** Calls `relay guarded` as an outside caller that presented `presented`, holds `held` and rests on `restsOn`, through the
 *  dispatch a transport uses, under an authority whose records hold `REVOKED` revoked. Returns the result and a read of a field
 *  of the record of the step at a path under the call's. */
async function relayed(presented: string[], held: string[], restsOn?: TRestsOn, confirming?: TRpcRequest["confirming"]) {
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	const authority = new SessionAuthority(actualityClock());
	authority.registerVerifier(
		stubVerifier({ verify: async () => ({ ok: true, allowedAction: [EVERY_ACTION] }), revokedIn: async (ids) => (ids.includes(REVOKED) ? `${REVOKED} was revoked` : undefined) }),
	);
	world.runtime.keys = { ...world.runtime.keys, [AUTHORITY_KEY]: authority };
	const stepper = new RelayStepper();
	const steppers = [stepper];
	await stepper.setWorld(world, steppers);
	const within = { registry: new StepRegistry(steppers, world), world, steppers };
	const caller = callerOf(presented, held, restsOn, undefined, confirming);
	const result = await returnedCall(within, caller, { method: "RelayStepper-relay", params: { what: "guarded" }, asks: undefined, under: undefined }, {});
	if ("refused" in result) return { result };
	const { seqPath } = result.featureStep;
	const fieldOf = (under: number[], field: string) =>
		world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [...seqPath, ...under] }), field, SEQ_PATH_LABEL);
	return { result, fieldOf };
}

/** A call that was refused, with what its refusal says. */
const refusedSaying = (said: string) => ({ refused: { error: expect.stringContaining(said) } });

beforeAll(warmPipeline);

describe("a call's nested steps", () => {
	it("invoke from what the caller holds, so a statement's node runs under the held action that allows it", async () => {
		expect((await relayed([RELAY], ["*"])).result).not.toHaveProperty("refused");
	});

	it("are refused where the caller holds only the action it presented, and the refusal names the action it lacks", async () => {
		expect((await relayed([RELAY], [RELAY])).result).toMatchObject({ refused: { refused: { cause: REFUSAL_CAUSE.lacksAction, action: GUARDED } } });
	});

	it("aren't reached where the action the call presented doesn't allow the step the call names", async () => {
		expect((await relayed([GUARDED], ["*"])).result).toMatchObject(refusedSaying(`RelayStepper-relay: ${lacksActionSaid(RELAY)}`));
	});

	it("are held to the actions that the call's envelope states a person confirms", async () => {
		const confirming = [NamedActionSchema.parse(GUARDED)];
		expect((await relayed([RELAY], ["*"], undefined, confirming)).result).toHaveProperty("refused");
	});

	it("are held to the actions that a person confirms where the turn of the page that sends the request states them", async () => {
		const confirming = [NamedActionSchema.parse(GUARDED)];
		const paged = (turn: TTurn) => runInCall(requestCallIn(turn), () => relayed([RELAY], ["*"]));
		expect((await paged({ ...aTurn(Access.unrestricted), confirming })).result).toHaveProperty("refused");
		expect((await paged(aTurn(Access.unrestricted))).result).not.toHaveProperty("refused");
	});

	it("are refused once the chain the call rests on was revoked, as its revocation records state at the nested step", async () => {
		expect((await relayed([RELAY], ["*"], chainOf("urn:cap:held"))).result, "a chain that holds").not.toHaveProperty("refused");
		expect((await relayed([RELAY], ["*"], chainOf(REVOKED))).result).toMatchObject(refusedSaying(`RelayStepper-guarded: ${revokedReason(REVOKED)}`));
	});

	it("state the held action that allowed them, the principal and the delegation, and not a capabilityAction, which the call's own step states", async () => {
		const { fieldOf } = await relayed([RELAY], ["*"], chainOf("urn:cap:held"));
		if (fieldOf === undefined) throw new Error("the call was refused before it ran");
		expect(await fieldOf([], SEQ_PATH_FIELD.capabilityAction), "the step the call named").toBe(RELAY);
		expect(await fieldOf([], SEQ_PATH_FIELD.allowedAction)).toBe("*");
		expect(await fieldOf([1], SEQ_PATH_FIELD.capabilityAction), "a nested step").toBeUndefined();
		expect(await fieldOf([1], SEQ_PATH_FIELD.allowedAction)).toBe("*");
		expect(await fieldOf([1], LinkRelations.PERFORMED_BY.rel)).toBe(CALLER);
		expect(await fieldOf([1], SEQ_PATH_EDGE.delegation), "an edge to the record of the delegation").toBe("urn:cap:held");
	});
});

describe("the key a refused call's caller requests an action from", () => {
	it("is in the response to the caller and not in the record of the refused call, which others read", async () => {
		const world = getDefaultWorld();
		const stepper = new RelayStepper();
		const steppers = [stepper];
		await stepper.setWorld(world, steppers);
		const within = { registry: new StepRegistry(steppers, world), world, steppers };
		const caller = callerOf([GUARDED], [GUARDED], chainOf("urn:cap:held"));
		const returned = await returnedCall(within, caller, { method: "RelayStepper-relay", params: { what: "guarded" }, asks: undefined, under: undefined }, {});
		if (!("refused" in returned)) throw new Error("the call wasn't refused");
		const { refused } = returned;
		expect(refused).toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action: RELAY }, delegator: ROOT_KEY, step: expect.any(String) });
		const written = await world.shared.getStore().query({ subject: String(refused.step), namedGraph: SEQ_PATH_LABEL });
		expect(
			written.map(({ predicate }) => predicate),
			"the record of the refused call",
		).toContain(SEQ_PATH_FIELD.id);
		expect(JSON.stringify(written)).not.toContain(ROOT_KEY);
	});

	it("isn't relayed from another host's refusal, since that host names a key of this instance's own delegation there", () => {
		const elsewhere = lacksActionCallRefused("Pool-drain", GUARDED, "did:example:this-instances-delegator");
		const relayed = thrownRefusal("RelayStepper-relay", new RefusedCall(elsewhere), NOT_RUN);
		expect(relayed).toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action: GUARDED } });
		expect(JSON.stringify(relayed)).not.toContain("this-instances-delegator");
	});
});

describe("what a call is returned as it leaves dispatch", () => {
	const [UNSTATED_STEP, LEAFLET_STEP] = ["RelayStepper-returnsUnstated", "LeafletStepper-returnsLeaflet"] as const;
	const returnedTo = async (held: string[], method: typeof UNSTATED_STEP | typeof LEAFLET_STEP, answered = false) => {
		const world = getDefaultWorld();
		world.runtime.backgrounds = [];
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([leaflet], resolveOrigin) };
		const steppers = [new RelayStepper(), new LeafletStepper()];
		for (const stepper of steppers) await stepper.setWorld(world, steppers);
		const within = { registry: new StepRegistry(steppers, world), world, steppers };
		const returned = await returnedCall(within, callerOf([RELAY], held), { method, params: {}, asks: undefined, under: undefined, answered }, {});
		const record = "refused" in returned ? returned.refused.step : formatRecordName({ actuality: actualityFeatureOf(world.tag), path: returned.featureStep.seqPath });
		return { returned, recordedAt: await world.shared.getStore().get(String(record), LinkRelations.ACCESS_LEVEL.rel, SEQ_PATH_LABEL) };
	};
	/** The reads of a caller that isn't returned a confidential value beside its action: unrestricted records, or none. */
	const NARROWER = [[readAction(Access.unrestricted)], []];

	it.each([false, true])(
		"is the step's products for a caller that reads their level, and the refusal of the read it lacks for one that reads less or holds no read, where it reads what the step changed: %s",
		async (answered) => {
			expect((await returnedTo([RELAY, readAction(Access.confidential)], UNSTATED_STEP, answered)).returned).toMatchObject({ products: UNSTATED });
			const { refused, remedy } = withheldAt(Access.confidential);
			for (const reads of NARROWER) {
				const { returned } = await returnedTo([RELAY, ...reads], UNSTATED_STEP, answered);
				expect(returned, reads.join()).toMatchObject({ refused: { refused, remedy, verdict: VERDICT.proved } });
				expect(JSON.stringify(returned)).not.toContain(UNSTATED.said);
			}
		},
	);

	it("is an unrestricted value for each caller, whichever read it holds", async () => {
		for (const reads of NARROWER) expect((await returnedTo([RELAY, ...reads], LEAFLET_STEP)).returned, reads.join()).toMatchObject({ products: LEAFLET_READ });
	});

	it("leaves the step of a caller without a read recorded at confidential", async () => {
		for (const method of [UNSTATED_STEP, LEAFLET_STEP] as const) expect((await returnedTo([RELAY], method)).recordedAt, method).toBe(Access.confidential);
	});
});

describe("a call that doesn't prove a key", () => {
	it("is refused alike for a registered step and an unregistered method, without a record of either", async () => {
		const world = getDefaultWorld();
		const stepper = new RelayStepper();
		await stepper.setWorld(world, [stepper]);
		const within = { registry: new StepRegistry([stepper], world), world, steppers: [stepper] };
		const unproven = boundaryCaller({ delegateOf: () => undefined }, { allowedAction: [], held: [], principal: undefined, restsOn: undefined });
		if ("refused" in unproven) throw new Error(unproven.refused);
		const refusedOf = (method: string) => returnedCall(within, unproven, { method, params: {}, asks: undefined, under: undefined }, {});
		const registered = await refusedOf("RelayStepper-guarded");
		const unregistered = await refusedOf("RelayStepper-absent");
		const proofLacked = { refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY };
		expect(registered).toMatchObject({ refused: proofLacked });
		expect(unregistered).toMatchObject({ refused: proofLacked });
	});
});

describe("a call's write level", () => {
	/** The levels a noting step reads, as `method`, in a call of `caller` whose envelope states each of `envelopes`. */
	const notedBy = async (method: string, caller: TCaller, envelopes: TEnvelopeLevels[]) => {
		const world = getDefaultWorld();
		world.runtime.backgrounds = [];
		const stepper = new RelayStepper();
		await stepper.setWorld(world, [stepper]);
		const within = { registry: new StepRegistry([stepper], world), world, steppers: [stepper] };
		WRITTEN_AT.length = 0;
		for (const levels of envelopes) {
			const returned = await returnedCall(within, caller, { method: `RelayStepper-${method}`, params: {}, asks: undefined, under: undefined }, levels);
			if ("refused" in returned) throw new Error(returned.refused.error);
		}
		return [...WRITTEN_AT];
	};

	it("is the level its envelope states to write at, and not the level its arguments were read at, which limits what the call derives", async () => {
		const noted = await notedBy("notesItsWriteLevel", callerOf([RELAY], ["*"]), [{ writingAt: Access.disclosed }, { argumentsAt: Access.disclosed }, {}]);
		expect(noted).toEqual([Access.disclosed, undefined, undefined]);
	});

	it("is refused where a caller without a read derives a record from arguments more confidential than its type, with a reason that states the arguments' level alone, unless its envelope states a level", async () => {
		const writesOnly = callerOf([RELAY], [RELAY]);
		await expect(notedBy("notesItsDerivedLevel", writesOnly, [{ argumentsAt: Access.confidential }])).rejects.toThrow(quotedReason(Access.confidential));
		expect(await notedBy("notesItsDerivedLevel", writesOnly, [{ argumentsAt: Access.confidential, writingAt: Access.unrestricted }, {}])).toEqual([
			Access.unrestricted,
			Access.unrestricted,
		]);
	});

	it("is no wider than its arguments where a turn that reads less makes the call, unless its envelope states a level", async () => {
		const inPublicTurn = callerOf([RELAY], ["*"], undefined, aTurn(Access.unrestricted));
		const readingAt = Access.unrestricted;
		const envelopes = [{ readingAt }, { readingAt, argumentsAt: Access.disclosed }, { readingAt, argumentsAt: Access.confidential, writingAt: Access.unrestricted }];
		expect(await notedBy("notesItsDerivedLevel", inPublicTurn, envelopes), "arguments read at disclosed are read by every reader").toEqual([
			Access.unrestricted,
			Access.unrestricted,
			Access.unrestricted,
		]);
	});
});

describe("TCaller boundary brand", () => {
	it("refuses a plain object literal outside boundaryCaller at compile time", () => {
		// @ts-expect-error a plain object literal isn't a branded TCaller
		const forged: TCaller = { capabilityAction: [], held: [], principal: CALLER, restsOn: undefined, delegate: CALLER };
		expect(forged.principal).toBe(CALLER);
	});
});
