/**
 * An instance's records of a Note's text and its drafts, held by core's store, as a page's session calls them: each call is made as the
 * page's key, a write states the version its step reads, and an instance that a test takes offline isn't reached.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { locks } from "node:worker_threads";
import * as z from "zod";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { callerAt, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { individualRemedy } from "@haibun/core/lib/domains/references.js";
import { NOTE_LABEL, REVISION_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { buildConcernCatalog, counted, RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { DRAFT_LINK } from "@haibun/core/lib/domains/text-draft.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { GraphQuerySchema } from "@haibun/core/lib/quad-types.js";
import { readDeclarationsOf, recordKeyOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { readIdOf } from "@haibun/core/lib/records/derivations/record-iri.js";
import { EDGES_FIELD } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { quotedBodiesOf } from "@haibun/core/lib/records/pipelines/anchor-digests.js";
import { recordsWithEdges, recordWithEdges } from "@haibun/core/lib/records/pipelines/record-reads.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { callRefused, carriedRefusal, CausedRefusal, RefusedCall, ServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { newStoreChain, QuadStore } from "@haibun/core/lib/quad-store.js";
import { OPEN_TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { EDITS_DOMAINS, WRITER } from "@haibun/core/lib/test/store-edits-conformance.js";
import { declareRegistry, GRAPH_READ_STEPS } from "../../test/catalog-fixture.js";
import { manualClock, setupShuTest, stepNames, stepsShown, type TDispatch, type TShuTestHandle } from "../../test/setup.js";
import type { TDraftedText } from "./domains/draft-session.js";
import { draftText } from "./derivations/draft-state.js";
import { DraftRecords, type TDraftCalls } from "./pipelines/draft-records.js";
import { DraftSession } from "./pipelines/draft-session.js";
import type { TKeptWords, TKeptWordsPort } from "./ports.js";

/** The methods of the page's reads. */
const READ = { record: stepMethodName("GraphSourceStepper", "getIndividualWithEdges"), rows: stepMethodName("GraphSourceStepper", "graphQuery") } as const;
const INSTANCE = "Instance";
/** The methods of the calls a record of the instance offers. */
const METHOD = { create: `${INSTANCE}-create`, edit: `${INSTANCE}-update`, remove: `${INSTANCE}-delete` } as const;
/** The action a page's delegation states. */
const INSTANCE_ACTION = `${INSTANCE}:write`;
const NameSchema = z.object({ label: z.string(), id: z.string() });
const WriteSchema = z.object({ label: z.string(), id: z.string().optional(), data: z.record(z.string(), z.unknown()).optional(), digest: z.string().optional() });

export class DraftInstance {
	#now = Date.parse("2026-12-24T12:00:00.000Z");
	readonly #store = new QuadStore(newStoreChain(), { ...OPEN_TEST_LEVELS, recordTime: () => this.#time() }, () => readDeclarationsOf(EDITS_DOMAINS));
	/** The principals whose calls the instance no longer admits. */
	readonly revoked = new Set<string>();
	/** The principals that don't reach the instance. */
	readonly offline = new Set<string>();
	/** Runs before each write, so a test can put another write between a page's read and its write. */
	beforeWrite: (label: string) => Promise<void> = async () => undefined;

	/** Writes a Note, and returns its text as a page edits it at `accessLevel`. */
	async note(body: string, accessLevel: AccessLevel): Promise<TDraftedText> {
		const id = await this.#asInstance(() => this.#store.create({ "@type": NOTE_LABEL, ...WRITER, accessLevel, body }));
		return { record: { label: NOTE_LABEL, id }, field: "body", body: (await this.#body({ label: NOTE_LABEL, id })).id, accessLevel };
	}

	/** Writes fields of the record, as a step does. */
	write({ record }: TDraftedText, fields: Readonly<Record<string, unknown>>): Promise<unknown> {
		return this.#asInstance(async () => {
			const [version, held] = [await this.#store.versionOf(record), await recordWithEdges(this.#store, record.label, record.id, AccessQuery.all)];
			return await this.#store.update({ "@type": record.label, "@id": record.id, accessLevel: held?.vertex.accessLevel, ...fields } as never, version);
		});
	}

	async textOf({ record }: TDraftedText): Promise<string> {
		return String(await this.#asInstance(async () => (await this.#body(record)).content));
	}

	/** Returns the fields of each record of the type `label` that the instance holds. */
	records(label: string): Promise<readonly Record<string, unknown>[]> {
		return this.#asInstance(
			async () => (await this.#store.readRecords(GraphQuerySchema.parse({ label, accessLevel: AccessQuery.all, bound: { limit: 2000, per: "page" } }))).vertices,
		);
	}

	revisions = (): Promise<readonly Record<string, unknown>[]> => this.records(REVISION_LABEL);

	/** Returns the calls a page makes as the principal `principal`, which reads records up to `reads`. */
	callsOf(principal: string): TDraftCalls {
		const { lacksAction } = REFUSAL_CAUSE;
		const as = async <T>(call: () => Promise<T>): Promise<T> => {
			if (this.offline.has(principal)) throw new ServerUnreachable("/rpc", new TypeError("Failed to fetch"));
			if (this.revoked.has(principal)) throw new RefusedCall(callRefused(INSTANCE, { cause: lacksAction, action: INSTANCE_ACTION }, { do: "request", action: INSTANCE_ACTION }));
			try {
				return await runInCall(callerAt({ held: [EVERY_ACTION], principal }), call);
			} catch (err) {
				// A step's refusal reaches a page as the refused call that its RPC client throws.
				const { refused, remedy } = carriedRefusal(err);
				throw refused === undefined || remedy === undefined ? err : new RefusedCall(callRefused(INSTANCE, refused, remedy));
			}
		};
		return {
			mediaType: MEDIA_TYPE.markdown,
			idOf: (record) => readIdOf(record as never),
			offered: (label, id, rel) => (rel === DRAFT_LINK.remove ? { method: METHOD.remove, params: { label, id } } : undefined),
			record: async (name) =>
				await as(async () => {
					const held = await recordWithEdges(this.#store, name.label, name.id, AccessQuery.all);
					if (held === undefined)
						throw new CausedRefusal(
							{ cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: name.label, id: name.id } },
							individualRemedy({ persistedAs: name.label, id: name.id }),
							"unheld",
						);
					const links = { [RECORD_REL.edit]: { method: METHOD.edit, params: name }, [RECORD_REL.create]: { method: METHOD.create, params: { label: name.label } } };
					return {
						...held,
						vertex: { ...held.vertex, _links: links },
						stale: { invalidation: null },
						corrected: { correction: null },
						modelDerived: { verdict: VERDICT.refuted },
						taskStates: { tasks: [] },
					};
				}),
			rows: async ({ withEdges, ...query }) =>
				await as(async () => {
					const { vertices } = await this.#store.readRecords(GraphQuerySchema.parse(query));
					if (withEdges === undefined || query.label === undefined) return vertices;
					const { label } = query;
					const held = await recordsWithEdges(
						this.#store,
						vertices.map((vertex) => ({ label, id: readIdOf(vertex) })),
						AccessQuery.all,
					);
					return vertices.map((vertex) => ({ ...vertex, [EDGES_FIELD]: held.get(recordKeyOf(label, readIdOf(vertex)))?.edges }));
				}),
			write: async (link) => await as(() => this.#write(link)),
		};
	}

	/** Returns what answers the calls of a page whose key is `principal`. */
	dispatchAs(principal: string): TDispatch {
		const calls = this.callsOf(principal);
		return async (method, params) => {
			if (method === READ.record) return await calls.record(NameSchema.parse(params));
			if (method !== READ.rows) return { persistedAs: String(params.label), id: await calls.write({ method, params }) };
			const vertices = await calls.rows(params.query as never);
			return { vertices, ...counted(vertices.length) };
		};
	}

	/** Sets up a page of the instance that `writer` paired, or whose writer it reads before each call, with the steps and the types the instance serves. */
	pageOf(writer: string | (() => Promise<string>)): TShuTestHandle {
		const writes = typeof writer === "string" ? () => Promise.resolve(writer) : writer;
		const handle = setupShuTest({ dispatch: async (...call) => await this.dispatchAs(await writes())(...call), writer });
		// jsdom has no Web Locks, and node's are the same interface.
		Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
		const steps = [...GRAPH_READ_STEPS, ...Object.values(METHOD).map((method) => ({ ...stepNames(INSTANCE, method.slice(INSTANCE.length + 1)), pattern: method }))];
		declareRegistry({ ...stepsShown(steps), concerns: buildConcernCatalog(EDITS_DOMAINS, []) });
		return handle;
	}

	async #write({ method, params }: TCallLink): Promise<string> {
		const { label, id, data, digest } = WriteSchema.parse(params);
		await this.beforeWrite(label);
		if (method === METHOD.create) return await this.#store.merge({ "@type": label, generatedAtTime: this.#time(), ...data } as never);
		if (id === undefined) throw new Error(`a call of ${method} names its record`);
		if (method === METHOD.remove) await this.#store.remove({ label, id });
		else {
			const version = await this.#store.versionOf({ label, id });
			const held = (await this.#body({ label, id })).digest;
			const record = { persistedAs: label, id };
			if (digest !== undefined && held !== digest)
				throw new CausedRefusal({ cause: REFUSAL_CAUSE.stale, record, read: digest, held }, individualRemedy(record), "the text changed");
			await this.#store.update({ "@type": label, "@id": id, ...data } as never, version);
		}
		return id;
	}

	async #body(record: TRecordName) {
		const [body] = await quotedBodiesOf(this.#store, record);
		if (body === undefined) throw new Error(`the ${record.label} "${record.id}" holds no text`);
		const read = await recordWithEdges(this.#store, "Body", body.id, AccessQuery.all);
		return { ...body, content: read?.vertex.content };
	}

	#asInstance<T>(call: () => Promise<T>): Promise<T> {
		return runInCall(callerAt({ held: [EVERY_ACTION], principal: "did:example:instance", root: true } as never), call);
	}

	/** Each write is a millisecond after the one before. */
	#time(): string {
		this.#now += 1;
		return new Date(this.#now).toISOString();
	}
}

/** Returns a maker of names that no other page makes: `page` with a count. */
export const namesOf = (page: string): (() => string) => {
	let made = 0;
	return () => `${page}-${++made}`;
};

/** The words that the sessions of one device keep, in memory. A session that a test ends leaves its words for the next. */
export class KeptInMemory {
	readonly #words = new Map<object, readonly TKeptWords[]>();
	readonly #open = new Set<object>();

	/** Returns the store of a session that `writer` types in. */
	session(writer: string): TKeptWordsPort {
		const session = {};
		this.#open.add(session);
		return {
			writer: Promise.resolve(writer),
			keep: (words) => {
				if (words === undefined) this.#words.delete(session);
				else this.#words.set(session, [words]);
				return Promise.resolve();
			},
			takeLeft: () => {
				const left = [...this.#words].filter(([of]) => !this.#open.has(of));
				const words = left.flatMap(([, kept]) => kept);
				for (const [of] of left) this.#words.delete(of);
				if (words.length > 0) this.#words.set(session, words);
				return Promise.resolve({ words, othersWait: false });
			},
			end: () => {
				this.#open.delete(session);
			},
		};
	}

	/** Ends every session at once, as a browser that fails does. */
	fail(): void {
		this.#open.clear();
	}
}

/** Another page types `words` at the start of `text` as `principal`, sends them, does `then` and closes. */
export async function typedElsewhere(
	instance: DraftInstance,
	text: TDraftedText,
	principal: string,
	words: string,
	then: (session: DraftSession) => Promise<unknown> = async () => undefined,
): Promise<void> {
	const session = new DraftSession({
		records: new DraftRecords(instance.callsOf(principal), text),
		kept: new KeptInMemory().session(principal),
		writer: () => Promise.resolve(principal),
		clock: manualClock(0).clock,
		newName: namesOf(principal.replace(/[^\w-]/g, "-")),
	});
	await session.open();
	draftText(session.document.get()).insert(0, words);
	await then(session);
	session.end();
	await session.heard([]);
}
