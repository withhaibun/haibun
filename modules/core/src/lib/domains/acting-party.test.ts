/**
 * The party a call acts as (`actingParty`), which every operation with a private key takes in place of a DID. A caller that names another
 * party is refused, whatever actions it holds, unless the party delegated the action to it, and the delegation is read again at each use.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import type { TWorld } from "../actuality/domains/world.js";
import { actualityClock } from "../actuality/root.js";
import { SessionAuthority } from "../pipelines/session-authority.js";
import { UrakataRegistry } from "../pipelines/urakata.js";
import { getDefaultWorld, personCall } from "../test/lib.js";
import { inTestStep, TEST_LEVELS, WRITER_DEFINITIONS } from "../test/declared-types.js";
import { OUTBOX, OUTBOX_DEFINITION, OutboxRecord } from "../test/engine-fields-conformance.js";
import { FAKE_UNDELEGATED, fakeAgentPrincipal, stubVerifier } from "../test/fake-authority.js";
import { CausedRefusal, PROVE_KEY, requestRemedy } from "../transport/domains/rpc-wire.js";
import { actingParty, agentWithoutPrincipalRefusal, creatorInCall, runSigningAs, stepAction, type TPartySource, type TPartyStated } from "./acting-party.js";
import { ActionSchema, AUTHORITY_CAPABILITIES, EVERY_ACTION } from "./actions.js";
import type { TPartyAction } from "./authority-types.js";
import {
	attributedCall,
	callerAt,
	inCall,
	inStep,
	nestedOf,
	REQUEST_CALL,
	runAsInstance,
	runAnothersText,
	runAuthorizedWith,
	runInCall,
	runInvoked,
	type TCallContext,
} from "./capability-context.js";
import { mapDefinitionsToDomains } from "./domains.js";
import { activeSitePrincipal } from "./host-id.js";
import { PRINCIPAL_LABEL } from "./record-labels.js";
import { causeSaid } from "./refusal.js";
import { REFUSAL_CAUSE } from "./refusal-terms.js";
import { Access, AccessQuery } from "./resources.js";
import { AUTHORITY_KEY } from "./session-authority.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { runWritingAs, runWritingOf, STEPS_WRITE_ISSUE } from "../records/domains/engine-writes.js";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import { referenceTo, WRITE_VERB } from "../records/domains/unit.js";
import { writeProducts } from "../steps/pipelines/product-writes.js";
import { newStoreChain } from "../steps/pipelines/own-layer-store.js";
import { QuadStore } from "../steps/pipelines/quad-store.js";

const [WREN, MALLORY, DELEGATE, MODEL] = ["did:web:wren.test", "did:key:mallory", "did:key:delegate", "model"];
/** The principal of the model, which a delegation to it names. */
const MODEL_KEY = fakeAgentPrincipal(MODEL);
const ISSUE = "Issuer:issue";
const asked: TPartyAction = { did: WREN, action: ISSUE };

const REVOKED = Symbol("a revoked root");
const domains = mapDefinitionsToDomains([...WRITER_DEFINITIONS, OUTBOX_DEFINITION], resolveOrigin);

/** A world with an empty store, whose verifier reads `delegated`, the keys that Wren delegated issuing to, as each is now, and `rooted`, who controls Wren's standing root, or that the root is revoked. */
function worldWhere(delegated: Set<string>, rooted?: string | typeof REVOKED | (() => string | typeof REVOKED | undefined)) {
	const authority = new SessionAuthority(actualityClock());
	authority.registerVerifier(
		stubVerifier({
			verify: () => Promise.resolve({ ok: false, error: "this test doesn't present evidence" }),
			delegatedBy: ({ did, action }, delegates) => {
				if (did !== WREN) return Promise.resolve(FAKE_UNDELEGATED);
				const { delegatingStep, ...unrooted } = FAKE_UNDELEGATED;
				const root = typeof rooted === "function" ? rooted() : rooted;
				const holds = delegates.some((key) => key === root || (action === ISSUE && delegated.has(key)));
				return Promise.resolve(holds || { delegatingStep, ...(root === undefined ? unrooted : root === REVOKED ? {} : { controlledBy: root }) });
			},
		}),
	);
	const store = new QuadStore(newStoreChain(), TEST_LEVELS, () => readDeclarationsOf(domains));
	return { runtime: { keys: { [AUTHORITY_KEY]: authority } }, domains, shared: { getStore: () => store } } as unknown as TWorld & { shared: { getStore(): QuadStore } };
}
const NONE = worldWhere(new Set());
/** Runs `within` as a statement of a feature does: a step in progress, by actuality acting as itself. */
const itself = <T>(within: () => T): T => runAsInstance(() => inTestStep("1", within));
/** This instance's own identity. */
const INSTANCE = activeSitePrincipal(NONE);
/** Runs `within` in a tick of a ticker that needs issuing alone, which `starting` starts, and returns what it returns. */
async function inTickStartedBy<T>(world: TWorld, starting: (start: () => unknown) => unknown, within: () => Promise<T>): Promise<T> {
	const ignored = () => undefined;
	const own = getDefaultWorld();
	const registry = new UrakataRegistry({ ...own, ...world, runtime: { ...own.runtime, ...world.runtime } }, { failed: ignored, recovered: ignored, stopped: ignored });
	const ticked = Promise.withResolvers<T>();
	const id = "signs-later";
	const tick = async () => ticked.resolve(await within());
	starting(() =>
		inTestStep("0", () => registry.register({ id, needs: [ISSUE], targetCollection: [OUTBOX], description: "signs what a step left for later", intervalMs: 1, tick })),
	);
	const returned = await ticked.promise;
	await registry.stop(id);
	return returned;
}
const refusedOf = (made: Promise<unknown>) =>
	made.then(
		() => undefined,
		(err: unknown) => (err instanceof CausedRefusal ? { refused: err.refused, remedy: err.remedy, message: err.message } : { message: String(err) }),
	);

describe("the party a call acts as", () => {
	it("is the principal that the call proved, and any party for actuality acting as itself", async () => {
		expect(await runInCall(personCall(WREN, [ISSUE]), () => actingParty(NONE, asked))).toBe(WREN);
		expect(await itself(() => actingParty(NONE, asked))).toBe(WREN);
	});

	it("is no delegate's where the source states no action: the party itself or this instance in its own act alone", async () => {
		const world = worldWhere(new Set([DELEGATE, MALLORY, MODEL_KEY]));
		const byKey = inStep(callerAt({ held: [EVERY_ACTION], principal: DELEGATE }), { seqPath: "1", reportsAt: undefined, action: ISSUE });
		expect(await runInCall(byKey, () => actingParty(world, { did: WREN, action: stepAction() }))).toBe(WREN);
		const descended = personCall(MALLORY, [EVERY_ACTION]);
		for (const [call, did] of [
			[byKey, WREN],
			[descended, String(descended.restsOn?.controllers[0])],
			[
				attributedCall(
					itself(() => inCall() as TCallContext),
					MODEL,
				),
				WREN,
			],
		] as const)
			expect(await runInCall(call, () => refusedOf(actingParty(world, { did })))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: did } }, remedy: PROVE_KEY });
		expect(await runInCall(personCall(WREN, [ISSUE]), () => actingParty(world, { did: WREN }))).toBe(WREN);
		expect(await itself(() => actingParty(world, { did: WREN }))).toBe(WREN);
		expect(runInCall(personCall(WREN, [ISSUE]), stepAction), "no step in progress").toBeUndefined();
	});

	it("is this instance alone for its own work outside a statement, such as a tick, a hook or a write a request causes", async () => {
		const outsideStatements = [<T>(within: () => T) => within(), runAsInstance, <T>(within: () => T) => runInCall(REQUEST_CALL, () => runAsInstance(within))];
		for (const outside of outsideStatements) {
			expect(await outside(() => actingParty(NONE, { did: INSTANCE, action: ISSUE }))).toBe(INSTANCE);
			expect(await outside(() => refusedOf(actingParty(NONE, asked)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: WREN } }, remedy: requestRemedy(ISSUE) });
		}
	});

	it("is this instance's own identity in the call of a granted change request, for the actions it was granted alone, and no other party without its delegation", async () => {
		const [granted, world] = [{ grant: "Note:g1", actions: [ActionSchema.parse(ISSUE)], confirmed: false }, worldWhere(new Set([DELEGATE]))];
		const beneath = <T>(within: () => T): T => within();
		const starters = [itself, <T>(within: () => T) => runInCall(personCall(DELEGATE, [EVERY_ACTION]), () => inTestStep("1", within))];
		const turn = <T>(within: () => T) => itself(() => runInCall(attributedCall(inCall() as TCallContext, MODEL), within));
		expect(await turn(() => runInvoked(granted, () => actingParty(NONE, { did: INSTANCE, action: ISSUE }))), "a turn that carries the request out").toBe(INSTANCE);
		const opened = itself(() =>
			runInvoked(granted, () => runInCall(attributedCall(inCall() as TCallContext, MODEL), () => refusedOf(actingParty(NONE, { did: INSTANCE, action: ISSUE })))),
		);
		expect(await opened, "a turn that the request opens").toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: INSTANCE } } });
		const narrowed = itself(() => runInvoked(granted, () => runAuthorizedWith(["Issuer:notify"], () => refusedOf(actingParty(NONE, { did: INSTANCE, action: ISSUE })))));
		expect(await narrowed, "a statement within it that holds less").toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: INSTANCE } } });
		for (const starting of starters)
			for (const nested of [beneath, <T>(within: () => T) => inTestStep("1.1", within)]) {
				const acting = <T>(made: () => Promise<T>) => starting(() => runInvoked(granted, () => nested(made)));
				expect(await acting(() => actingParty(NONE, { did: INSTANCE, action: ISSUE }))).toBe(INSTANCE);
				for (const source of [{ did: INSTANCE, action: "Issuer:notify" }, { did: INSTANCE }, asked])
					expect(await acting(() => refusedOf(actingParty(NONE, source)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: source.did } } });
			}
		expect(await runInCall(personCall(DELEGATE, [ISSUE]), () => runInvoked(granted, () => actingParty(world, asked))), "a party that delegated to the caller").toBe(WREN);
	});

	it("is one that a feature's statement names where no root states who controls it, this instance does, or its controller delegated the action to this instance, and no other", async () => {
		const mallorys = worldWhere(new Set(), MALLORY);
		expect(await itself(() => actingParty(worldWhere(new Set(), INSTANCE), asked))).toBe(WREN);
		const refused = await itself(() => refusedOf(actingParty(mallorys, asked)));
		expect(refused).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: WREN }, holder: INSTANCE, acting: { action: ISSUE, controlledBy: MALLORY } },
			remedy: requestRemedy(ISSUE),
		});
		expect(refused?.message, "the delegation to make").toContain(`${MALLORY} can delegate ${ISSUE} over ${WREN} to ${INSTANCE}`);
		expect(refused?.refused && causeSaid(refused.refused), "as a caller at another boundary reads it").toBe(
			`${INSTANCE} doesn't act for ${WREN}, which ${MALLORY} controls. ${MALLORY} can delegate ${ISSUE} over ${WREN} to ${INSTANCE}`,
		);
		expect(await itself(() => refusedOf(actingParty(mallorys, { did: WREN }))), "without an action").toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
		expect(await itself(() => actingParty(worldWhere(new Set([INSTANCE]), MALLORY), asked))).toBe(WREN);
		expect(await runInCall(personCall(WREN, [ISSUE]), () => actingParty(mallorys, asked)), "the party itself").toBe(WREN);
		expect(await runInCall(personCall(MALLORY, [ISSUE]), () => actingParty(mallorys, asked)), "its controller").toBe(WREN);
		const outsider = await runInCall(callerAt({ held: [EVERY_ACTION], principal: DELEGATE }), () => refusedOf(actingParty(mallorys, asked)));
		expect(outsider, "a caller from outside").toEqual(await runInCall(callerAt({ held: [EVERY_ACTION], principal: DELEGATE }), () => refusedOf(actingParty(NONE, asked))));
	});

	it("is nobody but the party itself once the party's root is revoked, a feature's statement neither, whether an action is stated or not", async () => {
		const withdrawn = worldWhere(new Set(), REVOKED);
		for (const source of [asked, { did: WREN }])
			expect(await itself(() => refusedOf(actingParty(withdrawn, source)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: WREN }, holder: INSTANCE } });
		expect(await runInCall(personCall(MALLORY, [ISSUE]), () => refusedOf(actingParty(withdrawn, asked)))).toMatchObject({ refused: { holder: MALLORY } });
		expect(await itself(() => actingParty(withdrawn, { did: INSTANCE })), "this instance's own identity").toBe(INSTANCE);
	});

	it.each<[string, TCallContext]>([
		["a person's key that holds the action", personCall(MALLORY, [ISSUE])],
		["a key that holds every action", callerAt({ held: [EVERY_ACTION], principal: MALLORY })],
	])("isn't a party that %s names", async (_, call) => {
		expect(await runInCall(call, () => refusedOf(actingParty(NONE, asked)))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: PRINCIPAL_LABEL, id: WREN }, holder: MALLORY },
			remedy: requestRemedy(ISSUE),
			message: expect.stringContaining(FAKE_UNDELEGATED.delegatingStep),
		});
	});

	it("isn't one for a caller that proved no key, nor for a statement of a feature that holds less than every action", async () => {
		for (const call of [REQUEST_CALL, callerAt({ held: [EVERY_ACTION], principal: undefined })])
			expect(await runInCall(call, () => refusedOf(actingParty(NONE, asked)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		expect(await itself(() => runAuthorizedWith([ISSUE], () => refusedOf(actingParty(NONE, asked))))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { id: WREN } },
		});
	});

	it("is one that delegated the action to the call's key, or to the person that key's delegation rests on, and to no other action", async () => {
		const world = worldWhere(new Set([DELEGATE]));
		const byKey = callerAt({ held: [ISSUE], principal: DELEGATE });
		const page = personCall("did:key:page", [ISSUE]);
		const byPerson = { ...page, restsOn: page.restsOn && { ...page.restsOn, person: DELEGATE } } as TCallContext;
		for (const call of [byKey, byPerson]) expect(await runInCall(call, () => actingParty(world, asked))).toBe(WREN);
		expect(await runInCall(byKey, () => refusedOf(actingParty(world, { did: WREN, action: "Issuer:revoke" })))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
	});

	it("is the instance for a caller whose own chain descends from the instance's root and allows the action, and not for its other actions", async () => {
		const call = personCall(MALLORY, [ISSUE]);
		const instance = String(call.restsOn?.controllers[0]);
		expect(await runInCall(call, () => actingParty(NONE, { did: instance, action: ISSUE }))).toBe(instance);
		expect(await runInCall(call, () => refusedOf(actingParty(NONE, { did: instance, action: "Issuer:revoke" })))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
		const confined = { ...call, readScope: { ceiling: undefined, audience: "did:web:group.test" } };
		expect(await runInCall(confined, () => refusedOf(actingParty(NONE, { did: instance, action: ISSUE }))), "a chain over one audience").toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld },
		});
	});

	it("is an address this instance serves, such as a group's actor, for a caller whose chain from the instance's root covers the address and allows the action", async () => {
		const [SITE, GROUP] = ["https://wren.test", "https://wren.test/actors/group"];
		const descends = (call: TCallContext): TCallContext => ({ ...call, restsOn: call.restsOn && { ...call.restsOn, controllers: [INSTANCE, MALLORY] } }) as TCallContext;
		const named = (call: TCallContext, did: string, action = ISSUE) =>
			runInCall(inStep(call, { seqPath: "1", reportsAt: undefined, servedAt: [SITE] }), () => refusedOf(actingParty(NONE, { did, action })));
		const holding = descends(personCall(MALLORY, [ISSUE]));
		const confinedTo = (audience: string) => ({ ...holding, readScope: { ceiling: undefined, audience } });
		for (const call of [holding, confinedTo(GROUP)]) expect(await named(call, GROUP)).toBeUndefined();
		const refused = { refused: { cause: REFUSAL_CAUSE.unheld } };
		expect(await named(holding, GROUP, "Issuer:revoke"), "an action the chain doesn't allow").toMatchObject(refused);
		expect(await named(confinedTo(`${SITE}/actors/other`), GROUP), "a chain over another group").toMatchObject(refused);
		expect(await named(holding, "https://elsewhere.test/actors/group"), "an address of another host").toMatchObject(refused);
		expect(await named(personCall(MALLORY, [ISSUE]), GROUP), "a chain from another root").toMatchObject(refused);
		// A turn acts by the delegation to its own key, and not by its asker's.
		expect(await named(attributedCall(holding, MODEL), GROUP), "a turn without a delegation").toMatchObject(refused);
		expect(await named({ ...attributedCall(holding, MODEL), delegation: { label: "Capability", id: "urn:turn" } } as TCallContext, GROUP)).toBeUndefined();
	});

	it("isn't one for a model's turn, in a feature that holds every action or for a caller that acts as the party, unless a delegation names the agent", async () => {
		const turn = (call: TCallContext) => attributedCall(call, MODEL);
		const world = worldWhere(new Set([DELEGATE]));
		const byFeature = itself(() => turn(inCall() as TCallContext));
		for (const call of [byFeature, turn(personCall(WREN, [ISSUE])), turn(callerAt({ held: [ISSUE], principal: DELEGATE }))])
			expect(await runInCall(call, () => refusedOf(actingParty(world, asked)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, holder: MODEL_KEY } });
		expect(await runInCall(byFeature, async () => await actingParty(worldWhere(new Set([MODEL_KEY])), asked))).toBe(WREN);
	});

	it("is one for text that another party wrote, such as a saved line, only under a delegation of the action, whoever runs it", async () => {
		const world = worldWhere(new Set([DELEGATE]));
		const running = (call: TCallContext, party: TPartyAction = asked) => runInCall(call, () => runAnothersText([ISSUE], () => refusedOf(actingParty(world, party))));
		const byFeature = itself(() => inCall() as TCallContext);
		const refused = { refused: { cause: REFUSAL_CAUSE.unheld } };
		expect(await running(byFeature), "a feature").toMatchObject(refused);
		expect(await running(byFeature, { did: INSTANCE, action: ISSUE }), "a feature, as this instance's own identity").toMatchObject(refused);
		expect(await running(callerAt({ held: [ISSUE], principal: WREN })), "the party itself").toMatchObject(refused);
		expect(await running(callerAt({ held: [ISSUE], principal: DELEGATE })), "a key that the party delegated the action to").toBeUndefined();
		const granted = itself(() => runInvoked({ grant: "urn:grant", actions: [ActionSchema.parse(ISSUE)], confirmed: true }, () => inCall() as TCallContext));
		expect(await runInCall(granted, () => refusedOf(actingParty(world, { did: INSTANCE, action: ISSUE }))), "a granted request's own call").toBeUndefined();
		expect(await running(granted, { did: INSTANCE, action: ISSUE }), "a granted request, whose quorum approved the call and not the text").toMatchObject(refused);
	});

	it("is the one that a `signing as` around another's text names, for the requests that the text sends and for nothing else", async () => {
		const world = worldWhere(new Set(), INSTANCE);
		const request = { did: WREN, action: AUTHORITY_CAPABILITIES.signRequest };
		const within = (asks: TPartyAction, call: (call: TCallContext | undefined) => TCallContext = (inner) => inner as TCallContext) =>
			itself(() => runSigningAs(world, request, () => runAnothersText([ISSUE], () => runInCall(call(inCall()), () => refusedOf(actingParty(world, asks))))));
		const refused = { refused: { cause: REFUSAL_CAUSE.unheld } };
		expect(await within(request)).toBeUndefined();
		expect(await within(asked), "another action").toMatchObject(refused);
		expect(await within({ ...request, did: INSTANCE }), "another party").toMatchObject(refused);
		expect(await within(request, (call) => attributedCall(call, MODEL)), "a model's turn that the text opens").toMatchObject(refused);
	});

	it("refuses a party that doesn't exist in the words that refuse one whose key is held", async () => {
		const said = async (did: string) =>
			(await runInCall(personCall(MALLORY, [ISSUE]), () => refusedOf(actingParty(NONE, { did, action: ISSUE }))))?.message.replaceAll(did, "the party");
		expect(await said("did:web:nobody.test")).toBe(await said(WREN));
	});
});

describe("who controls a party that a call creates", () => {
	it("is the principal of the agent the call is attributed to, the person it rests on or the key it proved, and nobody but this instance for its own work", async () => {
		const page = personCall("did:key:page", [ISSUE]);
		const byPerson = { ...page, restsOn: page.restsOn && { ...page.restsOn, person: WREN } } as TCallContext;
		const byKey = callerAt({ held: [ISSUE], principal: DELEGATE });
		const creatorHere = () => creatorInCall(NONE);
		expect(await Promise.all([byKey, byPerson, attributedCall(byPerson, MODEL)].map((call) => runInCall(call, creatorHere)))).toEqual([DELEGATE, WREN, MODEL_KEY]);
		expect(await Promise.all([itself(creatorHere), creatorHere()])).toEqual([undefined, undefined]);
		expect(await runInCall(REQUEST_CALL, () => refusedOf(creatorHere()))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		const unverified = { runtime: { keys: {} } } as unknown as TWorld;
		await expect(
			runInCall(attributedCall(byPerson, MODEL), () => creatorInCall(unverified)),
			"an agent whose principal nothing states",
		).rejects.toThrow(agentWithoutPrincipalRefusal(MODEL));
	});
});

describe("a party read again at each use", () => {
	it("refuses the second of two signatures of one call where the delegation was revoked between them", async () => {
		const delegated = new Set([DELEGATE]);
		const world = worldWhere(delegated);
		await runInCall(callerAt({ held: [ISSUE], principal: DELEGATE }), async () => {
			expect(await actingParty(world, asked)).toBe(WREN);
			delegated.delete(DELEGATE);
			expect(await refusedOf(actingParty(world, asked))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, holder: DELEGATE } });
		});
	});

	it("is the one a nested step and the work a call left for later prove as their own caller, and none for a model's turn in the call", async () => {
		const call = personCall(WREN, [ISSUE]);
		expect(await runInCall(call, () => runInCall(nestedOf(inCall()), () => actingParty(NONE, asked)))).toBe(WREN);
		expect(
			await inTickStartedBy(
				NONE,
				(start) => runInCall(call, start),
				() => actingParty(NONE, asked),
			),
		).toBe(WREN);
		const turn = attributedCall(call, MODEL);
		const refusedToModel = { refused: { cause: REFUSAL_CAUSE.unheld, holder: MODEL_KEY } };
		expect(await runInCall(turn, () => refusedOf(actingParty(NONE, asked)))).toMatchObject(refusedToModel);
		expect(
			await inTickStartedBy(
				NONE,
				(start) => runInCall(turn, start),
				() => refusedOf(actingParty(NONE, asked)),
			),
			"the work that a model's turn left for later",
		).toMatchObject(refusedToModel);
	});

	it("isn't taken from text", () => {
		expectTypeOf<string>().not.toExtend<TPartySource>();
	});
});

describe("the party that a record states, for a signature made after the step that wrote it", () => {
	const stated: TPartyStated = { of: OutboxRecord, id: "message-1", field: "sender" };
	/** A world whose store holds a message that a step wrote as Wren, and the write of one that names `sender`. `roots` is who controls Wren's root as it is now. */
	async function worldHolding(roots: { over?: string | typeof REVOKED } = {}) {
		const world = worldWhere(new Set(), () => roots.over);
		const store = world.shared.getStore();
		const naming = (sender: string) =>
			store.merge({ "@type": OUTBOX, id: stated.id, sender, replyTo: WREN, generatedAtTime: "2026-12-25T00:00:00.000Z", accessLevel: Access.confidential });
		const writtenAs = (did: string) => itself(() => runWritingAs(world, { did }, () => runWritingOf(OUTBOX, () => naming(did))));
		await writtenAs(WREN);
		return { store, world, naming, writtenAs };
	}
	/** Runs `within` in a tick of a ticker that this instance's own feature starts. */
	const inTick = <T>(world: TWorld, within: () => Promise<T>): Promise<T> => inTickStartedBy(world, itself, within);
	const unstated = (id: string) => ({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: OUTBOX, id } } });

	it("is the one the record names, in work that can't act as that party by its DID, as a tick or an unrestricted route is", async () => {
		const { world } = await worldHolding();
		expect(await runInCall(REQUEST_CALL, () => actingParty(world, stated))).toBe(WREN);
		expect(await inTick(world, () => actingParty(world, stated))).toBe(WREN);
		expect(await inTick(world, () => refusedOf(actingParty(world, asked)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
	});

	it("is each that a step's products name, which dispatch writes, in a field, an edge or a field that may name anyone", async () => {
		const world = worldWhere(new Set());
		const HOSTED = "https://site.example/actors/group";
		const step = { contract: { products: "test-outbox", written: WRITE_VERB.create } };
		const products = (id: string, named: Record<string, unknown>) => ({
			id,
			sender: WREN,
			replyTo: WREN,
			generatedAtTime: "2026-12-25T00:00:00.000Z",
			accessLevel: Access.confidential,
			...named,
		});
		const written = (id: string, named: Record<string, unknown>) =>
			itself(() =>
				runInCall(inStep(inCall(), { seqPath: "1", reportsAt: undefined, servedAt: ["https://site.example"] }), () =>
					writeProducts(world, step, "Mailer-queue", products(id, named)),
				),
			);
		await written("message-3", { operator: [WREN, referenceTo(PRINCIPAL_LABEL, WREN)], replyTo: HOSTED });
		expect(await itself(() => world.shared.getStore().readRecord(OutboxRecord, "message-3", AccessQuery.all))).toMatchObject({ sender: WREN, operator: WREN, replyTo: HOSTED });
	});

	it("isn't read from a record the store doesn't hold, whatever a caller states of it, nor from a field any caller writes", async () => {
		const { world } = await worldHolding();
		const shaped = { ...stated, id: "message-2", sender: WREN, record: { id: "message-2", sender: WREN } };
		expect(await inTick(world, () => refusedOf(actingParty(world, shaped)))).toMatchObject(unstated("message-2"));
		for (const source of [
			{ ...stated, field: "replyTo" },
			{ ...stated, of: { ...OutboxRecord, label: "Undeclared" } },
		])
			expect(await inTick(world, () => refusedOf(actingParty(world, source)))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: source.of.label } } });
	});

	it("isn't given to a step of a caller from outside or of a model's turn, whose arguments could choose the record and so the signer", async () => {
		const { world } = await worldHolding();
		for (const call of [
			personCall(MALLORY, [EVERY_ACTION]),
			callerAt({ held: [EVERY_ACTION], principal: undefined }),
			attributedCall(personCall(MALLORY, [EVERY_ACTION]), MODEL),
			attributedCall(
				itself(() => inCall() as TCallContext),
				MODEL,
			),
		])
			expect(await runInCall(call, () => inTestStep("3", () => refusedOf(actingParty(world, stated))))).toMatchObject(unstated(stated.id));
		expect(await itself(() => actingParty(world, stated)), "a feature's step").toBe(WREN);
	});

	it("isn't given to a tick that a caller from outside, an agent or a narrowed statement started, though a feature's own ticker needs as few actions", async () => {
		const { world } = await worldHolding();
		const narrowed = (start: () => unknown) => itself(() => runAuthorizedWith([ISSUE], async () => start()));
		const agents = (start: () => unknown) => itself(() => runInCall(attributedCall(inCall(), MODEL), start));
		for (const starting of [(start: () => unknown) => runInCall(personCall(MALLORY, [ISSUE]), start), narrowed, agents])
			expect(await inTickStartedBy(world, starting, () => refusedOf(actingParty(world, stated)))).toMatchObject(unstated(stated.id));
		expect(await inTick(world, () => runAuthorizedWith([], () => inTestStep("4", () => refusedOf(actingParty(world, stated))))), "narrowed within the tick").toMatchObject(
			unstated(stated.id),
		);
	});

	it("ends at the next signature once the record is removed or names another party", async () => {
		for (const change of ["removed", "changed"] as const) {
			const { store, world, writtenAs } = await worldHolding();
			await inTick(world, async () => {
				expect(await actingParty(world, stated)).toBe(WREN);
				if (change === "removed") {
					await itself(() => runWritingOf(OUTBOX, () => store.remove({ label: OUTBOX, id: stated.id })));
					expect(await refusedOf(actingParty(world, stated))).toMatchObject(unstated(stated.id));
				} else {
					await writtenAs(MALLORY);
					expect(await actingParty(world, stated)).toBe(MALLORY);
				}
			});
		}
	});

	it("is nobody's once the party's root is revoked, though the record was written before, and stays the party's while its root stands", async () => {
		const roots: { over?: string | typeof REVOKED } = {};
		const { world } = await worldHolding(roots);
		const signers: [string, () => Promise<unknown>][] = [
			["a tick", () => inTick(world, () => refusedOf(actingParty(world, stated)))],
			["an unrestricted route", () => runInCall(REQUEST_CALL, () => refusedOf(actingParty(world, stated)))],
			["a feature's step", () => itself(() => refusedOf(actingParty(world, stated)))],
		];
		roots.over = MALLORY;
		for (const [who, signs] of signers) expect(await signs(), `${who}, under a standing root`).toBeUndefined();
		roots.over = REVOKED;
		for (const [who, signs] of signers) expect(await signs(), who).toMatchObject({ ...unstated(stated.id), message: expect.stringContaining("root") });
	});

	it("is written by a step that acts as the party alone: another caller's write of the field is refused", async () => {
		const { world, naming } = await worldHolding();
		await runInCall(personCall(MALLORY, [EVERY_ACTION]), () =>
			inTestStep("2", async () => {
				expect(await refusedOf(naming(MALLORY))).toMatchObject({ refused: { field: "sender", issue: STEPS_WRITE_ISSUE } });
				expect(await refusedOf(actingParty(world, asked))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
			}),
		);
	});
});
