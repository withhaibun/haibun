/**
 * A test stepper that writes a record of every type an instance declares and reads the instance over HTTP as a caller that proves no key: its addresses, each of its steps over RPC and MCP, and
 * its events. That caller reads at the level the instance allows every caller, and a response that states the mark of a level above it is a finding. A group of any repository loads it with the
 * steppers whose types it reads, and a feature of the group states its steps.
 */
// C-DECISION: the two steps are a test stepper's and not a shared background's, since every group that includes shu's backgrounds would have to load it.
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles, type TFeatureStep } from "@haibun/core/lib/astepper.js";
import { LogEvent } from "@haibun/core/lib/domains/protocol.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { proveStatements, stepperContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { recordLevel } from "@haibun/core/lib/steps/domains/quad-types.js";
import { isReturned, readAction, readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { ACCESS_BROADEST_FIRST } from "@haibun/core/lib/domains/access-levels.js";
import { HostCalls } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { ACTUALITY_HEADER, SSE_ROUTE } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { aboveReaderFinding, marksAbove } from "@haibun/core/lib/test/level-marks.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import type { IWebServer } from "@haibun/web-server-hono/ports.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { COMPONENTS_PATH } from "@haibun/core/lib/domains/authority-types.js";
import { DOMAIN_JSON, DOMAIN_NUMBER, DOMAIN_ROUTE, DOMAIN_STATEMENT, getPersistedDomains } from "@haibun/core/lib/domains/domains.js";
import { recordOf } from "@haibun/core/lib/domains/json-text.js";
import { egress } from "@haibun/core/lib/adapters/egress-gate.js";
import { connectionOf, DESTINATION_KIND } from "@haibun/core/lib/domains/egress.js";
import { Access, AccessQuery, type AccessLevel, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { edgeRanges, HELD_BY } from "@haibun/core/lib/domains/domain-topology.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { actionNotOK, actionOKWithProducts, errorDetail, getFromRuntime } from "@haibun/core/lib/domains/util.js";
import { recordAddress, recordOfAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { readOneOver, recordOf as heldRecordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { UNITS_GIVEN } from "@haibun/core/lib/steps/domains/contract.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { type TAddressResponse, walkAddresses, walkedOf } from "@haibun/core/lib/test/address-walk.js";
import { type TStatedFields, writeEveryType } from "@haibun/core/lib/test/every-type.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";

const EVERY_TYPE_WRITTEN = "every-type-written";
const ADDRESSES_WALKED = "addresses-walked";
const STEPS_CALLED = "steps-called";
const WrittenSchema = z.object({ types: z.number() });
const WalkedSchema = z.object({ types: z.number(), followed: z.number(), unheld: z.number(), outside: z.number(), left: z.number() });
const CalledSchema = z.object({ steps: z.number(), calls: z.number() });

// C-DECISION: the target of a capability can name an authority alone: the origin, as the target of the root of an instance's delegations does, and each path below the components', where the target of a component's delegation is and no
// route may be. The walk expects no document there.
const AUTHORITIES = new RegExp(`^/(?:${COMPONENTS_PATH.slice(1)}/.*)?$`);
/** How many of the newest records of a type the walk looks for a reply and another among, and for those its reader doesn't read. */
const NEWEST_READ = 100;
/** How many of a type's records that the reader doesn't read the walk requests. */
const UNREAD_REQUESTED = 4;
/** How many findings a refusal names. */
const FINDINGS_NAMED = 40;
/** How long the reader waits for the response to a GET. */
const ANSWERED_WITHIN_MS = 120_000;
/** How long a follower waits for the event that ends what it follows. */
const FOLLOWED_WITHIN_MS = 30_000;
/** The message of the event that ends what a follower follows, which every reader reads. */
const FOLLOWED_TO_HERE = "the events a follower was sent end here";
/** The version of MCP that a call of a tool states. */
const MCP_PROTOCOL = "2025-06-18";

/** Returns the fields a feature states of its types as JSON, in which a field left out is null. */
export const statedAsJson = (stated: TStatedFields): Record<string, z.output<ReturnType<typeof z.json>>> =>
	Object.fromEntries(
		Object.entries(stated).map(([label, of]) => [label, z.json().parse(Object.fromEntries(Object.entries(of).map(([key, value]) => [key, value === undefined ? null : value])))]),
	);

/** The refusal of a read that found `findings`, which names the first of them. */
const found = (what: string, findings: readonly string[]) => actionNotOK(`${findings.length} ${what}: ${findings.slice(0, FINDINGS_NAMED).join("; ")}`);

/**
 * The caller that proves no key to an instance, over the instance's own HTTP. It reads at the level the instance allows every caller, and each response it is sent is read for the marks of the
 * levels above that (`marksAbove`).
 */
// X-DECISION: the reader of a group is the caller its instance allows without a delegation, so each transport serves it by the rule it serves every caller by, and a group states one such reader in
// its configuration. A reader that holds an action beside its read is a caller of the tests of dispatch, since a call of every step that acts would change the instance that the group reads.
class UnprovedReader {
	readonly origin: string;
	readonly reads: AccessLevel;
	readonly findings: string[] = [];
	/** The actions beside a read that the instance allows the reader. */
	readonly acts: readonly string[];

	constructor(private readonly world: TWorld) {
		this.origin = new URL(world.runtime.records.namespace).origin;
		const held = [...getFromRuntime<IWebServer>(world.runtime, WEBSERVER).allowedWithoutDelegation];
		this.acts = held.filter((action) => !ACCESS_BROADEST_FIRST.some((level) => readAction(level) === action));
		const allowed = readCeilingOf(held);
		if (allowed === undefined)
			throw new Error("the instance allows no read to a caller that proves no key, so no reader reads it. State a read in the web server's ALLOW_WITHOUT_DELEGATION");
		this.reads = allowed;
	}

	/** Whether the reader reads a record at the level `record` states. */
	readsRecord(record: Readonly<Record<string, unknown>>): boolean {
		const level = recordLevel(record);
		return level !== undefined && isReturned({ level }, this.reads, undefined);
	}

	/** Sends a request of this process to the instance. */
	private sent<T>(request: () => Promise<T>): Promise<T> {
		return egress({ kind: DESTINATION_KIND.party, ...connectionOf(this.origin) }, request);
	}

	/** Holds each mark above the reader's level that `text`, the response to `request`, states as a finding. */
	read(request: string, text: string): void {
		const marks = marksAbove(text, this.reads);
		if (marks.length > 0) this.findings.push(aboveReaderFinding(request, this.reads, marks));
	}

	/** GETs `address` in the format `accept`. */
	async get(address: string, accept: string): Promise<TAddressResponse> {
		const response = await this.sent(() => fetch(address, { headers: { accept }, signal: AbortSignal.timeout(ANSWERED_WITHIN_MS) })).catch((caught: unknown) => {
			throw new Error(`${address} as ${accept} wasn't answered: ${errorDetail(caught)}`);
		});
		return { status: response.status, links: response.headers.get("link"), text: await response.text() };
	}

	/** Calls each of `methods` over RPC, and over MCP at `mcp`, once with each of `values` as every one of its arguments, and returns how many calls it made. */
	async callEach(methods: ReadonlyMap<string, readonly string[]>, values: readonly string[], mcp: string): Promise<number> {
		const calls = await this.sent(() => HostCalls.at(this.origin));
		const unproved = ({ headers }: { headers: Record<string, string> }) => Promise.resolve(headers);
		let made = 0;
		for (const [method, parameters] of methods)
			for (const value of values) {
				const params = Object.fromEntries(parameters.map((name) => [name, value]));
				const overRpc = await this.sent(() => calls.post(method, params, unproved));
				this.read(`${method} over RPC`, await overRpc.text());
				const tool = { jsonrpc: "2.0", id: made, method: "tools/call", params: { name: method, arguments: params } };
				const headers = { "content-type": MEDIA_TYPE.json, accept: `${MEDIA_TYPE.json}, ${MEDIA_TYPE.eventStream}`, "mcp-protocol-version": MCP_PROTOCOL };
				const overMcp = await this.sent(() => fetch(`${this.origin}${mcp}`, { method: "POST", headers, body: JSON.stringify(tool) }));
				if (overMcp.status === 404) throw new Error(`the instance serves no MCP endpoint at ${mcp}`);
				this.read(`${method} over MCP`, await overMcp.text());
				made += 2;
			}
		return made;
	}

	/** Follows the instance's events while `within` runs, and until the event that every reader reads and that is emitted once it ended. Returns what `within` returned. */
	async following<T>(within: () => Promise<T>): Promise<T> {
		const { actualityId } = this.world.runtime;
		const ended = new AbortController();
		const stream = await this.sent(() =>
			fetch(`${this.origin}${SSE_ROUTE}`, { headers: { accept: MEDIA_TYPE.eventStream, [ACTUALITY_HEADER]: actualityId }, signal: ended.signal }),
		);
		if (!stream.ok || stream.body === null) throw new Error(`the instance didn't open its events to a caller that proves no key: ${stream.status} ${await stream.text()}`);
		const sent = stream.body.pipeThrough(new TextDecoderStream()).getReader();
		let text = "";
		const readTo = async (stated: string): Promise<void> => {
			while (!text.includes(stated)) {
				const { done, value } = await sent.read();
				if (done) throw new Error(`the instance ended its events before it sent ${JSON.stringify(stated)}`);
				text += value;
			}
		};
		const late = AbortSignal.timeout(FOLLOWED_WITHIN_MS);
		late.addEventListener("abort", () => ended.abort(new Error(`the follower wasn't sent the event that ends what it follows within ${FOLLOWED_WITHIN_MS} ms`)), { once: true });
		try {
			// The stream's first bytes state that the follower is held, so each event from here is sent to it.
			await readTo("\n\n");
			const returned = await within();
			this.world.eventLogger.emit(LogEvent.parse({ id: "followed", timestamp: Date.now(), kind: "log", level: "info", message: FOLLOWED_TO_HERE, accessLevel: Access.public }));
			await readTo(FOLLOWED_TO_HERE);
			this.read("the events", text);
			return returned;
		} finally {
			ended.abort();
		}
	}
}

export default class EveryAddressStepper extends AStepper implements IHasCycles {
	description = "Writes a record of every type and reads the instance as a caller that proves no key.";
	steppers: AStepper[] = [];
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [EVERY_TYPE_WRITTEN], schema: WrittenSchema, description: "How many types a record was written of" }),
				declareDomain({ selectors: [ADDRESSES_WALKED], schema: WalkedSchema, description: "What a walk of an instance's addresses read" }),
				declareDomain({ selectors: [STEPS_CALLED], schema: CalledSchema, description: "How many steps a caller that proves no key called, and by how many calls" }),
			],
		}),
	};

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	/** The types whose records a store holds, or core derives, by label. */
	private types() {
		return new Map(getPersistedDomains(this.getWorld().domains).map((domain) => [domain.topology.persistedAs, domain]));
	}

	/** The newest records of the type `label`, of which `reader` reads `read` and doesn't read `unread`. */
	private async recordsOf(reader: UnprovedReader, label: string) {
		const held = await readOneOver(this.getWorld().shared.getStore(), { label, accessLevel: AccessQuery.all }, NEWEST_READ);
		return { read: held.filter((record) => reader.readsRecord(record)), unread: held.filter((record) => !reader.readsRecord(record)) };
	}

	steps = declareSteps({
		writeEveryType: {
			description: TEST_STEP,
			gwta: `a record of every type is held, stating {stated: ${DOMAIN_JSON}}`,
			contract: { products: EVERY_TYPE_WRITTEN, changes: [UNITS_GIVEN] },
			action: async ({ stated }) => {
				const { shared, domains } = this.getWorld();
				// JSON has no undefined, so a null states that the record leaves the field out.
				const fields = Object.fromEntries(
					Object.entries(recordOf(stated, "the stated fields")).map(([label, of]) => [
						label,
						Object.fromEntries(Object.entries(recordOf(of, label)).map(([key, value]) => [key, value === null ? undefined : value])),
					]),
				);
				const written = await writeEveryType(shared.getStore(), domains, { anyType: PRINCIPAL_LABEL, stated: fields });
				return actionOKWithProducts({ types: written.size });
			},
		},
		walkAddresses: {
			readsRecordsAt: Access.private,
			description: TEST_STEP,
			gwta: `every address of the instance leads where it says, following at most {limit: ${DOMAIN_NUMBER}}`,
			contract: { products: ADDRESSES_WALKED, changes: [] },
			action: async ({ limit }) => {
				const { shared, runtime } = this.getWorld();
				const [store, types, { records }, reader] = [shared.getStore(), this.types(), runtime, new UnprovedReader(this.getWorld())];
				const walked = new Map(
					[...types].map(([label, { topology }]) => {
						const replies = Object.entries(topology.edges ?? {}).flatMap(([key, edge]) =>
							edge.rel === LinkRelations.IN_REPLY_TO.rel && edgeRanges(edge).includes(label) ? [key] : [],
						);
						const address = (record: Record<string, unknown>) => recordAddress(records, label, String(record[topology.id]));
						const recordsNow = async () => {
							const { read, unread } = await this.recordsOf(reader, label);
							return { read: walkedOf(read, replies).map(address), unread: unread.slice(0, UNREAD_REQUESTED).map(address) };
						};
						return [label, { records: recordsNow, dropped: topology.heldBy === HELD_BY.accessRing }] as const;
					}),
				);
				const labels = new Map([...types.keys()].map((label) => [label.toLowerCase(), label]));
				const holds = async (address: string): Promise<boolean | undefined> => {
					const record = recordOfAddress(records, address);
					if (record === undefined) return undefined;
					const label = labels.get(record.lowerLabel);
					const held = label === undefined ? undefined : await heldRecordOf(store, label, record.id, AccessQuery.all);
					return held !== undefined && reader.readsRecord(held);
				};
				const { findings, ...walk } = await walkAddresses(
					{ get: (address, accept) => reader.get(address, accept), holds },
					{ origin: reader.origin, terms: haibunNsForHost(reader.origin), records: records.namespace, authorities: AUTHORITIES, reads: reader.reads, types: walked },
					limit,
				);
				return findings.length === 0 ? actionOKWithProducts(walk) : found(`addresses don't lead where they say to a caller that reads at ${reader.reads}`, findings);
			},
		},
		callEveryStep: {
			readsRecordsAt: Access.private,
			description: TEST_STEP,
			gwta: `every step of the instance is called over RPC and over MCP at {mcp: ${DOMAIN_ROUTE}}, and returns nothing above what its caller reads`,
			contract: { products: STEPS_CALLED, changes: [] },
			action: async ({ mcp }) => {
				const reader = new UnprovedReader(this.getWorld());
				if (reader.acts.length > 0)
					return actionNotOK(
						`the instance allows a caller that proves no key ${reader.acts.join(", ")}, so its call of every step would act on the instance. Allow it a read alone`,
					);
				// A call names a record that its caller doesn't read by its address, by its id and by its type, since a read takes one of the three.
				const named: string[] = [];
				for (const [label, { topology }] of this.types()) {
					const [record] = (await this.recordsOf(reader, label)).unread;
					if (record === undefined) continue;
					named.push(recordAddress(this.getWorld().runtime.records, label, String(record[topology.id])), String(record[topology.id]), label);
					break;
				}
				if (named.length === 0) return actionNotOK(`the store holds no record above ${reader.reads}, so no call names one. Write a record of every type first`);
				const methods = new Map(
					runRegistry(this.getWorld())
						.list()
						.map(({ descriptor }) => [descriptor.method, Object.keys(descriptor.paramDomains)] as const),
				);
				const calls = await reader.callEach(methods, named, mcp);
				return reader.findings.length === 0 ? actionOKWithProducts({ steps: methods.size, calls }) : found(`calls returned a text above what their caller reads`, reader.findings);
			},
		},
		followEvents: {
			readsRecordsAt: Access.private,
			description: TEST_STEP,
			gwta: `a caller that proves no key follows the events of {what: ${DOMAIN_STATEMENT}}, and is sent nothing above what it reads`,
			contract: { products: { of: "what" }, changes: [] },
			action: async ({ what }: { what: TFeatureStep[] }, featureStep: TFeatureStep) => {
				const reader = new UnprovedReader(this.getWorld());
				const proved = await reader.following(() => proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, what));
				return reader.findings.length === 0 ? proved : found(`events were sent to a follower that doesn't read them`, reader.findings);
			},
		},
	});
}
