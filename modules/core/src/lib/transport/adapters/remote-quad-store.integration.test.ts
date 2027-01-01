import { MADE_HERE } from "../../domains/record-identity.js";
import { ACTION_BEGIN, callAgain, callFailed } from "../domains/rpc-wire.js";
import { hostHandshake } from "../../test/rpc-answer.js";
import { describe, expect, it } from "vitest";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { equalTo, readUpTo, recordOf } from "../../records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { storeDeclaring } from "../../test/declared-types.js";
import { handleStoreCall, isStoreMethod } from "../../domains/store-protocol.js";
import { RemoteQuadStore } from "./remote-quad-store.js";
import { siteNotConnectedRefusal } from "./rpc-client.js";
import { FakeInvoker } from "../../test/fake-authority.js";
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles } from "../../steps/domains/stepper.js";
import { Access, GeneratedAtTimeTextSchema, LinkRelations, openWorld, AccessQuery, PersistedVertexSchema } from "../../domains/resources.js";
import { recordTime } from "../../actuality/domains/record-time.js";
import { ASSUMED_CHECK, CHECK_NAMESPACE, field } from "../../steps/domains/contract.js";
import { actionOK } from "../../domains/util.js";
import { aTurn, passWithDefaults, TURN_MODEL } from "../../test/lib.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains, TEST_LEVELS, testServedWrite, testStepRecord, WRITER_DEFINITIONS } from "../../test/declared-types.js";
import { noteDomainDefinition } from "../../domains/note-domain.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { SOFTWARE_AGENT_KIND } from "../../domains/principal-record.js";
import { BODY_LABEL, NOTE_LABEL, PRINCIPAL_LABEL, SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { TEST_STEP } from "../../test/test-step.js";
import { getSteppers } from "../../adapters/workspace-lib.js";
import { LOGIC_STEPPER } from "../../domains/protocol.js";
import { callerAt, runInCall, runInTurn, runWritingIn } from "../../domains/capability-context.js";
import { EVERY_ACTION, readAction } from "../../domains/actions.js";
import { ChangedSinceRead, referenceTo, WRITE_VERB, WriteOutsideContract, type TUnitWrite } from "../../records/domains/unit.js";
import type { TStepWrites } from "../../steps/domains/contract.js";
import { declareSteps } from "../../steps/domains/stepper.js";
import { unreadReferenceRefused } from "../../steps/domains/quad-types.js";
import { declareDomain } from "../../domains/declared-at.js";
import { recordIri } from "../../records/derivations/record-iri.js";

const sign = new FakeInvoker("satellite").signer;
const WIDGETS = { Widget: { filters: ["id"] } };
/** A Widget's stored type, whose every record has a name, which the store doesn't require. */
const WIDGET = {
	...openWorld(z.object({ id: z.string(), generatedAtTime: GeneratedAtTimeTextSchema, name: z.string(), colour: z.string().optional() }), ["name"]),
	topology: {
		persistedAs: "Widget",
		identity: MADE_HERE,
		accessLevel: Access.confidential,
		id: "id",
		properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, name: LinkRelations.NAME.rel, colour: LinkRelations.TAG.rel },
	},
};
const WIDGET_ONE = { "@id": recordIri("Widget", "w-1"), "@type": "Widget", id: "w-1", name: "One", accessLevel: Access.confidential };

/** The caller a serving instance's boundary verified: in this test, one that holds every action. */
const SERVED_CALLER = callerAt({ held: [EVERY_ACTION], principal: undefined });

/** A canned serving instance: a real in-memory QuadStore behind the real protocol handler, plus the handshake. */
function servingPeer(store: QuadStore) {
	const calls: Array<{ method: string; params: Record<string, unknown>; invoked?: string; turn?: unknown }> = [];
	const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const body = JSON.parse(String(init?.body)) as { method: string; params: Record<string, unknown>; turn?: unknown };
		const headers = init?.headers as Record<string, string>;
		calls.push({ method: body.method, params: body.params, invoked: headers["capability-invocation"]?.match(/action="([^"]+)"/)?.[1], turn: body.turn });
		const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });
		if (body.method === ACTION_BEGIN) return json(hostHandshake(7, "did:site:main"));
		if (!isStoreMethod(body.method)) return json(callFailed(body.method, "unexpected", callAgain(body.method)), 422);
		try {
			// A serving instance runs each store call as the caller its boundary verified, outside the client's call and step.
			return json(await runInCall(SERVED_CALLER, () => handleStoreCall(store, body.method, body.params, testServedWrite)));
		} catch (err) {
			return json(callFailed(body.method, String(err), callAgain(body.method)), 422);
		}
	};
	return { calls, fetchImpl: fetchImpl as typeof fetch };
}

/** Returns the store that a peer at `fetchImpl` serves widgets from. */
const mounting = (fetchImpl: typeof fetch): RemoteQuadStore =>
	new RemoteQuadStore({ url: "http://main:1", sign, graphs: ["Widget"], fetchImpl, requiredReferences: storeDeclaring(WIDGETS).requiredReferences });

describe("RemoteQuadStore", () => {
	it("handshakes the serving site, signs every store call for the action its method takes, and round-trips individuals", async () => {
		const backing = storeDeclaring(WIDGETS);
		const peer = servingPeer(backing);
		const remote = mounting(peer.fetchImpl);
		expect(() => remote.site).toThrow(siteNotConnectedRefusal("http://main:1"));
		expect(await remote.connect()).toBe("did:site:main");
		expect(await remote.merge({ "@type": "Widget", id: "w-1", name: "One", accessLevel: Access.confidential })).toBe("w-1");
		expect(await recordOf(remote, "Widget", "w-1", AccessQuery.all)).toEqual(WIDGET_ONE);
		expect(await recordOf(backing, "Widget", "w-1", AccessQuery.all)).toEqual(WIDGET_ONE);
		expect(peer.calls.map((c) => [c.method, c.invoked])).toEqual([
			[ACTION_BEGIN, undefined],
			["store.merge", "store.write"],
			["store.readRecords", "store.read"],
		]);
	});

	it("routes through QuadStore registration: a satellite write lands in the serving store, reads come back", async () => {
		const backing = storeDeclaring(WIDGETS);
		const peer = servingPeer(backing);
		const remote = mounting(peer.fetchImpl);
		await remote.connect();
		const satellite = new QuadStore(newStoreChain());
		await satellite.registerStore(remote, ["Widget"]);
		await satellite.merge({ "@type": "Widget", id: "w-9", name: "Nine", accessLevel: Access.confidential });
		const nine = { "@id": recordIri("Widget", "w-9"), "@type": "Widget", id: "w-9", name: "Nine", accessLevel: Access.confidential };
		expect(await recordOf(backing, "Widget", "w-9", AccessQuery.all)).toEqual(nine);
		expect(await readUpTo(satellite, { accessLevel: AccessQuery.all, label: "Widget", filters: equalTo({ id: "w-9" }) }, MAX_PAGE_ROWS)).toEqual([nine]);
	});

	it("states no writer of a record it moves to a served store, which names the caller's work there, and keeps a record whose key reads the step that wrote it", async () => {
		const definitions = [noteDomainDefinition, bodyDomainDefinition, ...WRITER_DEFINITIONS];
		const [serving, satellite] = [storeOfDomains(definitions, OPEN_TEST_LEVELS), storeOfDomains(definitions, OPEN_TEST_LEVELS)];
		const remote = new RemoteQuadStore({
			url: "http://main:1",
			sign,
			graphs: [PRINCIPAL_LABEL],
			fetchImpl: servingPeer(serving).fetchImpl,
			requiredReferences: serving.requiredReferences,
		});
		await remote.connect();
		const stated = { accessLevel: Access.unrestricted, generatedAtTime: "2026-12-24T00:00:00.000Z" };
		const writerOf = async (store: QuadStore, label: string, id: string) => (await recordOf(store, label, id, AccessQuery.all))?.[LinkRelations.WAS_GENERATED_BY.rel];
		const agent = { "@type": PRINCIPAL_LABEL, id: "did:example:a", name: "a", controller: "did:example:a", kind: SOFTWARE_AGENT_KIND, ...stated };
		await inTestStep("0.1", () => satellite.create(agent));
		const note = await inTestStep("0.1", () => satellite.create({ "@type": NOTE_LABEL, author: agent.id, body: "Rye is a cereal.", ...stated }));
		await inTestStep("0.2", () => satellite.registerStore(remote, [PRINCIPAL_LABEL]));
		expect(await writerOf(serving, PRINCIPAL_LABEL, agent.id)).toEqual([referenceTo(SEQ_PATH_LABEL, testStepRecord("0.9"))]);
		await expect(
			inTestStep("0.2", () => satellite.registerStore(remote, [NOTE_LABEL, BODY_LABEL, SEQ_PATH_LABEL])),
			"a Note's id is derived from the step that wrote it",
		).rejects.toThrow();
		expect(await writerOf(satellite, NOTE_LABEL, note), "the Note stays here, with its writer").toEqual([referenceTo(SEQ_PATH_LABEL, testStepRecord("0.1"))]);
	});

	it("refuses a typed record that the serving store served without a reference its schema requires", async () => {
		const schema = PersistedVertexSchema.extend({ id: z.string(), partOf: z.string() });
		const label = "Part";
		const types = { [label]: { schema, relations: { partOf: ["Widget"] } } };
		const served = (record: Record<string, unknown>) => {
			const page = { vertices: [{ "@type": label, id: "p-1", accessLevel: Access.unrestricted, ...record }], total: 1, saturated: false, order: [] };
			const fetchImpl = ((_input: RequestInfo | URL, init?: RequestInit) => {
				const { method } = JSON.parse(String(init?.body)) as { method: string };
				const answer = method === ACTION_BEGIN ? hostHandshake(7, "did:site:main") : { result: page };
				return Promise.resolve(new Response(JSON.stringify(answer), { headers: { "Content-Type": "application/json" } }));
			}) as typeof fetch;
			return new RemoteQuadStore({ url: "http://main:1", sign, graphs: [label], fetchImpl, requiredReferences: storeDeclaring(types).requiredReferences });
		};
		const read = async (record: Record<string, unknown>) => {
			const remote = served(record);
			await remote.connect();
			return await remote.readRecord({ label, schema }, "p-1", AccessQuery.all);
		};
		expect(await read({ partOf: "w-1" })).toMatchObject({ id: "p-1", partOf: "w-1" });
		await expect(read({}), "the caller doesn't read the record that partOf names").rejects.toThrow(unreadReferenceRefused({ label, id: "p-1" }, "partOf").message);
	});

	it("stays mount-scoped: all() covers only the mounted graphs and clustered reads intersect the type filter", async () => {
		const backing = new QuadStore(newStoreChain());
		await backing.merge({ "@type": "Widget", "@id": "w-1", name: "One", accessLevel: Access.confidential });
		await backing.merge({ "@type": "Elsewhere", "@id": "p-1", name: "Confidential", accessLevel: Access.confidential });
		const peer = servingPeer(backing);
		const remote = mounting(peer.fetchImpl);
		await remote.connect();
		expect([...new Set((await remote.all()).map((q) => q.namedGraph))]).toEqual(["Widget"]);
		const clustered = await remote.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, records: "drawn" });
		expect(clustered.clusters.map((c) => c.type)).toEqual(["Widget"]);
		expect(await remote.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.confidential, types: ["Elsewhere"], records: "drawn" })).toEqual({ quads: [], clusters: [] });
	});

	it("states on a write the turn that the step in progress opened before it, and none on a write before the turn or on a read", async () => {
		const peer = servingPeer(storeDeclaring(WIDGETS));
		const remote = mounting(peer.fetchImpl);
		const written = (id: string) => remote.merge({ "@type": "Widget", id, name: "One", accessLevel: Access.confidential });
		await runInCall(callerAt({ held: [readAction(Access.confidential)], principal: undefined }), () =>
			inTestStep("0.1", async () => {
				await written("before");
				await runInTurn({ agent: TURN_MODEL }, () => Promise.resolve());
				await written("after");
				await recordOf(remote, "Widget", "after", AccessQuery.all);
			}),
		);
		expect(peer.calls.filter(({ method }) => isStoreMethod(method)).map(({ turn }) => turn)).toEqual([undefined, aTurn(Access.confidential), undefined]);
	});

	it("surfaces a serving-side refusal as an error, never a silent empty result", async () => {
		const denyingFetch = ((_input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
			const body = JSON.parse(String(init?.body)) as { method: string };
			const json = (v: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } }));
			if (body.method === ACTION_BEGIN) return json(hostHandshake(7, "did:site:main"));
			return json(callFailed(body.method, "capability store.write required", callAgain(body.method)), 422);
		}) as typeof fetch;
		const denied = mounting(denyingFetch);
		await denied.connect();
		await expect(denied.merge({ accessLevel: Access.confidential, "@type": "Widget", id: "w-1" })).rejects.toThrow(/capability store.write required/);
	});

	it("lists each record a batch writes and each change it refuses within the writes of the step in progress, as a local batch does", async () => {
		const backing = storeDeclaring(WIDGETS, TEST_LEVELS);
		const remote = mounting(servingPeer(backing).fetchImpl);
		await remote.connect();
		const writes: TStepWrites = {
			step: "WidgetStepper-colour",
			products: [],
			changes: [{ persistedAs: "Widget", key: "colour" }],
			typeOf: [],
			unitsGiven: false,
			refused: [],
			written: [],
		};
		const units: TUnitWrite[] = [
			{ verb: WRITE_VERB.merge, node: { accessLevel: Access.confidential, "@type": "Widget", id: "w-2", colour: "red" } },
			{ verb: WRITE_VERB.merge, node: { accessLevel: Access.confidential, "@type": "Widget", id: "w-3", name: "Three" } },
		];
		const ended = await inTestStep("0.1", () => runWritingIn(writes, () => remote.writeMany(units)));
		expect(ended[0], "the unit within the contract, at the version the serving store holds it at").toEqual({
			id: "w-2",
			version: await backing.versionOf({ label: "Widget", id: "w-2" }),
		});
		expect(ended[1], "the unit outside the contract").toHaveProperty("refused");
		expect(writes.written, "the step's written records").toEqual([{ label: "Widget", id: "w-2" }]);
		expect(writes.refused, "the step's refused writes").toEqual(["Widget.name"]);
	});

	it("throws a refusal of a unit as the serving store threw it, and adds its change to the step's refused writes", async () => {
		const backing = storeDeclaring(WIDGETS, TEST_LEVELS);
		const remote = mounting(servingPeer(backing).fetchImpl);
		await remote.connect();
		const writes: TStepWrites = { step: "WidgetStepper-colour", products: [], changes: [], typeOf: [], unitsGiven: false, refused: [], written: [] };
		await expect(
			inTestStep("0.1", () => runWritingIn(writes, () => remote.merge({ accessLevel: Access.confidential, "@type": "Widget", id: "w-4", name: "Four" }))),
		).rejects.toThrow(WriteOutsideContract);
		expect(writes.refused).toEqual(["Widget.name"]);
		await remote.merge({ accessLevel: Access.confidential, "@type": "Widget", id: "w-5", name: "Five" });
		await expect(remote.update({ accessLevel: Access.confidential, "@type": "Widget", id: "w-5", name: "Six" }, null)).rejects.toThrow(ChangedSinceRead);
	});

	it("lists each record an assumed step writes through it, and the step's record holds the check of each one", async () => {
		const backing = storeDeclaring(WIDGETS, TEST_LEVELS);
		const remote = mounting(servingPeer(backing).fetchImpl);
		/** Reads a widget from outside input and writes it to the store that a serving instance holds. */
		class ReadsWidgets extends AStepper implements IHasCycles {
			description = "Reads a widget from outside input into a Widget record that a serving instance's store holds.";
			cycles: IStepperCycles = {
				getConcerns: () => ({
					domains: [declareDomain({ selectors: ["remote-widget"], ...WIDGET, topology: { ...WIDGET.topology, required: WIDGET.required }, description: "A widget" })],
				}),
				startActuality: async () => {
					const store = this.getWorld().shared.getStore();
					if (!(store instanceof QuadStore)) throw new Error("the world's store isn't a QuadStore, which routes a graph to a backing store");
					await remote.connect();
					await store.registerStore(remote, ["Widget"]);
				},
			};
			steps = declareSteps({
				read: {
					description: TEST_STEP,
					gwta: "read a widget",
					contract: { assumed: true, changes: [field(WIDGET, "colour")] },
					action: async () => {
						const world = this.getWorld();
						await world.shared.getStore().merge({ accessLevel: Access.confidential, "@type": "Widget", id: "w-7", colour: "red", generatedAtTime: recordTime(world) });
						return actionOK();
					},
				},
			});
		}
		const result = await passWithDefaults("read a widget\n", [ReadsWidgets, ...(await getSteppers([LOGIC_STEPPER]))]);
		expect(await backing.get("w-7", "colour", "Widget"), "the serving store holds the record").toBe("red");
		const checks = result.featureResults[0]?.stepResults.at(-1)?.contract?.checks;
		expect(checks, "the step's record holds the check of the record the serving store wrote").toContain(`<${CHECK_NAMESPACE}${ASSUMED_CHECK}>`);
		expect(checks, "which read the record's colour through the serving instance").toContain('"red"');
	});
});
