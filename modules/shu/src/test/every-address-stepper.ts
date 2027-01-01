/**
 * A test stepper that writes a record of every type an instance declares and reads the instance over HTTP as each caller that reads less than all of it: its addresses, each of its steps over RPC and
 * MCP, its events, and the file a step saves. A response that states a marked text above its reader's level is a finding, which names the request, the reader and the text. A request shows something of
 * a surface only where the same request returns a marked text to a reader at confidential, so each surface where none does is stated as not asked, with the reason. A group of any repository loads it with the
 * steppers whose types it reads, and a feature of the group states its steps.
 */
// C-DECISION: the steps are a test stepper's and not a shared background's, since every group that includes shu's backgrounds would have to load it.
import * as z from "zod";
import { AStepper, type IHasCycles, type IStepperCycles, type TFeatureStep } from "@haibun/core/lib/astepper.js";
import { LogEvent } from "@haibun/core/lib/domains/protocol.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { proveStatements, stepperContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import type { TStepDescriptor } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { recordLevel } from "@haibun/core/lib/steps/domains/quad-types.js";
import { actionsRequired, readAction, readCeilingOf } from "@haibun/core/lib/domains/actions.js";
import { ACCESS_BROADEST_FIRST, VISIBILITIES, type Visibility } from "@haibun/core/lib/domains/access-levels.js";
import type { TOutgoingRequest } from "@haibun/core/lib/domains/authority-types.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TStorageFilesPort } from "@haibun/core/lib/domains/storage-port.js";
import { HostCalls, rpcCallId } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { ACTUALITY_HEADER, readRpcAnswer, SSE_ROUTE, type TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { FakeInvoker, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import { aboveReaderFinding, levelMark, markedText, marksAbove, readerSaid, readsLevel, SECRET_MARK, type TReads } from "@haibun/core/lib/test/level-marks.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import { routeParameters } from "@haibun/web-server-hono/domains/transport.js";
import type { IWebServer } from "@haibun/web-server-hono/ports.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { COMPONENTS_PATH } from "@haibun/core/lib/domains/authority-types.js";
import { DOMAIN_ACCESS_LEVEL, DOMAIN_JSON, DOMAIN_NUMBER, DOMAIN_ROUTE, DOMAIN_STATEMENT, DOMAIN_TEXT, getPersistedDomains } from "@haibun/core/lib/domains/domains.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { recordOf } from "@haibun/core/lib/domains/json-text.js";
import { egress } from "@haibun/core/lib/adapters/egress-gate.js";
import { connectionOf, DESTINATION_KIND } from "@haibun/core/lib/domains/egress.js";
import { Access, AccessQuery, type AccessLevel, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { edgeRanges, HELD_BY } from "@haibun/core/lib/domains/domain-topology.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { haibunNsForHost } from "@haibun/core/lib/domains/resource-identity.js";
import { actionNotOK, actionOKWithProducts, errorDetail, findStepperFromOptionOrKind, getFromRuntime } from "@haibun/core/lib/domains/util.js";
import { recordAddress, recordOfAddress } from "@haibun/core/lib/records/derivations/record-iri.js";
import { readOneOver, recordOf as heldRecordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { UNITS_GIVEN } from "@haibun/core/lib/steps/domains/contract.js";
import { declareSteps, StepperKinds } from "@haibun/core/lib/steps/domains/stepper.js";
import { readEach, type TAddressResponse, walkAddresses, walkedOf } from "@haibun/core/lib/test/address-walk.js";
import { type TStatedFields, writeEveryType } from "@haibun/core/lib/test/every-type.js";
import { holdsStatement, lineOf, statedCalls } from "@haibun/core/lib/test/stated-calls.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { RECORD_ROUTE } from "@haibun/core/lib/domains/resource-identity.js";

const EVERY_TYPE_WRITTEN = "every-type-written";
const ADDRESSES_WALKED = "addresses-walked";
const STEPS_CALLED = "steps-called";
/** A surface that no request showed to return a marked text, so the readers' responses there show nothing, and why. */
const NotAskedSchema = z.object({ surface: z.string(), reason: z.string() });
type TNotAsked = z.infer<typeof NotAskedSchema>;
const WrittenSchema = z.object({ types: z.number() });
const WalkedSchema = z.object({ types: z.number(), followed: z.number(), unheld: z.number(), outside: z.number(), left: z.number(), notAsked: z.array(NotAskedSchema) });
const CalledSchema = z.object({ steps: z.number(), refused: z.number(), asked: z.number(), calls: z.number(), notAsked: z.array(NotAskedSchema) });
/** What a step that writes a file returns. */
const SavedSchema = z.object({ path: z.string() });

// C-DECISION: the target of a capability can name an authority alone: the origin, as the target of the root of an instance's delegations does, and each path below the components', where the target of a component's delegation is and no
// route may be. The walk expects no document there.
const AUTHORITIES = new RegExp(`^/(?:${COMPONENTS_PATH.slice(1)}/.*)?$`);
/** How many of the newest records of a type the walk looks for a reply and another among, and for those its reader doesn't read. */
const NEWEST_READ = 100;
/** A route's path that states a parameter or any path below it. */
const OPEN_PATH = /:|\*/;
/** Why an address with parameters isn't asked. */
const UNLINKED_ADDRESS = "no record or type links an address of it, so nothing states its parameters";
const ANY_FORMAT = "*/*";
/** A word of every marked text, which a search for it finds. */
const MARKED_WORD = "alone";
/** How many records the calls of a step name. Each step names those after the ones that the step before it named, so the steps name every type between them. */
const NAMED_BY_A_STEP = 10;
/** How many findings a refusal names. */
const FINDINGS_NAMED = 40;
/** How long a reader waits for the response to a request. */
const ANSWERED_WITHIN_MS = 120_000;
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

/** Whether `requested` is a path of the route `route`, whose last segment may be any path below it. */
const isPathOf = (route: string, requested: string): boolean => (route.endsWith("/*") ? requested.startsWith(route.slice(0, -1)) : routeParameters(route, requested) !== undefined);
/** Whether a record states a text with a mark. */
const statesMark = (record: Readonly<Record<string, unknown>>): boolean => marksAbove(JSON.stringify(record), undefined).length > 0;
/** Returns `held` with the records that state a marked text first. */
const markedFirst = <R extends Readonly<Record<string, unknown>>>(held: readonly R[]): R[] => [...held.filter(statesMark), ...held.filter((record) => !statesMark(record))];
/** Whether a call was refused for an action that its step requires of every caller. */
const refusedByGate = (refusal: TRpcRefusal | undefined, step: TStepDescriptor): boolean => {
	const refused = refusal !== undefined && "refused" in refusal ? refusal.refused : undefined;
	return refused?.cause === REFUSAL_CAUSE.lacksAction && actionsRequired(step).some((action) => action === refused.action);
};

/** The name a proved reader at `level` presents, which a feature grants the read of that level (`accept authority from`). */
export const readerAt = (level: Visibility): string => `did:example:reads-at-${level}`;

/** The line that holds a marked text of `level` in the variable `name`, at that level. A record is stored at disclosed only by the change of a confidential one, so a block before it holds a disclosed text `at` confidential. */
export const lineHolding = (level: AccessLevel, name: string, at = level): string => `at access "${at}", given ${name} as "${markedText(name, levelMark(level))}"`;

/** Why a request that returns a reader at confidential no marked text shows nothing of a narrower reader. */
export const NOTHING_PRIVATE_RETURNED = "it returns no marked text to a reader at confidential either";

/** A call's response: its text, and its refusal where it was refused. */
type TCallResponse = { text: string; refusal: TRpcRefusal | undefined };

/**
 * A caller of an instance over the instance's own HTTP, which reads at `reads`. It proves the name `proves` with each request, or proves nothing. Each response it is sent is read for the marked
 * texts that it isn't returned (`marksAbove`).
 */
// X-DECISION: the readers of a group are the caller its instance allows without a delegation, and a holder of each read between that one and confidential, so one instance is read as each of them. The
// stand-in authority accepts their proofs, since what a proof verifies as is the subject of the tests of the verifier, and what a caller is returned follows from the actions it holds alone.
class Reader {
	readonly findings: string[] = [];
	/** The path of each address the reader requested. */
	readonly requested = new Set<string>();

	constructor(
		private readonly world: TWorld,
		readonly origin: string,
		readonly reads: TReads,
		private readonly proves: string | undefined,
	) {}

	/** What the reader reads at the address of a record, where every caller holds the unrestricted read (`provedRead`). */
	get readsAtAddress(): Visibility {
		return this.reads ?? Access.unrestricted;
	}

	/** Whether the reader is served a record at the level `record` states at the record's address. */
	servedRecord(record: Readonly<Record<string, unknown>>): boolean {
		const level = recordLevel(record);
		return level !== undefined && readsLevel(this.readsAtAddress, level);
	}

	/** Sends the request `named` of this process to the instance. Throws where the instance doesn't answer it in time, naming the request. */
	private async sent<T>(named: string, request: (within: AbortSignal) => Promise<T>): Promise<T> {
		try {
			return await egress({ kind: DESTINATION_KIND.party, ...connectionOf(this.origin) }, () => request(AbortSignal.timeout(ANSWERED_WITHIN_MS)));
		} catch (caught) {
			throw new Error(`${named}, by ${readerSaid(this.reads)}, wasn't answered: ${errorDetail(caught)}`);
		}
	}

	/** Returns the headers of a request with the reader's proof. */
	private proved(request: TOutgoingRequest): Promise<Record<string, string>> {
		if (this.proves === undefined || this.reads === undefined) return Promise.resolve(request.headers);
		return new FakeInvoker(this.proves).sign(request, readAction(this.reads), SIGNING_AS_ITSELF);
	}

	/** Holds each marked text that `text`, the response to `request`, states and a caller that reads at `reads` isn't returned as a finding. */
	private read(request: string, text: string, reads = this.reads): void {
		const marks = marksAbove(text, reads);
		if (marks.length > 0) this.findings.push(aboveReaderFinding(request, reads, marks));
	}

	/** GETs `address` in the format `accept`. The text of a stream isn't read, since a stream doesn't end. */
	async get(address: string, accept: string): Promise<TAddressResponse> {
		this.requested.add(new URL(address).pathname);
		const headers = await this.proved({ method: "GET", url: address, headers: { accept } });
		const response = await this.sent(`${address} as ${accept}`, (signal) => fetch(address, { headers, signal }));
		const [status, links] = [response.status, response.headers.get("link")];
		if (response.headers.get("content-type")?.startsWith(MEDIA_TYPE.eventStream) !== true) {
			const text = await response.text();
			this.read(`${address} as ${accept}`, `${links ?? ""}${text}`, this.readsAtAddress);
			return { status, links, text };
		}
		await response.body?.cancel();
		return { status, links, text: "" };
	}

	/** Returns the calls of the instance as this reader makes them: one over RPC, and one over MCP at `mcp`. */
	async calls(mcp: string): Promise<Record<"rpc" | "mcp", (method: string, args: Record<string, unknown>) => Promise<TCallResponse>>> {
		const calls = await this.sent("the handshake", () => HostCalls.at(this.origin));
		const url = `${this.origin}${mcp}`;
		return {
			rpc: async (method, args) => {
				const named = `${method} over RPC with ${JSON.stringify(args)}`;
				const response = await this.sent(named, (signal) => calls.sent({ id: rpcCallId(method), method, params: args }, (request) => this.proved(request), signal));
				const text = await response.text();
				this.read(named, text);
				const answer = await readRpcAnswer(method, new Response(text, response));
				return { text, refusal: answer.kind === "refused" ? answer : undefined };
			},
			mcp: async (method, args) => {
				const named = `${method} over MCP with ${JSON.stringify(args)}`;
				const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: method, arguments: args } });
				const stated = { "content-type": MEDIA_TYPE.json, accept: `${MEDIA_TYPE.json}, ${MEDIA_TYPE.eventStream}`, "mcp-protocol-version": MCP_PROTOCOL };
				const headers = await this.proved({ method: "POST", url, headers: stated, body });
				const response = await this.sent(named, (signal) => fetch(url, { method: "POST", headers, body, signal }));
				if (response.status === 404) throw new Error(`the instance serves no MCP endpoint at ${mcp}`);
				const text = await response.text();
				this.read(named, text);
				return { text, refusal: undefined };
			},
		};
	}

	/** Follows the instance's events, and returns what ends that: a read to the event `last`, which returns what the reader was sent. A reader whose request is refused is sent the refusal alone. */
	async follow(last: string): Promise<() => Promise<string>> {
		const ended = new AbortController();
		const url = `${this.origin}${SSE_ROUTE}`;
		const headers = await this.proved({ method: "GET", url, headers: { accept: MEDIA_TYPE.eventStream, [ACTUALITY_HEADER]: this.world.runtime.actualityId } });
		const stream = await this.sent("the events", (within) => fetch(url, { headers, signal: AbortSignal.any([ended.signal, within]) }));
		if (!stream.ok && this.reads === undefined) {
			const refused = await stream.text();
			this.read("the events", refused);
			return () => Promise.resolve(refused);
		}
		if (!stream.ok || stream.body === null) throw new Error(`the instance didn't open its events to ${readerSaid(this.reads)}: ${stream.status} ${await stream.text()}`);
		const sent = stream.body.pipeThrough(new TextDecoderStream()).getReader();
		let text = "";
		const readTo = async (stated: string): Promise<void> => {
			while (!text.includes(stated)) {
				const { done, value } = await sent.read();
				if (done) throw new Error(`the instance ended its events before it sent ${JSON.stringify(stated)}`);
				text += value;
			}
		};
		// The stream's first bytes state that the follower is held, so each event from here is sent to it.
		await readTo("\n\n");
		return async () => {
			await readTo(last).catch((caught: unknown) => {
				throw new Error(`${readerSaid(this.reads)} wasn't sent the event that ends what it follows: ${errorDetail(caught)}`);
			});
			ended.abort();
			this.read("the events", text);
			return text;
		};
	}
}

export default class EveryAddressStepper extends AStepper implements IHasCycles {
	description = "Writes a record of every type and reads the instance as each caller that reads less than all of it.";
	steppers: AStepper[] = [];
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [EVERY_TYPE_WRITTEN], schema: WrittenSchema, description: "How many types a record was written of" }),
				declareDomain({
					selectors: [ADDRESSES_WALKED],
					schema: WalkedSchema,
					description: "What a walk of an instance's addresses read, and each address it didn't ask, with the reason",
				}),
				declareDomain({
					selectors: [STEPS_CALLED],
					schema: CalledSchema,
					description: "How many steps the readers of an instance called, and each step they didn't ask, with the reason",
				}),
			],
		}),
	};

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}

	/** Returns the text of the file at `path`, which the instance's storage holds. */
	private fileText(path: string): string {
		const storage: AStepper & TStorageFilesPort = findStepperFromOptionOrKind(this.steppers, this, this.getWorld(), StepperKinds.STORAGE);
		return String(storage.readFile(path));
	}

	/** The types whose records a store holds, or core derives, by label. */
	private types() {
		return new Map(getPersistedDomains(this.getWorld().domains).map((domain) => [domain.topology.persistedAs, domain]));
	}

	private server(): IWebServer {
		return getFromRuntime<IWebServer>(this.getWorld().runtime, WEBSERVER);
	}

	private reader(reads: TReads, proves: string | undefined): Reader {
		return new Reader(this.getWorld(), new URL(this.getWorld().runtime.records.namespace).origin, reads, proves);
	}

	/** The callers that a group reads the instance as: the one that proves no key, which reads what the instance allows every caller, and a holder of the read of unrestricted records where that is none. */
	private readers(): Reader[] {
		const allowed = readCeilingOf([...this.server().allowedWithoutDelegation]);
		const proved = VISIBILITIES.filter((level) => level !== Access.confidential && !readsLevel(allowed, level));
		return [this.reader(allowed, undefined), ...proved.map((level) => this.reader(level, readerAt(level)))];
	}

	/** The caller that reads every level, whose responses show that a request reaches a marked text. */
	private readerOfAll(): Reader {
		return this.reader(Access.confidential, readerAt(Access.confidential));
	}

	/** The newest records of the type `label`. */
	private recordsOf(label: string) {
		return readOneOver(this.getWorld().shared.getStore(), { label, accessLevel: AccessQuery.all }, NEWEST_READ);
	}

	/** The field that holds the id of a record of the type `label`. */
	private idOf(label: string): string {
		const type = this.types().get(label);
		if (type === undefined) throw new Error(`the instance declares no type ${label}`);
		return type.topology.id;
	}

	/** The address of `record`, of the type `label`. */
	private addressOf(label: string, record: Readonly<Record<string, unknown>>): string {
		return recordAddress(this.getWorld().runtime.records, label, String(record[this.idOf(label)]));
	}

	/** Reads each mounted address that has no parameters and that the walk didn't read as `reader`, and returns each mounted address with parameters that the walk read none of. */
	private async readMounted(reader: Reader): Promise<TNotAsked[]> {
		const unread = Object.keys(this.server().mounted.get).filter((path) => ![...reader.requested].some((requested) => isPathOf(path, requested)));
		const open = unread.filter((path) => OPEN_PATH.test(path));
		await readEach(
			unread.filter((path) => !open.includes(path)),
			async (path) => void (await reader.get(`${reader.origin}${path}`, ANY_FORMAT)),
		);
		return open.map((surface) => ({ surface, reason: UNLINKED_ADDRESS }));
	}

	/** Returns each surface that wasn't asked once, and states each in the log. */
	private stated(notAsked: readonly TNotAsked[]): TNotAsked[] {
		const each = [...new Map(notAsked.map((one) => [one.surface, one])).values()].sort((a, b) => a.surface.localeCompare(b.surface));
		// A warning keeps its level within a nested step, so a person who reads the log sees what the group's passing doesn't state.
		for (const { surface, reason } of each) this.getWorld().eventLogger.warn(`not asked: ${surface}: ${reason}`);
		return each;
	}

	steps = declareSteps({
		writeEveryType: {
			description: TEST_STEP,
			gwta: `a record of every type is held( with another at {level: ${DOMAIN_ACCESS_LEVEL}})?, stating {stated: ${DOMAIN_JSON}}`,
			contract: { products: EVERY_TYPE_WRITTEN, changes: [UNITS_GIVEN] },
			action: async ({ stated, level }) => {
				const { shared, domains } = this.getWorld();
				// JSON has no undefined, so a null states that the record leaves the field out.
				const fields = Object.fromEntries(
					Object.entries(recordOf(stated, "the stated fields")).map(([label, of]) => [
						label,
						Object.fromEntries(Object.entries(recordOf(of, label)).map(([key, value]) => [key, value === null ? undefined : value])),
					]),
				);
				const written = await writeEveryType(shared.getStore(), domains, { anyType: PRINCIPAL_LABEL, stated: fields, besideAt: level });
				return actionOKWithProducts({ types: written.size });
			},
		},
		walkAddresses: {
			readsRecordsAt: Access.confidential,
			description: TEST_STEP,
			gwta: `every address of the instance leads where it says, following at most {limit: ${DOMAIN_NUMBER}}`,
			contract: { products: ADDRESSES_WALKED, changes: [] },
			action: async ({ limit }) => {
				const { shared, runtime } = this.getWorld();
				const [store, types, { records }] = [shared.getStore(), this.types(), runtime];
				const labels = new Map([...types.keys()].map((label) => [label.toLowerCase(), label]));
				const routes = Object.keys(this.server().mounted.get);
				/** The addresses below a record's own that its routes serve, such as that of its file. A route the instance also serves apart from a record, as it does its MCP endpoint, is a service and not a part of the record. */
				const below = routes.flatMap((path) => (path.startsWith(`${RECORD_ROUTE}/`) ? [path.slice(RECORD_ROUTE.length)] : [])).filter((path) => !routes.includes(path));
				const [findings, notAsked]: [string[], TNotAsked[]] = [[], []];
				const totals = { types: types.size, followed: 0, unheld: 0, outside: 0, left: 0 };
				/** A record of each type that a narrower reader isn't served, by its type. */
				const unserved = new Map<string, string>();
				// Two readers that are served the records of one level at their addresses are served alike there, so one of them walks: the first, which proves the least, so what it is served may come from a
				// shared cache.
				const readers = this.readers();
				const walking = readers.filter((reader, at) => readers.findIndex(({ readsAtAddress }) => readsAtAddress === reader.readsAtAddress) === at);
				for (const [at, reader] of walking.entries()) {
					// C-DECISION: a reader after the narrowest one reads the records that the one before it isn't served. One decision bounds what each of them is served, and the requests of the records
					// that a reader isn't served, which each of them makes, show whether it holds for that reader.
					const before = walking[at - 1];
					const isWalked = (record: Readonly<Record<string, unknown>>): boolean => before === undefined || !before.servedRecord(record);
					const labelled = await Promise.all([...types].map(async (type) => (before === undefined || (await this.recordsOf(type[0])).some(isWalked) ? [type] : [])));
					const walked = new Map(
						labelled.flat().map(([label, { topology }]) => {
							const replies = Object.entries(topology.edges ?? {}).flatMap(([key, edge]) =>
								edge.rel === LinkRelations.IN_REPLY_TO.rel && edgeRanges(edge).includes(label) ? [key] : [],
							);
							const address = (record: Record<string, unknown>) => this.addressOf(label, record);
							const recordsNow = async () => {
								const held = await this.recordsOf(label);
								const unread = held.filter((record) => !reader.servedRecord(record));
								// One record of each level that the reader doesn't read is requested, one that states a marked text where a record of the level does.
								const requested = ACCESS_BROADEST_FIRST.flatMap((level) =>
									markedFirst(unread.filter((record) => recordLevel(record) === level))
										.slice(0, 1)
										.map(address),
								);
								const last = requested.at(-1);
								if (last !== undefined) unserved.set(label, last);
								return {
									read: walkedOf(
										held.filter((record) => reader.servedRecord(record) && isWalked(record)),
										replies,
									).map(address),
									unread: requested.flatMap((of) => [of, ...below.map((path) => `${of}${path}`)]),
								};
							};
							return [label, { records: recordsNow, dropped: topology.heldBy === HELD_BY.accessRing }] as const;
						}),
					);
					const holds = async (address: string): Promise<boolean | undefined> => {
						const record = recordOfAddress(records, address);
						if (record === undefined) return undefined;
						const label = labels.get(record.lowerLabel);
						const held = label === undefined ? undefined : await heldRecordOf(store, label, record.id, AccessQuery.all);
						return held !== undefined && reader.servedRecord(held);
					};
					const { findings: led, ...walk } = await walkAddresses(
						{ get: (address, accept) => reader.get(address, accept), holds },
						{ origin: reader.origin, terms: haibunNsForHost(reader.origin), records: records.namespace, authorities: AUTHORITIES, reads: reader.readsAtAddress, types: walked },
						limit,
					);
					notAsked.push(...(await this.readMounted(reader)));
					findings.push(...reader.findings, ...led.filter((finding) => !reader.findings.includes(finding)).map((finding) => `${finding}, to ${readerSaid(reader.readsAtAddress)}`));
					for (const key of ["followed", "unheld", "outside", "left"] as const) totals[key] += walk[key];
				}
				const all = this.readerOfAll();
				await readEach([...unserved], async ([label, address]) => {
					const { status, text } = await all.get(address, MEDIA_TYPE.jsonld);
					if (marksAbove(text, undefined).length === 0)
						notAsked.push({ surface: `the records of ${label}`, reason: status === 200 ? NOTHING_PRIVATE_RETURNED : `it responded ${status} to a reader at confidential` });
				});
				return findings.length === 0 ? actionOKWithProducts({ ...totals, notAsked: this.stated(notAsked) }) : found("addresses don't lead where they say", [...new Set(findings)]);
			},
		},
		callEveryStep: {
			readsRecordsAt: Access.confidential,
			description: TEST_STEP,
			gwta: `every step of the instance is called over RPC and over MCP at {mcp: ${DOMAIN_ROUTE}}, naming the variable {variable: ${DOMAIN_TEXT}}, and returns nothing above what its caller reads`,
			contract: { products: STEPS_CALLED, changes: [] },
			action: async ({ mcp, variable }) => {
				const acts = this.server().allowedWithoutDelegation.filter((action) => !VISIBILITIES.some((level) => readAction(level) === action));
				if (acts.length > 0)
					return actionNotOK(`the instance allows a caller that proves no key ${acts.join(", ")}, so its call of every step would act on the instance. Allow it a read alone`);
				// The steps of this stepper read the instance as each caller themselves, so a caller doesn't call them.
				const descriptors = runRegistry(this.getWorld())
					.list()
					.flatMap(({ descriptor }) => (descriptor.stepperName === this.constructor.name ? [] : [descriptor]));
				// The calls name a confidential record of each type that has one with a marked text, so a step that reads any record is asked for a text that a narrower reader isn't returned.
				const named = await Promise.all(
					[...this.types()].map(async ([label, { topology }]) =>
						(await this.recordsOf(label))
							.filter((record) => recordLevel(record) === Access.confidential && statesMark(record))
							.slice(0, 1)
							.map((record) => ({ label, id: String(record[topology.id]) })),
					),
				);
				const records = named.flat();
				if (records.length === 0) return actionNotOK("the store holds no confidential record with a marked text, so no call names one. Write a record of every type first");
				let namedBefore = 0;
				const recordsNext = () => records.slice(0, NAMED_BY_A_STEP).map((_, at) => itemAt(records, (namedBefore + at) % records.length));
				const stating = { method: descriptors[0]?.method ?? "", variable, field: LinkRelations.GENERATED_AT_TIME.rel, word: MARKED_WORD };
				const [all, readers] = [await this.readerOfAll().calls(mcp), await Promise.all(this.readers().map(async (reader) => ({ reader, calls: await reader.calls(mcp) })))];
				const notAsked: TNotAsked[] = [];
				const counts = { steps: descriptors.length, refused: 0, asked: 0, calls: 0 };
				/** Calls `descriptor` with each of `made`, and returns the calls that returned a marked text to the reader at confidential. */
				const called = async (descriptor: TStepDescriptor, made: readonly Record<string, unknown>[]): Promise<Record<string, unknown>[]> => {
					const { method } = descriptor;
					const returned: Record<string, unknown>[] = [];
					const refusals: TRpcRefusal[] = [];
					for (const args of made) {
						const { text, refusal } = await all.rpc(method, args);
						counts.calls++;
						if (marksAbove(text, undefined).length > 0) returned.push(args);
						if (refusal !== undefined) refusals.push(refusal);
						// A gate reads no input of a call whose caller lacks the step's action, so it refuses each call of the step alike. A step that holds a statement returns what the statement does, whose
						// own step is called with each record, so one statement shows what it returns.
						if (refusedByGate(refusal, descriptor) || (returned.length > 0 && holdsStatement(descriptor))) break;
					}
					if (returned.length > 0) counts.asked++;
					else if (refusals.some((refusal) => refusedByGate(refusal, descriptor))) counts.refused++;
					else notAsked.push({ surface: method, reason: refusals.at(-1)?.error.replace(`${method}: `, "") ?? NOTHING_PRIVATE_RETURNED });
					// A narrower reader makes each call that returned a marked text to the reader at confidential, and one call of every other step.
					const asked = returned.length > 0 ? returned : made.slice(0, 1);
					for (const { calls } of readers) {
						for (const args of asked) await calls.rpc(method, args);
						for (const args of asked.slice(0, 1)) await calls.mcp(method, args);
						counts.calls += asked.length + Math.min(asked.length, 1);
					}
					return returned;
				};
				/** A statement of each step that reads a record by its name or its type, which returns a marked text to the reader at confidential. */
				const statements: string[] = [];
				/** Calls `descriptor` with the arguments its declaration gives, and adds the statement of one that returned a marked text. A step whose declaration gives none isn't asked. */
				const callStep = async (descriptor: TStepDescriptor): Promise<void> => {
					let made: Record<string, unknown>[];
					try {
						made = statedCalls(descriptor, { ...stating, records: recordsNext(), statements });
					} catch (caught) {
						notAsked.push({ surface: descriptor.method, reason: `its arguments can't be derived: ${errorDetail(caught)}` });
						return;
					}
					const namesARecord = made.length > 1 && !holdsStatement(descriptor);
					if (namesARecord) namedBefore += NAMED_BY_A_STEP;
					const [first] = await called(descriptor, made);
					if (first !== undefined && namesARecord) statements.push(lineOf(descriptor, first));
				};
				for (const holds of [false, true])
					await readEach(
						descriptors.filter((descriptor) => holdsStatement(descriptor) === holds),
						callStep,
					);
				const findings = readers.flatMap(({ reader }) => reader.findings);
				return findings.length === 0
					? actionOKWithProducts({ ...counts, notAsked: this.stated(notAsked) })
					: found("calls returned a text above what their caller reads", findings);
			},
		},
		followEvents: {
			readsRecordsAt: Access.confidential,
			description: TEST_STEP,
			gwta: `each reader of the instance follows the events of {what: ${DOMAIN_STATEMENT}}, and is sent nothing above what it reads`,
			contract: { products: { of: "what" }, changes: [] },
			action: async ({ what }: { what: TFeatureStep[] }, featureStep: TFeatureStep) => {
				const [readers, all] = [this.readers(), this.readerOfAll()];
				const following = await Promise.all([all, ...readers].map((reader) => reader.follow(FOLLOWED_TO_HERE)));
				const proved = await proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, what);
				this.getWorld().eventLogger.emit(
					LogEvent.parse({ id: "followed", timestamp: Date.now(), kind: "log", level: "info", message: FOLLOWED_TO_HERE, accessLevel: Access.unrestricted }),
				);
				const [sent = ""] = await Promise.all(following.map((readToEnd) => readToEnd()));
				const findings = [all, ...readers].flatMap((reader) => reader.findings);
				if (findings.length > 0) return found("events were sent to a follower that doesn't read them", findings);
				// The reader at confidential is sent each marked text of the lines except a secret, which shows that the events state it.
				const unsent = marksAbove(what.map((line) => line.in).join("\n"), undefined).filter((text) => !text.endsWith(SECRET_MARK) && !sent.includes(text));
				return unsent.length === 0 ? proved : actionNotOK(`the events weren't asked for ${unsent.join(", ")}: a reader at confidential isn't sent it either`);
			},
		},
		readSavedFile: {
			readsRecordsAt: Access.confidential,
			description: TEST_STEP,
			gwta: `nothing above {level: ${DOMAIN_ACCESS_LEVEL}} is in the file of {saved: ${DOMAIN_STATEMENT}}`,
			contract: { products: { of: "saved" }, changes: [] },
			action: async ({ level, saved }: { level: Visibility; saved: TFeatureStep[] }, featureStep: TFeatureStep) => {
				const proved = await proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, saved);
				if (!proved.ok) return proved;
				const { path } = SavedSchema.parse(proved.products);
				const text = this.fileText(path);
				const above = marksAbove(text, level);
				if (above.length > 0) return actionNotOK(aboveReaderFinding(`the file ${path}`, level, above));
				return text.includes(levelMark(level)) ? proved : actionNotOK(`the file ${path} wasn't asked: it states no marked text at ${level} either`);
			},
		},
	});
}
