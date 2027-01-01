/**
 * The specification of every quad store: the store in memory, the page's IndexedDB, the store another instance serves,
 * and a consumer's graph engine. A view reads the graph through `IQuadStore` and doesn't depend on the store under it, so
 * each store runs these cases. Core exports the suite, since the contract is core's. A consumer runs it against its own store.
 *
 * The suite declares the types `Memo` and `Issue`, with two relations from a memo to an issue and one from an issue
 * to the issue that contains it, `Post` and `Mark`, a post that a card shows and a mark that it counts, and `Verdict`, whose fields require the ids of the issues its edges reach, and builds each store over those declarations. A type states `generatedAtTime`, the time every
 * persisted type states, and `status`. The density cases group records by `status`.
 *
 * An authoritative store requires the identity field a type declares, and a page holds what it read under its `@id`. Each
 * store tests its own identity rule in its own suite.
 */
import { MAKER } from "../domains/domain-topology.js";
import { MADE_HERE } from "../domains/record-identity.js";
import { describe, it, expect, beforeEach } from "vitest";
import * as z from "zod";
import {
	FROM_FIELD,
	GraphQuerySchema,
	satisfies,
	MAX_ID_PREFIX_ROWS,
	MAX_REACHING_RECORDS,
	PAGE_ROWS,
	pageBound,
	typeBound,
	VIA_FIELD,
	type TGraphQueryFieldsInput,
	OUTGOING_EDGE_LIMIT,
	type TPageBound,
	type TQuad,
	type TSearchCondition,
	unreadReferenceRefused,
} from "../steps/domains/quad-types.js";
import { callerAt, runInCall, runReadingAt, runReadingHostFields } from "../domains/capability-context.js";
import { actionsToReadAndWrite } from "../domains/actions.js";
import { carriedRefusal, REMEDY } from "../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { type IQuadStore } from "../steps/ports.js";
import { COUNT_CEILING, MAX_PAGE_ROWS, readInPages } from "../domains/hypermedia.js";
import { readInPagesCountRefusal } from "../domains/counted-pages.js";
import {
	isPersisted,
	Access,
	ACCESS_BROADEST_FIRST,
	PersistedVertexSchema,
	OutsideIdentityPart,
	EDGE,
	LinkRelations,
	PROPERTY_HOLDS,
	RESOURCE_LABEL,
	BODY_LABEL,
	HAS_BODY_EDGE,
	type TDeclaredEdges,
	type TRegisteredDomain,
	type AccessLevel,
	AccessQuery,
	AccessQueryLevelSchema,
	type Visibility,
} from "../domains/resources.js";
import { ChangedSinceRead, curieOf, isWritten, keptLevel, NODE_KEY, NotUnique, notUniqueRefusal, referencedIds, referenceTo, WRITE_VERB } from "../records/domains/unit.js";
import { rereadAndRetry } from "../records/pipelines/record-versions.js";
import { errorDetail } from "../domains/util.js";
import { readIdOf } from "../records/derivations/record-iri.js";
import { declareDomain, withResolvedOrigin } from "../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { bodyDomainDefinition } from "../domains/resource-domains.js";
import { WRITER_DEFINITIONS } from "./declared-types.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { CARD_KEY, CardProjectionSchema, READ_PRESENTATION, type TCardProjection } from "../steps/domains/card-projection.js";
import { resolveOrigin } from "../adapters/source-files.js";
import {
	BOUND_PER_FIELD,
	countToRefusal,
	ID_PREFIX_TYPES_REFUSAL,
	idPrefixLimitRefusal,
	idPrefixStatedRefusal,
	notBeneathRefusal,
	notHeldTypeRefusal,
	NOTHING_NAMED,
	reachingOverLimitRefusal,
	reachingStatedRefusal,
	selfOrderedRefusal,
	placingStatedRefusal,
	relationOperatorRefusal,
	WITHOUT_LABEL_STATED,
	READ_RECORDS,
	undeclaredComparePrefix,
	undeclaredRefusal,
	UNLABELLED_COMPARE_REFUSAL,
	unheldRelationStart,
	unheldTypesRefusal,
	unsortedRefusal,
	unsearchingRefusal,
	readDeclarationsOf,
} from "../records/derivations/read-records.js";
import { UNNAMED_TARGET } from "../records/derivations/filter-targets.js";
import { LOCAL_FILE_ISSUE } from "../records/derivations/outside-identity.js";
import { UNADDRESSED_ID_ISSUE } from "../records/derivations/unit-parts.js";
import type { TQuadPattern, TSelfOrdered } from "../steps/domains/quad-types.js";

/** The types the suite declares. */
export const CONFORMANCE_TYPES = { memo: "Memo", issue: "Issue", post: "Post", mark: "Mark", verdict: "Verdict", body: BODY_LABEL } as const;
/** The relations from a memo to an issue, and from an issue to the issue that contains it. A memo reaches its issue
 *  through one or both. A memo's `audience` and `addressedTo` reach any record or IRI: a memo links to a record as an edge, and
 *  states an IRI that no record has as its id as the value of its field, one in `audience` and several in `addressedTo`. A memo's
 *  `inReplyTo` and `cites` are fields that hold the ids of the issues their edges reach: one, and several. */
export const CONFORMANCE_RELATIONS = {
	about: EDGE.hasTarget,
	mentions: EDGE.mentions,
	partOf: EDGE.isPartOf,
	audience: LinkRelations.AUDIENCE.rel,
	addressedTo: LinkRelations.ADDRESSED_TO.rel,
	inReplyTo: LinkRelations.IN_REPLY_TO.rel,
	cites: LinkRelations.CITES.rel,
} as const;
/** A relation of the shared vocabulary beneath `inReplyTo`, which no type of the suite declares. */
const NARRATE = LinkRelations.NARRATE.rel;

/** When each record the fixture writes was created, which every persisted type states. */
const CREATED_AT = "2026-01-01T00:00:00.000Z";
const MEMO = CONFORMANCE_TYPES.memo;
const ISSUE = CONFORMANCE_TYPES.issue;
const { post: POST, mark: MARK, verdict: VERDICT } = CONFORMANCE_TYPES;
/** The types every store under the suite holds, in the order its refusals name them. */
const HELD_TYPES = [...Object.values(CONFORMANCE_TYPES), ...WRITER_DEFINITIONS.flatMap(({ topology }) => (isPersisted(topology) ? [topology.persistedAs] : []))].sort();
const { about: ABOUT, mentions: MENTIONS, partOf: PART_OF, audience: AUDIENCE, addressedTo: ADDRESSED_TO, inReplyTo: IN_REPLY_TO, cites: CITES } = CONFORMANCE_RELATIONS;

const RecordSchema = PersistedVertexSchema.extend(OutsideIdentityPart.shape)
	.extend({
		id: z.string(),
		content: z.string().optional(),
		author: z.string().optional(),
		status: z.string().optional(),
		directory: z.string().optional(),
		generatedAtTime: z.string(),
	})
	.strict();

/** A memo, whose open relations also hold the IRIs that no record has as its id, and whose edge fields hold the ids of the issues they reach. */
const MemoSchema = RecordSchema.extend({
	[AUDIENCE]: z.string().optional(),
	[ADDRESSED_TO]: z.array(z.string()).optional(),
	[IN_REPLY_TO]: z.string().optional(),
	[CITES]: z.array(z.string()).optional(),
}).strict();

/** The schema of a verdict, whose type requires the id of the issue it replies to and the list of the ids of the issues it cites. */
const VerdictSchema = PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), [IN_REPLY_TO]: z.string(), [CITES]: z.array(z.string()) });

/** Returns the declaration of one of the suite's types. `edges` are its relations, and `unique` the sets of its properties that
 *  two of its records don't share. */
const domainOf = (persistedAs: string, schema: z.ZodType, edges: TDeclaredEdges, unique?: readonly (readonly string[])[]): TRegisteredDomain =>
	withResolvedOrigin(
		declareDomain({
			selectors: [`conformance-${persistedAs.toLowerCase()}`],
			schema,
			coerce: (proto) => schema.parse(proto.value),
			description: `${persistedAs} of the quad store specification`,
			topology: {
				persistedAs,
				identity: MADE_HERE,
				// The suite writes each type's records at more than one level, to read a level apart from another.
				accessLevel: ACCESS_BROADEST_FIRST,
				id: "id",
				properties: {
					id: LinkRelations.IDENTIFIER.rel,
					content: LinkRelations.CONTENT.rel,
					author: { rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.address, maker: MAKER.source },
					// A context rel is a facet, which a store compares, so the density cases group by it.
					status: LinkRelations.CONTEXT.rel,
					// A directory has a meaning only on the computer that holds the store.
					directory: LinkRelations.HOST_PATH.rel,
					generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
					accessLevel: LinkRelations.ACCESS_LEVEL.rel,
					sameAs: LinkRelations.SAME_AS.rel,
				},
				edges,
				...(unique === undefined ? {} : { unique }),
			},
		}),
		resolveOrigin,
	);

/** The tally of a post's marks, by the name each mark states. */
const MARKS_TALLY = "marks";
/** The most characters of a post's body its card shows. */
const POST_PREVIEW_CHARS = 20;
/** A record that states its id, when it was generated and its name. */
const NamedSchema = PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), name: z.string() });
const NAMED_PROPERTIES = {
	id: LinkRelations.IDENTIFIER.rel,
	generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
	name: LinkRelations.NAME.rel,
	accessLevel: LinkRelations.ACCESS_LEVEL.rel,
};

/** A post's body, as the post that owns it states it. */
const bodyOfPost = (of: string, content: string) => ({
	[HAS_BODY_EDGE]: [{ "@type": BODY_LABEL, id: `body-${of}`, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted, mediaType: MEDIA_TYPE.markdown, content }],
});

/** The declarations every store under the suite holds. A post owns its body, replies to posts and is addressed to issues, and its card counts its marks. */
export const CONFORMANCE_DOMAINS: Record<string, TRegisteredDomain> = {
	...mapDefinitionsToDomains(
		[
			declareDomain({
				selectors: ["conformance-post"],
				schema: NamedSchema,
				description: "Post of the quad store specification",
				topology: {
					persistedAs: POST,
					identity: MADE_HERE,
					accessLevel: ACCESS_BROADEST_FIRST,
					id: "id",
					properties: NAMED_PROPERTIES,
					edges: {
						[HAS_BODY_EDGE]: { range: BODY_LABEL, owns: true },
						[IN_REPLY_TO]: { rel: IN_REPLY_TO, range: POST, reference: true },
						[ADDRESSED_TO]: { rel: ADDRESSED_TO, range: ISSUE, reference: true, maker: MAKER.source },
					},
					index: { bodyPreviewChars: POST_PREVIEW_CHARS },
					incomingTallies: [{ id: MARKS_TALLY, fromLabel: MARK, edgeRel: LinkRelations.TARGET.rel, label: "Marks", groupBy: "name" }],
				},
			}),
			declareDomain({
				selectors: ["conformance-mark"],
				schema: NamedSchema.extend({ invalidatedAtTime: z.string().optional() }),
				description: "Mark of the quad store specification",
				topology: {
					persistedAs: MARK,
					identity: MADE_HERE,
					accessLevel: ACCESS_BROADEST_FIRST,
					id: "id",
					properties: { ...NAMED_PROPERTIES, invalidatedAtTime: LinkRelations.INVALIDATED_AT_TIME.rel },
					edges: { [ABOUT]: { rel: LinkRelations.TARGET.rel, range: POST } },
				},
			}),
			declareDomain({
				selectors: ["conformance-verdict"],
				schema: VerdictSchema,
				description: "Verdict of the quad store specification",
				topology: {
					persistedAs: VERDICT,
					identity: MADE_HERE,
					accessLevel: ACCESS_BROADEST_FIRST,
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, accessLevel: LinkRelations.ACCESS_LEVEL.rel },
					edges: { [IN_REPLY_TO]: { rel: IN_REPLY_TO, range: ISSUE, reference: true }, [CITES]: { rel: CITES, range: ISSUE, reference: true } },
					// A verdict's issue orders and groups its records, as the group of a membership does.
					sortColumns: { [IN_REPLY_TO]: "TEXT" },
				},
			}),
			bodyDomainDefinition,
			...WRITER_DEFINITIONS,
		],
		resolveOrigin,
	),
	"conformance-memo": domainOf(MEMO, MemoSchema, {
		[ABOUT]: { range: ISSUE },
		[MENTIONS]: { range: ISSUE },
		[AUDIENCE]: { rel: AUDIENCE, range: RESOURCE_LABEL, reference: true, maker: MAKER.source },
		[ADDRESSED_TO]: { rel: ADDRESSED_TO, range: RESOURCE_LABEL, reference: true, maker: MAKER.source },
		[IN_REPLY_TO]: { rel: IN_REPLY_TO, range: ISSUE, reference: true },
		[CITES]: { rel: CITES, range: ISSUE, reference: true },
	}),
	"conformance-issue": domainOf(ISSUE, RecordSchema, { [PART_OF]: { range: ISSUE, reference: true } }, [["author", "status"]]),
};

/** How a store differs from the others by design. */
type TStoreNature = {
	/** False for an authoritative store, which keeps what it holds and doesn't discard a graph. */
	discards?: boolean;
	/** True for a store that searches text. A store that doesn't search refuses a term. */
	searches?: boolean;
	/** The refusals of a store that reads quads only by a key, a subject or a relation and the record it reaches: of a pattern
	 *  without one, and of a read of every quad, since it holds every record of every type. */
	keyed?: { unkeyedRefusal: (pattern: TQuadPattern) => string; wholeReadRefusal: string };
	/** True for a store that holds a copy of what a site served, such as a page's. It holds each edge as it is stated, and doesn't
	 *  refuse an edge whose target it doesn't hold, since the site refused such an edge where it was written. */
	copies?: boolean;
	/** True for a store whose records another instance holds, which doesn't return a field that has a meaning only on that instance's computer. */
	apart?: boolean;
	/** True for a store that bounds each read by the levels its caller reads. A store without levels holds what a site served, which bounded it. */
	bounds?: boolean;
};

const sorted = (quads: TQuad[]): string[] => quads.map((q) => `${q.namedGraph}|${q.subject}|${q.predicate}=${JSON.stringify(q.object)}`).sort();

/** Returns a read request of the fields under `bound`. */
const bounded = (fields: TGraphQueryFieldsInput, bound: TPageBound) => GraphQuerySchema.parse({ ...fields, bound });
/** Returns a read request of a page of `PAGE_ROWS` records. */
const query = (fields: TGraphQueryFieldsInput) => bounded(fields, pageBound(PAGE_ROWS));
/** The bounds outside 1 to `MAX_PAGE_ROWS` a read states: none, below one, a fraction and above the most. */
const OUTSIDE_BOUNDS = [0, -1, 1.5, MAX_PAGE_ROWS + 1];

/** Returns the `id` field of each record of a page. */
const idsOf = (vertices: ReadonlyArray<Record<string, unknown>>): unknown[] => vertices.map((vertex) => vertex.id);

/**
 * Runs the specification against one store. `make` returns a store over `CONFORMANCE_DOMAINS`, ready to read and write.
 * `prepare` runs before each case and `done` after it, for a store that needs its own setup.
 */
export function describeQuadStore(
	name: string,
	make: (domains: Record<string, TRegisteredDomain>) => IQuadStore | Promise<IQuadStore>,
	hooks: { prepare?: () => Promise<void> | void; done?: () => Promise<void> | void; nature?: TStoreNature } = {},
): void {
	const GRAPH = MEMO;
	const OTHER = ISSUE;
	const discards = hooks.nature?.discards !== false;
	const keyed = hooks.nature?.keyed;
	const copies = hooks.nature?.copies === true;
	const apart = hooks.nature?.apart === true;
	const bounds = hooks.nature?.bounds === true;
	describe(`the quad store (${name})`, () => {
		let store: IQuadStore;
		beforeEach(async () => {
			await hooks.prepare?.();
			store = await make(CONFORMANCE_DOMAINS);
			if (discards) await store.clear();
			return async () => {
				await hooks.done?.();
			};
		});

		it("reads back what it was given, by subject and by named graph", async () => {
			await store.merge({ "@type": GRAPH, id: "c1", generatedAtTime: CREATED_AT, content: "hello", accessLevel: Access.unrestricted });
			await store.merge({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "c1", author: "did:example:a" });
			expect(await store.get("c1", "content", GRAPH)).toBe("hello");
			// A store with a schema holds the fields the type declares, and a store without one holds the fields written. Both
			// hold the facts set here.
			expect(sorted(await store.query({ subject: "c1", namedGraph: GRAPH }))).toEqual(
				expect.arrayContaining([`${GRAPH}|c1|author="did:example:a"`, `${GRAPH}|c1|content="hello"`]),
			);
			expect((await store.query({ subject: "c1", namedGraph: GRAPH, predicate: "content" })).length).toBe(1);
		});

		it("writes a unit that states the version its caller read, and refuses one whose record changed since, naming both versions", async () => {
			const name = { label: GRAPH, id: "versioned" };
			expect(await store.versionOf(name), "a record the store doesn't hold").toBeNull();
			await store.create({ "@type": GRAPH, id: "versioned", generatedAtTime: CREATED_AT, content: "first", accessLevel: Access.unrestricted });
			const read = await store.versionOf(name);
			expect(read).not.toBeNull();
			await expect(
				store.create({ "@type": GRAPH, id: "versioned", generatedAtTime: CREATED_AT, content: "again", accessLevel: Access.unrestricted }),
				"a unit written as if the record weren't held",
			).rejects.toThrow(ChangedSinceRead);
			await store.update({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "versioned", content: "second" }, read);
			const held = await store.versionOf(name);
			expect(held).not.toBe(read);
			const refused = store.update({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "versioned", content: "stale" }, read);
			await expect(refused).rejects.toThrow(new ChangedSinceRead({ label: GRAPH, id: "versioned" }, { read: String(read), held }).message);
			expect(await store.get("versioned", "content", GRAPH), "the refused unit isn't written").toBe("second");
		});

		it("refuses a create of a record held above the level its caller reads at, alone and in a batch, and leaves the record as it is", async () => {
			const create = (content: string) => ({ "@type": GRAPH, id: "unread", generatedAtTime: CREATED_AT, content, accessLevel: Access.confidential });
			await store.create(create("held"));
			const refusal = new ChangedSinceRead({ label: GRAPH, id: "unread" }, { read: null });
			await runReadingAt(Access.unrestricted, async () => {
				await expect(store.create(create("alone")), "a create of its own, whose refusal states no version").rejects.toEqual(refusal);
				const wrote = await store.writeMany(["batched", "again"].map((content) => ({ verb: WRITE_VERB.create, node: create(content) })));
				const refused = { refused: refusal.message, changedSinceRead: true };
				expect(wrote, "each create of a batch").toEqual([refused, refused]);
			});
			expect(await store.get("unread", "content", GRAPH)).toBe("held");
		});

		it("keeps the level a record is held at in a merge that states no level of its own, whatever the level was when its caller read it", async () => {
			const name = { label: GRAPH, id: "narrowed" };
			await store.merge({ "@type": GRAPH, id: name.id, generatedAtTime: CREATED_AT, content: "first", accessLevel: Access.unrestricted });
			await store.merge({ "@type": GRAPH, "@id": name.id, accessLevel: Access.confidential });
			await store.merge({ "@type": GRAPH, "@id": name.id, accessLevel: keptLevel(), author: "did:example:a" });
			await store.writeMany([
				{ verb: WRITE_VERB.merge, node: { "@type": GRAPH, "@id": name.id, accessLevel: keptLevel(Access.unrestricted), content: "second" } },
				{ verb: WRITE_VERB.merge, node: { "@type": GRAPH, id: "unheld", generatedAtTime: CREATED_AT, content: "new", accessLevel: keptLevel(Access.unrestricted) } },
			]);
			const unheld = await store.query({ subject: "unheld", namedGraph: GRAPH });
			expect(new Set(unheld.map(({ accessLevel }) => accessLevel)), "a record the store didn't hold takes the level the merge states for one").toEqual(
				new Set([Access.unrestricted]),
			);
			const narrowed = await store.query({ subject: name.id, namedGraph: GRAPH });
			expect(
				narrowed.filter(({ accessLevel }) => accessLevel !== Access.confidential),
				"a field of the narrowed record read at the level it was held at before",
			).toEqual([]);
			await store.merge({ "@type": GRAPH, "@id": name.id, accessLevel: Access.unrestricted });
			expect(sorted(await store.query({ subject: name.id, namedGraph: GRAPH })), "the fields the merges wrote").toEqual(
				expect.arrayContaining([`${GRAPH}|narrowed|author="did:example:a"`, `${GRAPH}|narrowed|content="second"`]),
			);
		});

		it("writes the level a unit states alone into the record it holds, by a write of its own and among the units of a batch", async () => {
			const ids = ["alone", "of-a-batch"] as const;
			const narrowed = (id: string) => ({ "@type": GRAPH, "@id": id, accessLevel: Access.confidential });
			for (const id of ids) await store.merge({ "@type": GRAPH, id, generatedAtTime: CREATED_AT, content: id, accessLevel: Access.unrestricted });
			await store.merge(narrowed(ids[0]));
			await store.writeMany([
				{ verb: WRITE_VERB.merge, node: narrowed(ids[1]) },
				{ verb: WRITE_VERB.merge, node: { "@type": GRAPH, id: "another", generatedAtTime: CREATED_AT, content: "another", accessLevel: Access.unrestricted } },
			]);
			const read = await Promise.all(ids.map((id) => store.query({ subject: id, namedGraph: GRAPH })));
			expect(
				read.flat().filter(({ accessLevel }) => accessLevel !== Access.confidential),
				"a field read at the level its record was held at before",
			).toEqual([]);
		});

		it("refuses a merge that keeps the level of a record the store doesn't hold, and writes nothing", async () => {
			const node = { "@type": GRAPH, id: "absent", generatedAtTime: CREATED_AT, content: "new", accessLevel: keptLevel() };
			const [ended] = await store.writeMany([{ verb: WRITE_VERB.merge, node }]);
			expect(ended).toMatchObject({ caused: { refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: GRAPH, id: "absent" } } } });
			expect(await store.merge(node).then(() => undefined, carriedRefusal), "merged alone").toMatchObject({
				refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: GRAPH, id: "absent" } },
			});
			expect(await store.versionOf({ label: GRAPH, id: "absent" })).toBeNull();
		});

		it("keeps the version of a record whose merge states the fields it holds, writes nothing, and gives the next version to a merge that changes a field", async () => {
			const name = { label: GRAPH, id: "restated" };
			const node = { "@type": GRAPH, id: "restated", generatedAtTime: CREATED_AT, content: "same", accessLevel: Access.unrestricted };
			await store.merge(node);
			const read = await store.versionOf(name);
			const held = sorted(await store.query({ subject: "restated", namedGraph: GRAPH }));
			await store.merge(node);
			await store.merge({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "restated", content: "same" });
			expect(await store.versionOf(name), "a merge that restates the held fields").toBe(read);
			expect(sorted(await store.query({ subject: "restated", namedGraph: GRAPH })), "writes no quad or row").toEqual(held);
			await store.update({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "restated", content: "same" }, read);
			await store.merge({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "restated", content: "changed" });
			expect(await store.versionOf(name), "a merge that changes a field").not.toBe(read);
			expect(await store.get("restated", "content", GRAPH)).toBe("changed");
		});

		it("returns each written unit's record with the version a read after it returns, which a later write of the record changes", async () => {
			const name = { label: GRAPH, id: "returned" };
			const written = async (content: string) => {
				const [outcome] = await store.writeMany([
					{ verb: WRITE_VERB.merge, node: { "@type": GRAPH, id: "returned", generatedAtTime: CREATED_AT, content, accessLevel: Access.unrestricted } },
				]);
				return outcome;
			};
			const first = await written("first");
			expect(first).toEqual({ id: "returned", version: await store.versionOf(name) });
			expect(await written("first"), "a unit that restates the held fields").toEqual(first);
			const second = await written("second");
			expect(second).toEqual({ id: "returned", version: await store.versionOf(name) });
			expect(second, "a write that changes a field").not.toEqual(first);
		});

		it("keeps the change of each of two writers that read, change and write one record at once", async () => {
			await store.merge({ "@type": GRAPH, id: "counted", generatedAtTime: CREATED_AT, content: "", accessLevel: Access.unrestricted });
			const append = (mark: string) =>
				rereadAndRetry(3, async () => {
					// The version is read before the record, as `readVersioned` reads it.
					const version = await store.versionOf({ label: GRAPH, id: "counted" });
					const content = String(await store.get("counted", "content", GRAPH));
					await store.update({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "counted", content: `${content}${mark}` }, version);
				});
			await Promise.all([append("a"), append("b")]);
			expect(
				String(await store.get("counted", "content", GRAPH))
					.split("")
					.sort(),
			).toEqual(["a", "b"]);
		});

		if (!discards)
			it("refuses a record that holds another record's values of a set its type declares unique, and gives the values to one of records written at once", async () => {
				await store.merge({ "@type": OTHER, id: "u1", generatedAtTime: CREATED_AT, author: "did:example:a", status: "open", accessLevel: Access.unrestricted });
				await store.merge({ "@type": OTHER, id: "u2", generatedAtTime: CREATED_AT, author: "did:example:a", accessLevel: Access.unrestricted });
				await store.merge({ "@type": OTHER, id: "u3", generatedAtTime: CREATED_AT, author: "did:example:b", status: "open", accessLevel: Access.unrestricted });
				await expect(store.merge({ "@type": OTHER, accessLevel: Access.unrestricted, "@id": "u2", status: "open" })).rejects.toThrow(
					notUniqueRefusal({ label: OTHER, id: "u2" }, { author: "did:example:a", status: "open" }),
				);
				expect(await store.get("u2", "status", OTHER), "the refused unit isn't written").toBeUndefined();
				const atOnce = await Promise.allSettled(
					["u4", "u5", "u6"].map((id) =>
						store.merge({ "@type": OTHER, id, generatedAtTime: CREATED_AT, author: "did:example:c", status: "open", accessLevel: Access.unrestricted }),
					),
				);
				expect(atOnce.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected", "rejected"]);
				for (const outcome of atOnce) if (outcome.status === "rejected") expect(outcome.reason).toBeInstanceOf(NotUnique);
			});

		it("replaces a fact set again, and doesn't add a second row for it", async () => {
			await store.merge({ "@type": GRAPH, id: "c1", generatedAtTime: CREATED_AT, content: "first", accessLevel: Access.unrestricted });
			await store.merge({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "c1", content: "second" });
			expect((await store.query({ subject: "c1", predicate: "content", namedGraph: GRAPH })).length).toBe(1);
			expect(await store.get("c1", "content", GRAPH)).toBe("second");
		});

		// A store of copies holds what a site served, and the site refused the write.
		it.skipIf(copies)("refuses a record that states the address of a local file as its same resource, as a field, one of several or an edge, and writes a hosted one", async () => {
			const SAME_AS = LinkRelations.SAME_AS.rel;
			const [local, hosted] = ["file:///srv/memos/m1.jsonld", "https://example.org/memos/m1"];
			const memo = { "@type": MEMO, id: "m1", generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted };
			for (const stated of [local, local.replace("file", "FILE"), [hosted, local], referenceTo(MEMO, local)]) {
				const refused = await store.merge({ ...memo, [SAME_AS]: stated }).then(() => undefined, carriedRefusal);
				expect(refused, JSON.stringify(stated)).toMatchObject({
					refused: { cause: REFUSAL_CAUSE.invalid, field: SAME_AS, issue: LOCAL_FILE_ISSUE },
					remedy: { do: REMEDY.edit, field: SAME_AS },
				});
			}
			expect(await store.versionOf({ label: MEMO, id: "m1" }), "a refused record isn't written").toBeNull();
			await store.merge({ ...memo, [SAME_AS]: hosted });
			expect(await store.get("m1", SAME_AS, MEMO)).toBe(hosted);
		});

		it.skipIf(copies)("refuses a record whose id is one or two dots, which has no address, and writes one whose id only starts with them", async () => {
			const memo = { "@type": MEMO, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted };
			for (const id of [".", ".."]) {
				expect(await store.merge({ ...memo, id }).then(() => undefined, carriedRefusal), id).toMatchObject({
					refused: { cause: REFUSAL_CAUSE.invalid, field: "id", issue: UNADDRESSED_ID_ISSUE },
					remedy: { do: REMEDY.edit, field: "id" },
				});
			}
			for (const id of ["...", ".hidden", "../m1"]) expect(await store.merge({ ...memo, id }), id).toBe(id);
		});

		// A store of copies holds what a site served, which leaves the field out.
		if (!copies)
			it("holds a field that has a meaning only on its computer, leaves it out of every read, and returns it to a backup kept there", async () => {
				const name = "placed";
				await store.merge({ "@type": GRAPH, id: name, generatedAtTime: CREATED_AT, content: "first", directory: "/srv/placed", accessLevel: Access.unrestricted });
				await store.merge({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": name, content: "second" });
				const reads = async () => ({
					value: await store.get(name, "directory", GRAPH),
					quads: (await store.query({ subject: name, namedGraph: GRAPH })).filter(({ predicate }) => predicate === "directory").map(({ object }) => object),
					records: (await store.readRecords(query({ label: GRAPH, accessLevel: AccessQuery.unrestricted }))).vertices.map(({ directory }) => directory),
				});
				const withheld = { value: undefined, quads: [], records: [undefined] };
				expect(await reads(), "every read").toEqual(withheld);
				expect(await runReadingHostFields(reads), "the backup, after a merge of another field").toEqual(
					apart ? withheld : { value: "/srv/placed", quads: ["/srv/placed"], records: ["/srv/placed"] },
				);
				await expect(
					store.readRecords(query({ label: GRAPH, accessLevel: AccessQuery.unrestricted, filters: [{ predicate: "directory", operator: "eq", value: "/srv/placed" }] })),
					"a filter by it",
				).rejects.toThrow(undeclaredComparePrefix(READ_RECORDS, GRAPH));
			});

		it("keeps named graphs apart: the same subject and predicate in two graphs are two facts", async () => {
			await store.merge({ "@type": GRAPH, id: "x", generatedAtTime: CREATED_AT, content: "in the first", accessLevel: Access.unrestricted });
			await store.merge({ "@type": OTHER, id: "x", generatedAtTime: CREATED_AT, content: "in the second", accessLevel: Access.unrestricted });
			expect(await store.get("x", "content", GRAPH)).toBe("in the first");
			expect(await store.get("x", "content", OTHER)).toBe("in the second");
		});

		it("reads a record's value from its own graph where the predicate's quads across graphs are fewer than the record's quads", async () => {
			// The record in the first graph holds more quads than the predicate holds across both graphs, so an engine that reads
			// through the smallest index reads the predicate's, which holds the second graph's newer quad of the same subject.
			await store.merge({
				"@type": GRAPH,
				id: "y",
				generatedAtTime: CREATED_AT,
				content: "in the first",
				author: "did:example:a",
				status: "open",
				accessLevel: Access.unrestricted,
			});
			await store.merge({ "@type": OTHER, id: "y", generatedAtTime: CREATED_AT, content: "in the second", accessLevel: Access.unrestricted });
			expect(await store.get("y", "content", GRAPH)).toBe("in the first");
			expect((await store.query({ subject: "y", predicate: "content", namedGraph: GRAPH })).map(({ object }) => object)).toEqual(["in the first"]);
		});

		it("returns undefined and an empty list for a subject it doesn't hold", async () => {
			expect(await store.get("missing", "content", GRAPH)).toBeUndefined();
			expect(await store.query({ subject: "missing", namedGraph: GRAPH })).toEqual([]);
		});

		it(
			keyed ? "matches a pattern by its key, and refuses one without a key or a read of every quad" : "matches a pattern on any of subject, predicate, object and named graph",
			async () => {
				await store.merge({ "@type": GRAPH, id: "a", generatedAtTime: CREATED_AT, content: "one", accessLevel: Access.unrestricted });
				await store.merge({ "@type": GRAPH, accessLevel: Access.unrestricted, "@id": "a", author: "did:example:a" });
				await store.merge({ "@type": OTHER, id: "b", generatedAtTime: CREATED_AT, content: "one", accessLevel: Access.unrestricted });
				expect((await store.query({ subject: "a", predicate: "author" })).length).toBe(1);
				expect((await store.query({ subject: "b", namedGraph: OTHER, predicate: "content" })).length).toBe(1);
				if (keyed) {
					await expect(store.query({ predicate: "content" })).rejects.toThrow(keyed.unkeyedRefusal({ predicate: "content" }));
					await expect(store.query({ object: "one" })).rejects.toThrow(keyed.unkeyedRefusal({ object: "one" }));
					await expect(store.all()).rejects.toThrow(keyed.wholeReadRefusal);
					return;
				}
				expect((await store.query({ predicate: "content" })).length).toBe(2);
				expect((await store.query({ object: "one" })).length).toBe(2);
				expect((await store.query({ namedGraph: OTHER, predicate: "content" })).length).toBe(1);
			},
		);

		it("reads the records whose relation reaches a record, by that record's id", async () => {
			await store.merge({ "@type": ISSUE, id: "i1", generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted });
			await store.merge({ "@type": MEMO, id: "c1", generatedAtTime: CREATED_AT, content: "about it", accessLevel: Access.unrestricted });
			await store.merge({ "@type": MEMO, id: "c2", generatedAtTime: CREATED_AT, content: "about something else", accessLevel: Access.unrestricted });
			await store.merge({ "@type": MEMO, accessLevel: Access.unrestricted, "@id": "c1", [ABOUT]: referenceTo(ISSUE, "i1") });
			expect((await store.query({ predicate: ABOUT, object: "i1", namedGraph: MEMO })).map((q) => q.subject)).toEqual(["c1"]);
		});

		it("holds the edges an edge field's ids name: another value replaces them, a null and an empty list remove them, and a reference adds one", async () => {
			const memo = { "@type": MEMO, "@id": "c1", accessLevel: Access.unrestricted };
			const reached = async (relation: string) =>
				(await store.query({ subject: "c1", predicate: relation, namedGraph: MEMO }))
					.filter(({ objectType }) => objectType !== undefined)
					.map(({ object }) => object)
					.sort();
			await store.merge({ ...memo, generatedAtTime: CREATED_AT, [IN_REPLY_TO]: "i1", [CITES]: ["i1", "i2"] });
			expect([await reached(IN_REPLY_TO), await reached(CITES)]).toEqual([["i1"], ["i1", "i2"]]);
			const held = await store.readRecord({ label: MEMO, schema: MemoSchema }, "c1", AccessQuery.all);
			expect([held?.[IN_REPLY_TO], held?.[CITES]], "the field beside its edges").toEqual(["i1", ["i1", "i2"]]);
			await store.merge({ ...memo, [IN_REPLY_TO]: "i2", [CITES]: ["i2", "i3"] });
			expect([await reached(IN_REPLY_TO), await reached(CITES)], "the edges to the earlier values").toEqual([["i2"], ["i2", "i3"]]);
			await store.merge({ ...memo, [CITES]: [referenceTo(ISSUE, "i4")] });
			expect(await reached(CITES), "a reference states an edge beside the field's").toEqual(["i2", "i3", "i4"]);
			await store.merge({ ...memo, [IN_REPLY_TO]: null, [CITES]: [] });
			expect([await reached(IN_REPLY_TO), await reached(CITES)], "a cleared field").toEqual([[], []]);
			const wrote = await store.writeMany([
				{ verb: WRITE_VERB.merge, node: { ...memo, [IN_REPLY_TO]: "i1", [CITES]: ["i1"] } },
				{ verb: WRITE_VERB.merge, node: { ...memo, [IN_REPLY_TO]: null, [CITES]: ["i5"] } },
			]);
			expect(wrote.every(isWritten)).toBe(true);
			expect([await reached(IN_REPLY_TO), await reached(CITES)], "the units of one batch").toEqual([[], ["i5"]]);
		});

		describe("holds a reference in place of a record it doesn't hold yet", () => {
			// A reader reads a reference at its level, as it reads a record, and the suite's stores read at the unrestricted level.
			/** Writes the reference to an issue: its type, its id and its level alone. */
			const reference = (id: string, accessLevel: AccessLevel): Promise<string> => store.merge({ "@type": ISSUE, "@id": id, accessLevel });
			/** Writes an unrestricted issue whose edge declared a reference reaches the issue `whole`. */
			const partOf = async (part: string, whole: string): Promise<void> => {
				await store.merge({ "@type": ISSUE, id: part, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted, [PART_OF]: referenceTo(ISSUE, whole) });
			};
			/** Writes an unrestricted memo whose relation that requires a held target reaches the issue `issue`. */
			const about = (memo: string, issue: string): Promise<string> =>
				store.merge({ "@type": MEMO, id: memo, generatedAtTime: CREATED_AT, content: memo, accessLevel: Access.unrestricted, [ABOUT]: referenceTo(ISSUE, issue) });
			const wholeOf = async (part: string): Promise<unknown[]> => (await store.query({ subject: part, predicate: PART_OF, namedGraph: ISSUE })).map((q) => q.object);
			const issueIds = async (): Promise<unknown[]> => idsOf((await store.readRecords(query({ accessLevel: AccessQuery.all, label: ISSUE }))).vertices);

			it("doesn't read a reference as a record; an edge declared a reference reaches it, and an edge that requires a held target doesn't", async () => {
				await reference("r1", Access.unrestricted);
				expect(await store.versionOf({ label: ISSUE, id: "r1" }), "a reference has no version").toBeNull();
				expect(await store.readRecord({ label: ISSUE, schema: RecordSchema }, "r1", AccessQuery.all)).toBeUndefined();
				expect(await store.query({ subject: "r1", namedGraph: ISSUE })).toEqual([]);
				await partOf("p1", "r1");
				expect(await wholeOf("p1")).toEqual(["r1"]);
				expect(await issueIds()).toEqual(["p1"]);
				if (!copies) await expect(about("c1", "r1"), "a reference isn't a held target").rejects.toThrow("r1");
			});

			it("replaces a reference with the record a later write states, keeping each edge that reached it once", async () => {
				await reference("r1", Access.unrestricted);
				await partOf("p1", "r1");
				await store.merge({ "@type": ISSUE, id: "r1", generatedAtTime: CREATED_AT, status: "open", accessLevel: Access.unrestricted });
				expect(await store.versionOf({ label: ISSUE, id: "r1" })).not.toBeNull();
				expect((await store.readRecord({ label: ISSUE, schema: RecordSchema }, "r1", AccessQuery.all))?.status).toBe("open");
				expect(await wholeOf("p1")).toEqual(["r1"]);
				await expect(about("c1", "r1"), "the record is a held target").resolves.toBeDefined();
			});

			it.each([[[Access.unrestricted, Access.confidential]], [[Access.confidential, Access.unrestricted]]])(
				"writes a reference once, at the widest of the levels %s its writes state",
				async (levels) => {
					for (const level of levels) await reference("r1", level);
					expect(await store.query({ subject: "r1", namedGraph: ISSUE })).toEqual([]);
					const writer = callerAt({ held: actionsToReadAndWrite(Access.unrestricted, [Access.unrestricted]), principal: undefined });
					// A writer of unrestricted records alone removes it, which a store refuses of one held at a narrower level.
					await runInCall(writer, () => store.remove({ label: ISSUE, id: "r1", reference: true }));
					await partOf("p1", "r1");
					for (const level of levels) await reference("r1", level);
					expect(await wholeOf("p1"), "an unrestricted reader reads the edge to it").toEqual(["r1"]);
				},
			);

			it("removes a reference that no edge reaches, and keeps a reference an edge reaches and a record that replaced one", async () => {
				await reference("r1", Access.unrestricted);
				await partOf("p1", "r1");
				await store.remove({ label: ISSUE, id: "r1", reference: true });
				expect(await wholeOf("p1"), "an edge still reaches it, so it stays").toEqual(["r1"]);
				await store.remove({ label: ISSUE, id: "p1", edge: { rel: PART_OF, to: { label: ISSUE, id: "r1" } } });
				await store.remove({ label: ISSUE, id: "r1", reference: true });
				await store.merge({ "@type": ISSUE, id: "i1", generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted });
				await store.remove({ label: ISSUE, id: "i1", reference: true });
				expect((await issueIds()).toSorted()).toEqual(["i1", "p1"]);
			});
		});

		describe("how many records fall in each group, in each division of a span where the read states one", () => {
			const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
			const counts = { label: GRAPH, accessLevel: AccessQuery.all, groupBy: "status", filters: [] as TSearchCondition[] };
			const spanOf = (buckets: number) => ({ ...counts, span: { timeField: "generatedAtTime", from: at(0), to: at(60), buckets } });
			const held = async (records: Array<{ id: string; minute: number; status?: string }>): Promise<void> => {
				for (const r of records)
					await store.merge({ "@type": GRAPH, id: r.id, generatedAtTime: at(r.minute), accessLevel: Access.unrestricted, ...(r.status === undefined ? {} : { status: r.status }) });
			};

			// The result holds the stated count of buckets whatever the span holds, so a read of a decade reads as much as a
			// read of an hour. The two cases below hold a span with records and a span without records.
			it("returns the stated count of buckets, each counting its records by status", async () => {
				await held([
					{ id: "a", minute: 1, status: "passed" },
					{ id: "b", minute: 2, status: "failed" },
					{ id: "c", minute: 3, status: "passed" },
					{ id: "d", minute: 59, status: "passed" },
				]);
				const { buckets } = await store.density(spanOf(2));
				expect(buckets.length).toBe(2);
				expect(buckets[0]).toEqual({ passed: 2, failed: 1 });
				expect(buckets[1]).toEqual({ passed: 1 });
			});

			it("returns empty buckets for a span that doesn't hold a record", async () => {
				const { buckets } = await store.density(spanOf(3));
				expect(buckets).toEqual([{}, {}, {}]);
			});

			it("counts only what the filters name", async () => {
				await held([
					{ id: "a", minute: 1, status: "passed" },
					{ id: "b", minute: 2, status: "failed" },
				]);
				const { buckets } = await store.density({ ...spanOf(1), filters: [{ predicate: "status", operator: "eq", value: "failed" }] });
				expect(buckets[0]).toEqual({ failed: 1 });
			});

			it("leaves out what falls outside the span", async () => {
				await held([
					{ id: "before", minute: -10, status: "passed" },
					{ id: "inside", minute: 30, status: "passed" },
					{ id: "after", minute: 120, status: "passed" },
				]);
				const { buckets } = await store.density(spanOf(1));
				expect(buckets[0]).toEqual({ passed: 1 });
			});

			it("counts every record of each group in one bucket where the read states no span, a record without the field under the empty group", async () => {
				await held([
					{ id: "before", minute: -10, status: "passed" },
					{ id: "inside", minute: 30, status: "failed" },
					{ id: "after", minute: 120, status: "passed" },
					{ id: "unstated", minute: 5 },
				]);
				expect((await store.density(counts)).buckets).toEqual([{ passed: 2, failed: 1, "": 1 }]);
			});

			it("counts at each level the records a read at that level returns", async () => {
				await held([{ id: "published", minute: 1, status: "passed" }]);
				await store.merge({ "@type": GRAPH, id: "kept", generatedAtTime: at(2), accessLevel: Access.confidential, status: "failed" });
				expect((await store.density({ ...counts, accessLevel: AccessQuery.unrestricted })).buckets).toEqual([{ passed: 1 }]);
				for (const accessLevel of AccessQueryLevelSchema.options) {
					const { vertices } = await store.readRecords(query({ label: GRAPH, accessLevel }));
					expect((await store.density({ ...counts, accessLevel })).buckets, accessLevel).toEqual([Object.fromEntries(vertices.map(({ status }) => [status, 1]))]);
				}
			});
		});

		it("removes what a pattern names, and doesn't remove another quad", async () => {
			await store.merge({ "@type": GRAPH, id: "a", generatedAtTime: CREATED_AT, content: "one", accessLevel: Access.unrestricted });
			await store.merge({ "@type": GRAPH, id: "b", generatedAtTime: CREATED_AT, content: "two", accessLevel: Access.unrestricted });
			await store.merge({ "@type": OTHER, id: "c", generatedAtTime: CREATED_AT, content: "three", accessLevel: Access.unrestricted });
			await store.remove({ label: GRAPH, id: "a" });
			expect(await store.get("a", "content", GRAPH), "the named quad is removed").toBeUndefined();
			expect(await store.get("b", "content", GRAPH), "another quad is unchanged").toBe("two");
			expect(await store.get("c", "content", OTHER)).toBe("three");
		});

		it(discards ? "discards one named graph, or every graph" : "keeps every graph after a clear of one named graph", async () => {
			await store.merge({ "@type": GRAPH, id: "a", generatedAtTime: CREATED_AT, content: "one", accessLevel: Access.unrestricted });
			await store.merge({ "@type": OTHER, id: "c", generatedAtTime: CREATED_AT, content: "three", accessLevel: Access.unrestricted });
			await store.clear(GRAPH);
			if (!discards) {
				expect(await store.get("a", "content", GRAPH), "the cleared graph").toBe("one");
				return;
			}
			expect(await store.get("a", "content", GRAPH), "the cleared graph").toBeUndefined();
			expect(await store.get("c", "content", OTHER), "and the other graph is held").toBe("three");
			await store.clear();
			expect(await store.all()).toEqual([]);
		});

		describe("samples each type's records in the order of their containment", () => {
			const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
			/** Writes an unrestricted record of `label` generated at `minute`. */
			const hold = (label: string, id: string, minute: number): Promise<string> =>
				store.merge({ "@type": label, id, generatedAtTime: at(minute), accessLevel: Access.unrestricted });
			/** Writes the edge from an issue to the issue that contains it. The type declares the edge a reference, so a store that keeps
			 *  edges strictly holds a reference in place of an issue it doesn't hold. */
			const partOf = (part: string, whole: string): Promise<string> =>
				store.merge({ "@type": ISSUE, accessLevel: Access.unrestricted, "@id": part, [PART_OF]: referenceTo(ISSUE, whole) });

			it("holds each issue after the issue it is part of, the issues with parts before the leaves, and counts the parts it leaves out under each", async () => {
				const parts = { "part-1": { minute: 1, leaves: [2, 3, 4] }, "part-2": { minute: 5, leaves: [6, 7, 8] } };
				await hold(ISSUE, "whole", 0);
				for (const [part, { minute, leaves }] of Object.entries(parts)) {
					await hold(ISSUE, part, minute);
					for (const leaf of leaves) await hold(ISSUE, `leaf-${leaf}`, leaf);
				}
				for (const [part, { leaves }] of Object.entries(parts)) {
					await partOf(part, "whole");
					for (const minute of leaves) await partOf(`leaf-${minute}`, part);
				}
				for (const minute of [1, 2, 3, 4, 5]) await hold(MEMO, `c${minute}`, minute);
				const { clusters } = await store.getClusteredQuads({ perTypeLimit: 4, accessLevel: Access.unrestricted, records: "drawn" });
				expect(
					clusters.find((cluster) => cluster.type === ISSUE),
					"the whole, its parts by the declared sort, then the latest leaf",
				).toMatchObject({ sampledSubjects: ["whole", "part-2", "part-1", "leaf-8"], omittedCount: 5, omittedUnder: { "part-1": 3, "part-2": 2 } });
				const notes = clusters.find((cluster) => cluster.type === MEMO);
				expect(notes, "a type without parts in its declared sort, the latest first").toMatchObject({ sampledSubjects: ["c5", "c4", "c3", "c2"], omittedCount: 1 });
				expect(notes?.omittedUnder).toBeUndefined();
			});

			it("reads a sample in parts, whose records, edges and counts of what is left out are those of the sample read at once", async () => {
				const parents = { "part-1": "whole", "part-2": "whole", "leaf-1": "part-1", "leaf-2": "part-1", "leaf-3": "part-2", "leaf-4": "part-2", "leaf-5": "part-2" };
				await hold(ISSUE, "whole", 0);
				for (const [at, part] of Object.keys(parents).entries()) await hold(ISSUE, part, at + 1);
				for (const [part, whole] of Object.entries(parents)) await partOf(part, whole);
				const read = async (perTypeLimit: number, offset?: number) => {
					const { quads, clusters } = await store.getClusteredQuads({ perTypeLimit, offset, types: [ISSUE], accessLevel: Access.unrestricted, records: "drawn" });
					const cluster = clusters.find(({ type }) => type === ISSUE);
					const edges = quads.filter(({ objectType }) => objectType !== undefined).map(({ subject, predicate, object }) => [subject, predicate, object].join(" "));
					return { subjects: cluster?.sampledSubjects ?? [], total: cluster?.totalCount, omittedUnder: cluster?.omittedUnder, edges };
				};
				const whole = await read(10);
				const parts = [await read(3), await read(3, 3), await read(3, 6)];
				expect(
					parts.flatMap(({ subjects }) => subjects),
					"each record in one part, in the order of the sample",
				).toEqual(whole.subjects);
				expect(parts.flatMap(({ edges }) => edges).sort(), "each edge with the record that states it, whichever part holds its other end").toEqual(whole.edges.sort());
				expect(
					parts.map(({ omittedUnder }) => omittedUnder),
					"what the parts so far leave out under a record of an earlier part",
				).toEqual([{ "part-1": 2, "part-2": 3 }, { "part-1": 2 }, undefined]);
				expect(parts.map(({ total }) => total)).toEqual([8, 8, 8]);
			});

			/** Writes the memo `id`, which cites the issues `cited` and is about the issues `about`. */
			const cite = (id: string, cited: readonly string[], about: readonly string[] = []) => {
				const edges = { [CITES]: cited.map((issue) => referenceTo(ISSUE, issue)), [ABOUT]: about.map((issue) => referenceTo(ISSUE, issue)) };
				return store.merge({ "@type": MEMO, id, generatedAtTime: at(1), accessLevel: Access.unrestricted, ...edges });
			};
			/** Reads the memos' sample at `level`: the relations of the edges it states of a memo, and what it leaves out of each. */
			const memosAt = (level: Visibility) =>
				runReadingAt(level, async () => {
					const { quads, clusters } = await store.getClusteredQuads({ perTypeLimit: 10, types: [MEMO], accessLevel: AccessQuery.all, records: "drawn" });
					const relationsOf = (id: string) => quads.filter(({ subject, objectType }) => subject === id && objectType !== undefined).map(({ predicate }) => predicate);
					return { relationsOf, omittedEdges: clusters.find(({ type }) => type === MEMO)?.omittedEdges };
				});
			/** Returns how many edges the sample states of a memo that was written without one: a store may state the edge to the activity that wrote it. */
			const edgesWithoutOne = async (): Promise<number> => {
				await cite("without", []);
				return (await memosAt(Access.unrestricted)).relationsOf("without").length;
			};

			it("states of each record the first edges in the order of their relations, up to the limit, and counts those it leaves out under a record with more", async () => {
				const issues = Array.from({ length: OUTGOING_EDGE_LIMIT }, (_, n) => `i${n}`);
				for (const id of issues) await hold(ISSUE, id, 0);
				const without = await edgesWithoutOne();
				await cite("over", issues, ["i0", "i1"]);
				await cite("at", issues.slice(without));
				const { relationsOf, omittedEdges } = await memosAt(Access.unrestricted);
				expect(relationsOf("at")).toHaveLength(OUTGOING_EDGE_LIMIT);
				expect(relationsOf("over"), "the relations in their order").toEqual(issues.map(() => CITES));
				expect(omittedEdges).toEqual({ over: 2 + without });
			});

			it("states the edges that place a record before its others, so a record with more than the limit keeps the whole it is part of and what it replies to", async () => {
				const issues = Array.from({ length: OUTGOING_EDGE_LIMIT }, (_, n) => `i${n}`);
				for (const id of issues) await hold(ISSUE, id, 0);
				const without = await edgesWithoutOne();
				const edges = { [CITES]: issues.map((issue) => referenceTo(ISSUE, issue)), [PART_OF]: referenceTo(ISSUE, "i0"), [IN_REPLY_TO]: "i1" };
				await store.merge({ "@type": MEMO, id: "placed", generatedAtTime: at(1), accessLevel: Access.unrestricted, ...edges });
				const { relationsOf, omittedEdges } = await memosAt(Access.unrestricted);
				const relations = relationsOf("placed");
				expect(relations).toHaveLength(OUTGOING_EDGE_LIMIT);
				expect(new Set(relations)).toEqual(new Set([PART_OF, IN_REPLY_TO, CITES]));
				expect(omittedEdges).toEqual({ placed: 2 + without });
			});

			it("states of each record of a page its first edges, up to the limit, and counts those the page leaves out of a record with more by the record's @id", async () => {
				const issues = Array.from({ length: OUTGOING_EDGE_LIMIT + 3 }, (_, n) => `i${n}`);
				for (const id of issues) await hold(ISSUE, id, 0);
				await cite("without", []);
				await cite("at", issues.slice(0, OUTGOING_EDGE_LIMIT));
				await cite("over", issues);
				await cite("more", issues, ["i0", "i1"]);
				const page = await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO }));
				const statedOf = (id: string) => {
					const vertex = page.vertices.find((one) => readIdOf(one) === id);
					return { edges: [CITES, ABOUT].flatMap((relation) => referencedIds(vertex?.[relation])).length, leftOut: page.omittedEdges?.[String(vertex?.[NODE_KEY.id])] ?? 0 };
				};
				// A store may state the edge to the activity that wrote a record, which a record with the limit's count of other edges then holds beyond the limit.
				const written = statedOf("at").leftOut;
				expect(statedOf("without")).toEqual({ edges: 0, leftOut: 0 });
				expect([statedOf("over").leftOut, statedOf("more").leftOut], "the count beyond the limit").toEqual([3 + written, 5 + written]);
				for (const id of ["at", "over", "more"]) {
					expect(statedOf(id).edges, `${id} states no more than the limit`).toBeLessThanOrEqual(OUTGOING_EDGE_LIMIT);
					expect(statedOf(id).edges, `${id} states the limit's count`).toBeGreaterThanOrEqual(OUTGOING_EDGE_LIMIT - written);
				}
				expect(Object.keys(page.omittedEdges ?? {}), "a record within the limit states no count").toHaveLength(written === 0 ? 2 : 3);
			});

			it.runIf(bounds)("counts no edge to a record the caller doesn't read among those it leaves out", async () => {
				const issues = Array.from({ length: OUTGOING_EDGE_LIMIT + 1 }, (_, n) => `i${n}`);
				for (const id of issues) await hold(ISSUE, id, 0);
				const unread = ["unread-1", "unread-2"];
				for (const id of unread) await store.merge({ "@type": ISSUE, id, generatedAtTime: at(0), accessLevel: Access.confidential });
				const without = await edgesWithoutOne();
				await cite("citing", [...issues, ...unread]);
				expect((await memosAt(Access.unrestricted)).omittedEdges).toEqual({ citing: 1 + without });
				expect((await memosAt(Access.confidential)).omittedEdges).toEqual({ citing: 1 + without + unread.length });
			});

			it.runIf(bounds)("states nothing of a record the caller doesn't read in any part of a sample: not its edges, nor an edge to it, nor its count", async () => {
				for (const [minute, id] of ["whole", "read"].entries()) await hold(ISSUE, id, minute);
				await store.merge({ "@type": ISSUE, id: "unread", generatedAtTime: at(2), accessLevel: Access.confidential, [PART_OF]: referenceTo(ISSUE, "whole") });
				await partOf("whole", "unread");
				await partOf("read", "whole");
				const parts = await runReadingAt(Access.unrestricted, () =>
					Promise.all([0, 1, 2].map((offset) => store.getClusteredQuads({ perTypeLimit: 1, offset, types: [ISSUE], accessLevel: AccessQuery.all, records: "drawn" }))),
				);
				expect(JSON.stringify(parts)).not.toContain("unread");
				expect(parts.map(({ clusters }) => clusters.find(({ type }) => type === ISSUE)).map((cluster) => [cluster?.totalCount, cluster?.omittedUnder])).toEqual([
					[2, { whole: 1 }],
					[2, undefined],
					[2, undefined],
				]);
			});

			it("states every field of a record it samples whole, a body's text among them, for a reader that opens the record from its own copy", async () => {
				await store.merge({ "@type": POST, id: "p1", name: "Post p1", generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted, ...bodyOfPost("p1", "the text of its body") });
				const { quads } = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: AccessQuery.all, records: "whole" });
				const stated = (label: string, field: string) => quads.find(({ namedGraph, predicate }) => namedGraph === label && predicate === field)?.object;
				expect([stated(POST, LinkRelations.NAME.rel), stated(BODY_LABEL, LinkRelations.CONTENT.rel)]).toEqual(["Post p1", "the text of its body"]);
			});

			it("holds an issue whose containment doesn't reach an issue the store holds, or returns to itself, after every issue of the held hierarchy", async () => {
				for (const [id, minute] of Object.entries({ part: 1, top: 2, leaf: 3, "loop-a": 4, "loop-b": 5 })) await hold(ISSUE, id, minute);
				await partOf("part", "absent");
				for (const [part, whole] of Object.entries({ leaf: "top", "loop-a": "loop-b", "loop-b": "loop-a" })) await partOf(part, whole);
				const { clusters } = await store.getClusteredQuads({ perTypeLimit: 10, accessLevel: Access.unrestricted, records: "drawn" });
				expect(
					clusters.find((cluster) => cluster.type === ISSUE)?.sampledSubjects,
					"the held hierarchy, then the loop's issues with parts, then the part of an absent issue",
				).toEqual(["top", "leaf", "loop-b", "loop-a", "part"]);
			});
		});

		describe("reads records through readRecords", () => {
			/** Writes notes that state one time and the issue they reach. A note is unrestricted unless `privately` names it. */
			const held = async (notes: readonly string[], privately: readonly string[] = []): Promise<void> => {
				await store.merge({ "@type": ISSUE, id: "i1", generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted });
				for (const id of notes)
					await store.merge({ "@type": MEMO, id, generatedAtTime: CREATED_AT, status: "open", accessLevel: privately.includes(id) ? Access.confidential : Access.unrestricted });
			};
			/** Writes an edge from a note to the issue. */
			const relate = (from: string, relation: string): Promise<string> =>
				store.merge({ "@type": MEMO, accessLevel: Access.unrestricted, "@id": from, [relation]: referenceTo(ISSUE, "i1") });

			it("refuses a read without a bound, a bound that isn't one closed object, and a bound outside 1 to MAX_PAGE_ROWS, and a count ceiling above COUNT_CEILING", async () => {
				expect(GraphQuerySchema.safeParse({ label: MEMO, accessLevel: AccessQuery.all }).success, "a read states its bound").toBe(false);
				expect(GraphQuerySchema.safeParse({ label: MEMO, accessLevel: AccessQuery.all, bound: { limit: 1 } }).success, "a bound states what it counts").toBe(false);
				expect(GraphQuerySchema.safeParse({ label: MEMO, accessLevel: AccessQuery.all, bound: { ...pageBound(1), offset: 0 } }).success, "a bound is closed").toBe(false);
				expect(GraphQuerySchema.safeParse({ label: MEMO, accessLevel: AccessQuery.all, limit: 1 }).success, "a read states its bound in one object").toBe(false);
				for (const size of OUTSIDE_BOUNDS)
					for (const bound of [pageBound(size), typeBound(size)]) {
						expect(GraphQuerySchema.safeParse({ label: MEMO, accessLevel: AccessQuery.all, bound }).success, `the schema refuses a bound of ${size} per ${bound.per}`).toBe(false);
						// A store bounds a read a caller hands it unparsed by the same rule, and refuses it with the field and the issue.
						const refused = await store.readRecords({ accessLevel: AccessQuery.all, label: MEMO, bound }).then(
							() => undefined,
							(err: unknown) => carriedRefusal(err),
						);
						expect(refused, `the store refuses a bound of ${size} per ${bound.per}`).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid }, remedy: { do: REMEDY.edit } });
					}
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, countTo: COUNT_CEILING + 1 }))).rejects.toThrow(countToRefusal(COUNT_CEILING + 1));
			});

			it("states saturated where the count stops at countTo, and the page's count with skipCount", async () => {
				await held(["c1", "c2", "c3"]);
				const stopped = await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, countTo: 2 }));
				expect({ total: stopped.total, saturated: stopped.saturated }).toEqual({ total: 2, saturated: true });
				expect(stopped.vertices.length, "the count doesn't bound the page").toBe(3);
				const skipped = await store.readRecords(bounded({ accessLevel: AccessQuery.all, label: MEMO, skipCount: true }, pageBound(2)));
				expect({ total: skipped.total, saturated: skipped.saturated }).toEqual({ total: 2, saturated: true });
			});

			it("refuses a read without a label, term, reference or named records, a filter without a label, and a type it doesn't hold", async () => {
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all }))).rejects.toThrow(NOTHING_NAMED);
				const unlabelled = query({ accessLevel: AccessQuery.all, references: { label: ISSUE, id: "i1" }, filters: [{ predicate: "status", operator: "eq", value: "open" }] });
				await expect(store.readRecords(unlabelled)).rejects.toThrow(UNLABELLED_COMPARE_REFUSAL);
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, label: "Unheld" }))).rejects.toThrow(notHeldTypeRefusal("Unheld", HELD_TYPES));
			});

			it("refuses a filter on a field the type doesn't compare, and a sort on a field it doesn't declare a sort for, naming what it reads by", async () => {
				const compared = ["accessLevel", "generatedAtTime", "id", "status", ABOUT, MENTIONS, AUDIENCE, ADDRESSED_TO, IN_REPLY_TO, CITES];
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, filters: [{ predicate: "author", operator: "eq", value: "a" }] }))).rejects.toThrow(
					undeclaredRefusal(READ_RECORDS, MEMO, ["author"], compared, []),
				);
				// A filter compares status, and the type doesn't declare a sort for it, so a read doesn't order by it.
				for (const field of ["author", "status"])
					await expect(store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, sortBy: field }))).rejects.toThrow(
						unsortedRefusal(MEMO, field, ["generatedAtTime"], []),
					);
			});

			it.each<[TSelfOrdered, Omit<TGraphQueryFieldsInput, "accessLevel">]>([
				["textQuery", { label: MEMO, textQuery: "harbour" }],
				["references", { label: MEMO, references: { label: ISSUE, id: "i1" } }],
				["referencedBy", { label: ISSUE, referencedBy: { label: MEMO, id: "c1" } }],
			])("refuses a sort of the records that %s selects, whose order it states itself", async (selection, selecting) => {
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, ...selecting, sortBy: "generatedAtTime" }))).rejects.toThrow(
					selfOrderedRefusal(selection, "generatedAtTime"),
				);
			});

			it("refuses a relation compared by an operator other than eq or in, and a relation the store doesn't hold", async () => {
				const compared = query({ accessLevel: AccessQuery.all, label: MEMO, filters: [{ predicate: ABOUT, operator: "gt", value: "i1" }] });
				await expect(store.readRecords(compared)).rejects.toThrow(relationOperatorRefusal(MEMO, ABOUT, "gt"));
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, references: { label: ISSUE, id: "i1", via: ["unheld"] } }))).rejects.toThrow(
					unheldRelationStart(["unheld"]),
				);
			});

			if (hooks.nature?.searches !== true)
				it("refuses a term, and names the filter, relation and id routes that reach the type", async () => {
					await expect(store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, textQuery: "open" }))).rejects.toThrow(
						unsearchingRefusal(MEMO, readDeclarationsOf(CONFORMANCE_DOMAINS).of(MEMO)),
					);
				});

			it("orders records of one time by id, so a read a record at a time returns each once, in the same order twice", async () => {
				await held(["c2", "c3", "c1"]);
				const walk = async (): Promise<unknown[]> => {
					const ids: unknown[] = [];
					for (const offset of [0, 1, 2]) {
						const page = await store.readRecords(bounded({ accessLevel: AccessQuery.all, label: MEMO, sortOrder: "asc", offset }, pageBound(1)));
						expect(page.order.at(-1), "the last key orders by the record's id").toEqual({ key: "@id", order: "asc" });
						ids.push(...idsOf(page.vertices));
					}
					return ids;
				};
				expect(await walk()).toEqual(["c1", "c2", "c3"]);
				expect(await walk()).toEqual(["c1", "c2", "c3"]);
			});

			it("states the position of a record among every record a read returns, past the page and in its order, and none for one it doesn't return", async () => {
				await held(["c2", "c3", "c1"]);
				await store.merge({ "@type": MEMO, id: "c4", generatedAtTime: "2026-01-01T00:00:00.000Z", status: "done", accessLevel: Access.unrestricted });
				const placed = async (placing: string, stated: Partial<TGraphQueryFieldsInput> = {}): Promise<number | undefined> =>
					(await store.readRecords(bounded({ accessLevel: AccessQuery.all, label: MEMO, sortOrder: "asc", placing, ...stated }, pageBound(1)))).placed;
				const open: Partial<TGraphQueryFieldsInput> = { filters: [{ predicate: "status", operator: "eq", value: "open" }] };
				expect(await placed("c3", open)).toBe(2);
				expect(await placed("c3", { ...open, sortOrder: "desc" }), "in the read's direction").toBe(0);
				expect(await placed("c4", open), "a record the filters leave out").toBeUndefined();
				expect(await placed("c3", { ...open, countTo: 2 }), "a record past the read's ceiling").toBeUndefined();
				expect(await placed("absent")).toBeUndefined();
				await store.merge({ "@type": MEMO, id: "c0", generatedAtTime: "2026-01-01T00:00:00.000Z", status: "open", accessLevel: Access.confidential });
				expect(await placed("c0", { accessLevel: AccessQuery.unrestricted }), "a record the read's level leaves out").toBeUndefined();
				expect(await placed("c1", { accessLevel: AccessQuery.unrestricted }), "a record the read leaves out doesn't move the ones after it").toBe(0);
				expect(await placed("c1", { named: ["c3", "absent", "c1"], sortOrder: undefined }), "in the order of the names a read states").toBe(1);
				expect(await placed("c1", { named: ["c3", "absent", "c1"], sortBy: "generatedAtTime" })).toBe(0);
				await expect(placed("c1", { textQuery: "open", label: undefined })).rejects.toThrow(placingStatedRefusal([WITHOUT_LABEL_STATED, "textQuery"]));
			});

			it("walks two pages with readInPages and returns every record once, with the last page's count", async () => {
				await held(["c2", "c3", "c1"]);
				const read = ({ offset }: { offset: number }, limit: number) =>
					store.readRecords(bounded({ accessLevel: AccessQuery.all, label: MEMO, sortOrder: "asc", offset }, pageBound(limit)));
				const walked = await readInPages(read, { offset: 0 }, MAX_PAGE_ROWS, 2);
				expect(idsOf(walked.vertices)).toEqual(["c1", "c2", "c3"]);
				expect({ total: walked.total, saturated: walked.saturated }).toEqual({ total: 3, saturated: false });
				await expect(readInPages(read, { offset: 0 }, Number.POSITIVE_INFINITY, 2), "a read without a bound").rejects.toThrow(readInPagesCountRefusal(Number.POSITIVE_INFINITY));
			});

			it("walks pages after ids from the empty id with readInPages, in the order of the ids on every page, whatever the records' times", async () => {
				for (const [id, minute] of [
					["c1", 3],
					["c2", 2],
					["c3", 1],
				] as const)
					await store.merge({ "@type": MEMO, id, generatedAtTime: `2026-01-01T00:0${minute}:00.000Z`, status: "open", accessLevel: Access.unrestricted });
				const read = ({ after }: { after: string }, limit: number) =>
					store.readRecords(bounded({ accessLevel: AccessQuery.all, label: MEMO, sortOrder: "asc", after, skipCount: true }, pageBound(limit)));
				const walked = await readInPages(read, { after: "", cursorOf: readIdOf }, MAX_PAGE_ROWS, 2);
				expect(idsOf(walked.vertices)).toEqual(["c1", "c2", "c3"]);
			});

			it("reads named records in the order named, and leaves out an id it doesn't hold", async () => {
				await held(["c1", "c2", "c3"]);
				const page = await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, named: ["c3", "absent", "c1"] }));
				expect(idsOf(page.vertices)).toEqual(["c3", "c1"]);
				expect(page.order.map(({ key }) => key)).toEqual(["named", "@id"]);
			});

			it("reads named records in the order of a stated sort, a page at a time", async () => {
				for (const [id, minute] of [
					["c1", 2],
					["c2", 0],
					["c3", 1],
				])
					await store.merge({ "@type": MEMO, id, generatedAtTime: `2026-01-01T00:0${minute}:00.000Z`, status: "open", accessLevel: Access.unrestricted });
				const named = { accessLevel: AccessQuery.all, label: MEMO, named: ["c1", "absent", "c3"], sortBy: "generatedAtTime" };
				const earliest = await store.readRecords(query({ ...named, sortOrder: "asc" }));
				expect(idsOf(earliest.vertices)).toEqual(["c3", "c1"]);
				expect(earliest.order.map(({ key }) => key)).toEqual(["generatedAtTime", "@id"]);
				expect(idsOf((await store.readRecords(query(named))).vertices), "the latest first where the read states no direction").toEqual(["c1", "c3"]);
				const second = await store.readRecords(bounded({ ...named, sortOrder: "asc", offset: 1 }, pageBound(1)));
				expect(idsOf(second.vertices)).toEqual(["c1"]);
				expect(second.total).toBe(2);
			});

			it("fills a page of named records with those the read returns, in the order of their names, so its pages and its count agree", async () => {
				await held(["c1", "c2", "c3"]);
				await store.merge({ "@type": MEMO, id: "c2", status: "done", accessLevel: Access.unrestricted });
				const named: TGraphQueryFieldsInput = {
					accessLevel: AccessQuery.all,
					label: MEMO,
					named: ["absent", "c3", "c2", "c1"],
					filters: [{ predicate: "status", operator: "eq", value: "open" }],
				};
				const pages = await Promise.all([0, 1].map((offset) => store.readRecords(bounded({ ...named, offset }, pageBound(1)))));
				expect(pages.map(({ vertices, total }) => [...idsOf(vertices), total])).toEqual([
					["c3", 2],
					["c1", 2],
				]);
			});

			it("reads references in both directions, and counts a record two relations reach once, with both in _via", async () => {
				await held(["c1", "c2"]);
				await relate("c1", ABOUT);
				await relate("c1", MENTIONS);
				await relate("c2", ABOUT);
				const referencing = await store.readRecords(query({ accessLevel: AccessQuery.all, references: { label: ISSUE, id: "i1" } }));
				expect(idsOf(referencing.vertices)).toEqual(["c1", "c2"]);
				expect(referencing.total).toBe(2);
				expect(referencing.vertices.map((vertex) => vertex[VIA_FIELD])).toEqual([[ABOUT, MENTIONS], [ABOUT]]);
				const through = await store.readRecords(query({ accessLevel: AccessQuery.all, references: { label: ISSUE, id: "i1", via: [MENTIONS] } }));
				expect(idsOf(through.vertices)).toEqual(["c1"]);
				const referenced = await store.readRecords(query({ accessLevel: AccessQuery.all, referencedBy: { label: MEMO, id: "c1", via: [ABOUT, MENTIONS] } }));
				expect(idsOf(referenced.vertices)).toEqual(["i1"]);
				expect(referenced.vertices[0]?.[VIA_FIELD]).toEqual([ABOUT, MENTIONS]);
			});

			it("reads the records several records reach in one read, each with the record and relation of each edge that reaches it", async () => {
				await held(["c1", "c2"]);
				await store.merge({ "@type": ISSUE, id: "i2", generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted });
				await relate("c1", ABOUT);
				await relate("c1", MENTIONS);
				await relate("c2", MENTIONS);
				await store.merge({ "@type": MEMO, accessLevel: Access.unrestricted, "@id": "c2", [ABOUT]: referenceTo(ISSUE, "i2") });
				const records = ["c2", "c1", "absent"].map((id) => ({ label: MEMO, id }));
				const reached = await store.readRecords(query({ accessLevel: AccessQuery.all, reachedFrom: { records, via: [ABOUT, MENTIONS] } }));
				expect(idsOf(reached.vertices), "a record two records reach, once").toEqual(["i1", "i2"]);
				expect(reached.total).toBe(2);
				expect(reached.order.map(({ key }) => key)).toEqual(["@type", "@id"]);
				expect(reached.vertices.map((vertex) => vertex[FROM_FIELD])).toEqual([
					[
						{ rel: ABOUT, label: MEMO, id: "c1" },
						{ rel: MENTIONS, label: MEMO, id: "c1" },
						{ rel: MENTIONS, label: MEMO, id: "c2" },
					],
					[{ rel: ABOUT, label: MEMO, id: "c2" }],
				]);
				const through = await store.readRecords(query({ accessLevel: AccessQuery.all, reachedFrom: { records, via: [ABOUT] } }));
				expect(through.vertices.map((vertex) => [vertex.id, vertex[FROM_FIELD]])).toEqual([
					["i1", [{ rel: ABOUT, label: MEMO, id: "c1" }]],
					["i2", [{ rel: ABOUT, label: MEMO, id: "c2" }]],
				]);
				const unheld = await store.readRecords(query({ accessLevel: AccessQuery.all, reachedFrom: { records: [{ label: MEMO, id: "absent" }] } }));
				expect({ vertices: unheld.vertices, total: unheld.total }, "the records a record the store doesn't hold reaches").toEqual({ vertices: [], total: 0 });
			});

			it(`refuses a read of the records more than ${MAX_REACHING_RECORDS} records reach, and a read that narrows or orders them`, async () => {
				const many = Array.from({ length: MAX_REACHING_RECORDS + 1 }, (_, n) => ({ label: MEMO, id: `c${n}` }));
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, reachedFrom: { records: many } }))).rejects.toThrow(
					reachingOverLimitRefusal(MAX_REACHING_RECORDS + 1),
				);
				await expect(store.readRecords(query({ accessLevel: AccessQuery.all, reachedFrom: { records: many.slice(0, 1) }, label: ISSUE, sortBy: "status" }))).rejects.toThrow(
					reachingStatedRefusal(["label", "sortBy"]),
				);
			});

			it("compares a relation filter by the id at the relation's other end", async () => {
				await held(["c1", "c2"]);
				await relate("c1", MENTIONS);
				const page = await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, filters: [{ predicate: MENTIONS, operator: "eq", value: "i1" }] }));
				expect(idsOf(page.vertices)).toEqual(["c1"]);
			});

			it("compares a relation filter by the relations it lists beneath its own, one the type doesn't declare among them, and refuses a relation that isn't beneath it", async () => {
				await held(["c1", "c2", "c3"]);
				await relate("c1", IN_REPLY_TO);
				await relate("c2", NARRATE);
				await relate("c3", CITES);
				const replying = (listed: Partial<TSearchCondition>) =>
					store.readRecords(
						query({ accessLevel: AccessQuery.all, label: MEMO, filters: [{ predicate: IN_REPLY_TO, operator: "eq", value: curieOf({ label: ISSUE, id: "i1" }), ...listed }] }),
					);
				expect(idsOf((await replying({})).vertices), "a filter that lists none").toEqual(["c1"]);
				expect(idsOf((await replying({ beneath: [NARRATE] })).vertices).sort()).toEqual(["c1", "c2"]);
				await expect(replying({ beneath: [CITES] })).rejects.toThrow(notBeneathRefusal(MEMO, CITES, IN_REPLY_TO));
			});

			/** Whether a case reads a record above the level its caller reads at, which a store that bounds its reads leaves out. */
			const inBoundingStore = it.runIf(bounds);

			inBoundingStore("leaves out of every read an edge to a record its caller doesn't read, and names a record it doesn't hold", async () => {
				await held(["c1"]);
				await store.merge({ "@type": ISSUE, id: "unread", generatedAtTime: CREATED_AT, accessLevel: Access.confidential });
				await store.merge({
					"@type": MEMO,
					"@id": "c1",
					accessLevel: Access.unrestricted,
					[CITES]: [referenceTo(ISSUE, "i1"), referenceTo(ISSUE, "unread"), referenceTo(ISSUE, "unheld")],
				});
				const read = { accessLevel: AccessQuery.all } as const;
				const cited = async () => ({
					record: referencedIds((await store.readRecords(query({ ...read, label: MEMO }))).vertices[0]?.[CITES]).sort(),
					reached: (await store.readRecords(query({ ...read, referencedBy: { label: MEMO, id: "c1", via: [CITES] } }))).vertices.map(readIdOf).sort(),
					quads: (await store.query({ subject: "c1", namedGraph: MEMO }))
						.filter(({ predicate, objectType }) => predicate === CITES && objectType === ISSUE)
						.map(({ object }) => object)
						.sort(),
				});
				const within = ["i1", "unheld"];
				expect(await runReadingAt(Access.unrestricted, cited), "a caller that reads unrestricted records").toEqual({ record: within, reached: within, quads: within });
				const every = ["i1", "unheld", "unread"];
				expect(await cited(), "a caller that reads every record").toEqual({ record: every, reached: every, quads: every });
			});

			it("states the edges of a relation that a read's fields name, whether the type declares the relation or the shared vocabulary holds it", async () => {
				await held(["c1"]);
				const relations = [ABOUT, NARRATE];
				for (const relation of relations) await relate("c1", relation);
				const [record] = (await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, named: ["c1"], fields: relations }))).vertices;
				expect(relations.map((relation) => referencedIds(record?.[relation]))).toEqual([["i1"], ["i1"]]);
			});

			inBoundingStore("names no record its caller doesn't read in a field that holds the ids of its edges' targets, in any read", async () => {
				const [unread, alsoUnread] = ["z-unread", "a-unread"];
				await held(["c1", "c2", "c3"]);
				for (const id of [unread, alsoUnread]) await store.merge({ "@type": ISSUE, id, generatedAtTime: CREATED_AT, accessLevel: Access.confidential });
				await store.merge({ "@type": MEMO, "@id": "c1", accessLevel: Access.unrestricted, [IN_REPLY_TO]: unread, [CITES]: ["i1", unread, "unheld"] });
				await store.merge({ "@type": MEMO, "@id": "c2", accessLevel: Access.unrestricted, [IN_REPLY_TO]: "unheld", [CITES]: [unread] });
				await store.merge({ "@type": MEMO, "@id": "c3", accessLevel: Access.unrestricted, [CITES]: [] });
				const verdict = (id: string, issue: string, cites: string[]) =>
					store.merge({ "@type": VERDICT, id, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted, [IN_REPLY_TO]: issue, [CITES]: cites });
				await verdict("v1", unread, [unread]);
				await verdict("v2", alsoUnread, ["i1", alsoUnread]);
				await verdict("v3", "i1", []);
				const all = { accessLevel: AccessQuery.all } as const;
				const typedVerdict = (id: string) => store.readRecord({ label: VERDICT, schema: VerdictSchema }, id, AccessQuery.all);
				const fieldsOf = (vertices: ReadonlyArray<Record<string, unknown>>) =>
					Object.fromEntries(
						vertices.map((vertex) => [vertex.id, Object.fromEntries([IN_REPLY_TO, CITES].filter((field) => field in vertex).map((field) => [field, vertex[field]]))]),
					);
				const reads = async () => ({
					records: fieldsOf([
						...(await store.readRecords(query({ ...all, label: MEMO, named: ["c1", "c2", "c3"] }))).vertices,
						...(await store.readRecords(query({ ...all, label: VERDICT }))).vertices,
					]),
					projected: fieldsOf((await store.readRecords(query({ ...all, label: MEMO, named: ["c1", "c2", "c3"], fields: [IN_REPLY_TO, CITES] }))).vertices),
					facts: [await store.get("c1", IN_REPLY_TO, MEMO), await store.get("c2", IN_REPLY_TO, MEMO)],
					quads: [...(await store.query({ subject: "c1", namedGraph: MEMO })), ...(await store.query({ subject: "v1", namedGraph: VERDICT }))],
					sample: (await store.getClusteredQuads({ ...all, perTypeLimit: PAGE_ROWS, records: "whole" })).quads,
					drawn: await store.getClusteredQuads({ ...all, perTypeLimit: 1, records: "drawn" }),
					groups: (await store.density({ ...all, label: VERDICT, groupBy: IN_REPLY_TO })).buckets,
					ordered: idsOf((await store.readRecords(query({ ...all, label: VERDICT, sortBy: IN_REPLY_TO, sortOrder: "asc" }))).vertices).filter((id) => id !== "v3"),
					typed: await Promise.all(["v1", "v3"].map((id) => typedVerdict(id).catch((err: unknown) => ({ message: errorDetail(err), ...carriedRefusal(err) })))),
				});
				const read = await runReadingAt(Access.unrestricted, reads);
				expect(read.records, "each field of the records").toEqual({
					c1: { [CITES]: ["i1", "unheld"] },
					c2: { [IN_REPLY_TO]: "unheld" },
					c3: {},
					v1: { [CITES]: [] },
					v2: { [CITES]: ["i1"] },
					v3: { [IN_REPLY_TO]: "i1", [CITES]: [] },
				});
				expect(read.projected, "each field a read projects").toEqual({ c1: { [CITES]: ["i1", "unheld"] }, c2: { [IN_REPLY_TO]: "unheld" }, c3: {} });
				expect(read.facts).toEqual([undefined, "unheld"]);
				expect(read.groups, "the groups of a count").toEqual([{ "": 2, i1: 1 }]);
				expect(read.ordered, "records whose issue the caller doesn't read, which its id doesn't order").toEqual(["v1", "v2"]);
				const { refused, remedy, message } = unreadReferenceRefused({ label: VERDICT, id: "v1" }, IN_REPLY_TO);
				expect(read.typed, "a record whose type requires a reference the caller doesn't read").toEqual([{ message, refused, remedy }, expect.objectContaining({ id: "v3" })]);
				for (const id of [unread, alsoUnread]) expect(JSON.stringify(read), "everything the caller read").not.toContain(id);
				const every = await reads();
				expect(every.records.c1, "a caller that reads every record").toEqual({ [IN_REPLY_TO]: unread, [CITES]: ["i1", unread, "unheld"] });
				expect(every.typed[0]).toMatchObject({ [IN_REPLY_TO]: unread });
				expect(every.ordered).toEqual(["v2", "v1"]);
			});

			describe("presents each record of a page as a card", () => {
				const BODY = "A body that runs past what its card shows of it";
				const post = (id: string, accessLevel: AccessLevel, fields: Record<string, unknown> = {}) =>
					store.merge({ "@type": POST, id, name: `Post ${id}`, generatedAtTime: CREATED_AT, accessLevel, ...fields });
				const mark = (id: string, name: string, of: string, fields: Record<string, unknown> = {}) =>
					store.merge({ "@type": MARK, id, name, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted, [ABOUT]: referenceTo(POST, of), ...fields });
				const cardsOf = async (fields: TGraphQueryFieldsInput): Promise<Record<string, TCardProjection>> => {
					const page = await store.readRecords(query({ present: READ_PRESENTATION.card, ...fields }));
					return Object.fromEntries(page.vertices.map((vertex) => [readIdOf(vertex), CardProjectionSchema.parse(vertex[CARD_KEY])]));
				};
				beforeEach(async () => {
					for (const [id, accessLevel] of [
						["i1", Access.unrestricted],
						["unread", Access.confidential],
					] as const)
						await store.merge({ "@type": ISSUE, id, content: `Issue ${id}`, generatedAtTime: CREATED_AT, accessLevel });
					await post("root", Access.unrestricted, bodyOfPost("root", BODY));
					await post("draft", Access.confidential);
					await post("reply", Access.unrestricted, {
						...bodyOfPost("reply", "short"),
						[IN_REPLY_TO]: [referenceTo(POST, "root"), referenceTo(POST, "draft"), referenceTo(POST, "unheld")],
						[ADDRESSED_TO]: [referenceTo(ISSUE, "i1"), referenceTo(ISSUE, "unread"), referenceTo(ISSUE, "unheld")],
					});
					await mark("k1", "star", "root");
					await mark("k2", "star", "root");
					await mark("k3", "flag", "root");
					await mark("k4", "star", "root", { accessLevel: Access.confidential });
					await mark("k5", "flag", "root", { invalidatedAtTime: CREATED_AT });
				});
				const parent = (id: string, displayLabel: string) => ({ id, persistedAs: POST, rel: IN_REPLY_TO, edgeLabel: IN_REPLY_TO, displayLabel });
				const issue = (id: string) => ({ id, persistedAs: ISSUE, displayLabel: `Issue ${id}` });
				/** A record the store holds only a reference to has no field that titles it, so its id does. */
				const unheld = { id: "unheld", displayLabel: "unheld" };

				it("with the start of its body, the titles of the records its edges reach, the records it threads under, and the count of the records that reach it", async () => {
					const { root, reply, draft } = await cardsOf({ accessLevel: AccessQuery.all, label: POST });
					expect(root).toEqual({
						body: { text: BODY.slice(0, POST_PREVIEW_CHARS), mediaType: MEDIA_TYPE.markdown, truncated: true, totalChars: BODY.length },
						refs: { [ADDRESSED_TO]: [] },
						threadParents: [],
						threadParentsTruncated: false,
						tallies: {
							[MARKS_TALLY]: {
								total: 4,
								saturated: false,
								buckets: [
									{ key: "star", count: 3 },
									{ key: "flag", count: 1 },
								],
							},
							[IN_REPLY_TO]: { total: 1 },
						},
					});
					expect(reply?.body).toEqual({ text: "short", mediaType: MEDIA_TYPE.markdown, truncated: false, totalChars: 5 });
					expect(reply?.refs[ADDRESSED_TO]).toEqual([issue("i1"), issue("unread"), { ...unheld, persistedAs: ISSUE }]);
					expect(reply?.threadParents, "the records it threads under, by id").toEqual([parent("draft", "Post draft"), parent("root", "Post root"), parent("unheld", "unheld")]);
					expect(draft, "a record without a body, an edge or a mark").toMatchObject({ threadParents: [], tallies: { [MARKS_TALLY]: { total: 0 } } });
					expect(draft?.body).toBeUndefined();
				});

				it("whichever way the read names its records, and counts the records stored at the level the read states", async () => {
					const reaching = await cardsOf({ accessLevel: AccessQuery.all, references: { label: POST, id: "root" } });
					expect(reaching.reply?.threadParents, "a record that reaches another").toHaveLength(3);
					expect(reaching.k1, "a mark, whose type threads and counts nothing").toEqual({ refs: { [ABOUT]: [{ id: "root", persistedAs: POST, displayLabel: "Post root" }] } });
					const reached = await cardsOf({ accessLevel: AccessQuery.all, referencedBy: { label: POST, id: "reply", via: [IN_REPLY_TO] } });
					expect(reached.root?.tallies?.[MARKS_TALLY]?.total, "a record another reaches").toBe(4);
					expect(reached.unheld, "a record the store doesn't hold").toMatchObject({ threadParents: [], tallies: { [MARKS_TALLY]: { total: 0 } } });
					expect((await cardsOf({ accessLevel: Access.unrestricted, label: POST })).root?.tallies?.[MARKS_TALLY]?.total, "the unrestricted marks").toBe(3);
				});

				inBoundingStore("which names and counts no record its caller doesn't read", async () => {
					const { root, reply, draft } = await runReadingAt(Access.unrestricted, () => cardsOf({ accessLevel: AccessQuery.all, label: POST }));
					expect(draft, "a confidential post").toBeUndefined();
					expect(root?.tallies?.[MARKS_TALLY], "the marks but the confidential one").toMatchObject({
						total: 3,
						buckets: [
							{ key: "star", count: 2 },
							{ key: "flag", count: 1 },
						],
					});
					expect(reply?.refs[ADDRESSED_TO]).toEqual([issue("i1"), { ...unheld, persistedAs: ISSUE }]);
					expect(reply?.threadParents).toEqual([parent("root", "Post root"), parent("unheld", "unheld")]);
				});
			});

			describe("finds the memos a relation filter names", () => {
				/** Ids an issue has: a plain id, and an IRI, as a principal's DID or another server's record has. */
				const [PLAIN, DID] = ["i1", "did:key:z6MkHeld"];
				/** IRIs that no record has as its id. */
				const [STATED, FIRST, SECOND, ABSENT] = ["did:key:z6MkStated", "https://list.example/first", "https://list.example/second", "https://list.example/absent"];
				beforeEach(async () => {
					for (const id of [PLAIN, DID]) await store.merge({ "@type": ISSUE, id, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted });
					const relations: Record<string, Record<string, unknown>> = {
						mentionsPlain: { [MENTIONS]: referenceTo(ISSUE, PLAIN) },
						mentionsDid: { [MENTIONS]: referenceTo(ISSUE, DID) },
						forPlain: { [AUDIENCE]: referenceTo(ISSUE, PLAIN) },
						forDid: { [AUDIENCE]: referenceTo(ISSUE, DID) },
						forStated: { [AUDIENCE]: STATED },
						toSeveral: { [ADDRESSED_TO]: [FIRST, SECOND] },
					};
					for (const [id, relation] of Object.entries(relations))
						await store.merge({ "@type": MEMO, id, generatedAtTime: CREATED_AT, accessLevel: Access.unrestricted, ...relation });
				});
				const found = async (relation: string, ...named: string[]): Promise<unknown[]> => {
					const filter: TSearchCondition = { predicate: relation, value: named[0] ?? "", ...(named.length > 1 ? { operator: "in", values: named } : { operator: "eq" }) };
					return idsOf((await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, filters: [filter] }))).vertices).sort();
				};
				const issue = (id: string): string => curieOf({ label: ISSUE, id });

				it("by the id or the typed CURIE of the record a relation to a declared type reaches", async () => {
					for (const [id, memo] of [
						[PLAIN, "mentionsPlain"],
						[DID, "mentionsDid"],
					] as const)
						for (const named of [id, issue(id)]) expect(await found(MENTIONS, named), named).toEqual([memo]);
					expect(await found(MENTIONS, ABSENT)).toEqual([]);
				});

				it("by the typed CURIE of the record an open relation reaches, and by its id where that is an IRI", async () => {
					expect(await found(AUDIENCE, issue(PLAIN))).toEqual(["forPlain"]);
					for (const named of [DID, issue(DID)]) expect(await found(AUDIENCE, named), named).toEqual(["forDid"]);
				});

				it("by an IRI that no record has as its id, which the memo states as its field's value or as one of several", async () => {
					expect(await found(AUDIENCE, STATED)).toEqual(["forStated"]);
					for (const named of [FIRST, SECOND]) expect(await found(ADDRESSED_TO, named), named).toEqual(["toSeveral"]);
					expect(await found(ADDRESSED_TO, ABSENT)).toEqual([]);
				});

				it("by any of several targets, some of them records and some IRIs", async () => {
					expect(await found(AUDIENCE, issue(PLAIN), DID, STATED, ABSENT)).toEqual(["forDid", "forPlain", "forStated"]);
				});

				it("and refuses a bare id on an open relation, since it identifies no target", async () => {
					const refused = await found(AUDIENCE, PLAIN).then(() => undefined, carriedRefusal);
					expect(refused).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: AUDIENCE, issue: UNNAMED_TARGET }, remedy: { do: REMEDY.edit, field: AUDIENCE } });
				});
			});

			it("compares eq and in on a field, a relation and several at once as satisfies compares each record of the type", async () => {
				await held(["c1", "c2", "c3", "c4"]);
				for (const [id, status] of Object.entries({ c2: "closed", c3: "5", c4: "true" })) await store.merge({ "@type": MEMO, "@id": id, accessLevel: Access.unrestricted, status });
				await relate("c3", MENTIONS);
				const read = async (filters: TSearchCondition[]) => (await store.readRecords(query({ accessLevel: AccessQuery.all, label: MEMO, filters }))).vertices;
				const every = await read([]);
				const eq = (predicate: string, value: string): TSearchCondition => ({ predicate, operator: "eq", value });
				const compared: TSearchCondition[][] = [
					[eq("status", "open")],
					[eq("status", "true")],
					[eq("status", "5")],
					[eq("status", "absent")],
					[{ predicate: "status", operator: "in", value: "open", values: ["open", "closed"] }],
					[{ predicate: "id", operator: "in", value: "c1", values: ["c1", "c4"] }],
					[eq("status", "open"), eq("id", "c1")],
					[eq("status", "open"), eq("id", "c2")],
				];
				for (const filters of compared) {
					const satisfying = every.filter((vertex) => filters.every((filter) => satisfies(vertex[filter.predicate], filter)));
					expect(idsOf(await read(filters)), JSON.stringify(filters)).toEqual(idsOf(satisfying));
				}
				expect(idsOf(await read([eq(MENTIONS, "i1")])), "a relation").toEqual(["c3"]);
				expect(idsOf(await read([eq("status", "5"), eq(MENTIONS, "i1")])), "a field and a relation").toEqual(["c3"]);
				expect(idsOf(await read([eq("status", "open"), eq(MENTIONS, "i1")])), "a field and a relation no record holds together").toEqual([]);
			});

			it("doesn't return a confidential record to a read at the unrestricted level, read whole or by a prefix of its id", async () => {
				await held(["c1", "c2"], ["c2"]);
				const page = await store.readRecords(query({ label: MEMO, accessLevel: Access.unrestricted }));
				expect(idsOf(page.vertices)).toEqual(["c1"]);
				const prefixed = await store.readRecords(query({ label: MEMO, accessLevel: Access.unrestricted, filters: [{ predicate: "id", operator: "startsWith", value: "c" }] }));
				expect(idsOf(prefixed.vertices)).toEqual(["c1"]);
			});

			it("compares contains and startsWith as plain text, with case, where `_`, `%` and `\\` are characters and not wildcards", async () => {
				const STATUSES = { t1: "a_b", t2: "axb", t3: "a%b", t4: "a\\b", t5: "Ab_c", t6: "ab" };
				for (const [id, status] of Object.entries(STATUSES)) await store.merge({ "@type": MEMO, id, generatedAtTime: CREATED_AT, status, accessLevel: Access.unrestricted });
				const ids = async (operator: "contains" | "startsWith", value: string, predicate = "status") =>
					idsOf((await store.readRecords(query({ label: MEMO, accessLevel: AccessQuery.all, filters: [{ predicate, operator, value }] }))).vertices).sort();
				expect(await ids("contains", "_")).toEqual(["t1", "t5"]);
				expect(await ids("contains", "%")).toEqual(["t3"]);
				expect(await ids("contains", "\\")).toEqual(["t4"]);
				expect(await ids("contains", "B")).toEqual([]);
				expect(await ids("startsWith", "a_")).toEqual(["t1"]);
				expect(await ids("startsWith", "a%")).toEqual(["t3"]);
				expect(await ids("startsWith", "a\\")).toEqual(["t4"]);
				expect(await ids("startsWith", "A")).toEqual(["t5"]);
				expect(await ids("startsWith", "t")).toEqual([]);
				expect(await ids("startsWith", "t", "id")).toEqual(["t1", "t2", "t3", "t4", "t5", "t6"]);
				expect(await ids("startsWith", "T", "id")).toEqual([]);
			});

			describe("reads the records whose id starts with a prefix across types, in one read", () => {
				/** Writes each record of `ids` by its type, unrestricted unless `privately` names it. */
				const prefixed = async (ids: Readonly<Record<string, readonly string[]>>, privately: readonly string[] = []): Promise<void> => {
					for (const [label, ofType] of Object.entries(ids))
						for (const id of ofType)
							await store.merge({ "@type": label, id, generatedAtTime: CREATED_AT, accessLevel: privately.includes(id) ? Access.confidential : Access.unrestricted });
				};
				const typed = (vertices: ReadonlyArray<Record<string, unknown>>): string[] => vertices.map((vertex) => `${String(vertex["@type"])}:${String(vertex.id)}`);
				const byPrefix = (idPrefix: string, accessLevel: TGraphQueryFieldsInput["accessLevel"], limit = PAGE_ROWS) =>
					store.readRecords(bounded({ idPrefix, types: [MEMO, ISSUE], accessLevel }, pageBound(limit)));

				it("ranks them by the length of the id, then the id, then the type, leaves out a confidential record at the unrestricted level, and counts every one", async () => {
					await prefixed({ [MEMO]: ["oven-heated-up", "oven-heat-2", "oven-hea", "oven-heat", "oven-heat-0", "oven"], [ISSUE]: ["oven-heat-1", "oven-hea"] }, ["oven-heat-0"]);
					const page = await byPrefix("oven-hea", Access.unrestricted);
					expect(typed(page.vertices)).toEqual([
						`${ISSUE}:oven-hea`,
						`${MEMO}:oven-hea`,
						`${MEMO}:oven-heat`,
						`${ISSUE}:oven-heat-1`,
						`${MEMO}:oven-heat-2`,
						`${MEMO}:oven-heated-up`,
					]);
					expect({ total: page.total, saturated: page.saturated }).toEqual({ total: 6, saturated: false });
					expect(page.order.map(({ key }) => key)).toEqual(["idLength", "@id", "@type"]);
				});

				it("returns the first limit of the records it ranks, and counts every one", async () => {
					await prefixed({ [MEMO]: ["oven-heated-up", "oven-heat-2", "oven-hea", "oven-heat"], [ISSUE]: ["oven-heat-1", "oven-hea"] });
					const page = await byPrefix("oven-hea", Access.unrestricted, 2);
					expect(typed(page.vertices)).toEqual([`${ISSUE}:oven-hea`, `${MEMO}:oven-hea`]);
					expect(page.total).toBe(6);
				});

				it("compares the prefix as plain text, with case, where `_`, `%` and `\\` are characters and not wildcards", async () => {
					await prefixed({ [MEMO]: ["a_b", "axb", "a%b", "a\\b", "Ab"] });
					const ids = async (idPrefix: string) => (await byPrefix(idPrefix, AccessQuery.all)).vertices.map((vertex) => vertex.id);
					expect(await ids("a_")).toEqual(["a_b"]);
					expect(await ids("a%")).toEqual(["a%b"]);
					expect(await ids("a\\")).toEqual(["a\\b"]);
					expect(await ids("A")).toEqual(["Ab"]);
					expect(await ids("b")).toEqual([]);
				});

				it(`refuses a read without types, of a type the store doesn't hold, of more than ${MAX_ID_PREFIX_ROWS} records, or that narrows, orders or pages them`, async () => {
					const refused = (fields: Omit<TGraphQueryFieldsInput, "accessLevel">, bound = pageBound(PAGE_ROWS)) =>
						store.readRecords(bounded({ idPrefix: "c", accessLevel: AccessQuery.all, ...fields }, bound));
					await expect(refused({})).rejects.toThrow(ID_PREFIX_TYPES_REFUSAL);
					await expect(refused({ types: [MEMO, "Unheld"] })).rejects.toThrow(unheldTypesRefusal(["Unheld"], HELD_TYPES));
					await expect(refused({ types: [MEMO] }, pageBound(MAX_ID_PREFIX_ROWS + 1))).rejects.toThrow(idPrefixLimitRefusal(MAX_ID_PREFIX_ROWS + 1));
					await expect(refused({ types: [MEMO], label: MEMO, filters: [{ predicate: "status", operator: "eq", value: "open" }], offset: 1 })).rejects.toThrow(
						idPrefixStatedRefusal(["label", "offset", "filters"]),
					);
					await expect(refused({ types: [MEMO] }, typeBound(1))).rejects.toThrow(idPrefixStatedRefusal([BOUND_PER_FIELD]));
				});
			});
		});
	});
}
