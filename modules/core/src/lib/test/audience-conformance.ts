/**
 * The specification of a call confined to an audience, which each store that holds records by their level runs: core's store with levels,
 * and a consumer's graph engine. A confined call reads the confidential Notes posted in its audience, with the Bodies they own, and each unrestricted
 * and disclosed record. It writes into those records and creates new ones. It is refused a write into, or a removal of, a confidential record
 * outside its audience, a record of another audience at any level, and an owning edge to a confidential record outside it. An update or a
 * removal of a record the store doesn't hold reads the same refusal, so the refusal doesn't reveal whether a record outside the audience
 * exists. Every caller is refused a write that opens a confidential record of an audience, and opens it once its audience edge is removed.
 *
 * It also specifies which records each read that states a level returns: those stored at exactly that level, or at every level for a read
 * of every level, within the limit of its caller. A record a read names, or follows a link to, is bounded by that limit alone.
 *
 * And it specifies that no read of the store states that the store holds a record its caller doesn't read. Each read of the store's port has an
 * entry in one of two tables, `READS_AT` and `READS`, so the suite doesn't compile where the port gains a read that neither states.
 */
import { MAKER } from "../domains/domain-topology.js";
import { MADE_HERE } from "../domains/record-identity.js";
import { isDeepStrictEqual } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	BODY_LABEL,
	HAS_BODY_EDGE,
	LinkRelations,
	NOTE_LABEL,
	noteDomainDefinition,
	PersistedVertexSchema,
	REVISION_LABEL,
	type AccessLevel,
	type TDomainDefinition,
	type TRegisteredDomain,
	AccessQuery,
	AccessQueryLevelSchema,
	levelsWithin,
	withinAccess,
	type AccessQueryLevel,
	VISIBILITIES,
	visibilityOf,
	type Visibility,
} from "../domains/resources.js";
import { bodyDomainDefinition, revisionDomainDefinition } from "../domains/resource-domains.js";
import { bodyIdOf, DEFAULT_BODY_KIND } from "../records/derivations/bodies.js";
import { seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { actionsToReadAndWrite, EVERY_ACTION, heldOutsideAudience, outsideAudience, outsideNamedRecords, readAction, widenedInAudience } from "../domains/actions.js";
import { writeOnlyToAudience } from "../records/derivations/audience-writes.js";
import { notRecordOf } from "../domains/refusal-terms.js";
import { callerAt, callInForce, nestedOf, runInCall, runInTurn, turnBound, WITHOUT_READ_REFUSAL, type TCallContext } from "../domains/capability-context.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { curieOf, keptLevel, referenceTo, WRITE_VERB, type TMergeNode, type TRecordName, type TWritePort, type TWrittenNodePort } from "../records/domains/unit.js";
import { RecordSchema } from "../domains/json-text.js";
import { unreadLevelRefusal } from "../records/derivations/write-levels.js";
import { notACollectionRefusal } from "../records/derivations/unit-parts.js";
import { AS_COLLECTION } from "../domains/vocabularies.js";
import { AN_UNREAD_RECORD, levelBreachRefused, unwrittenCollectionRefusal, WIDER_THAN_EDGE_TARGET } from "../records/derivations/level-bounds.js";
import { errorDetail } from "../domains/util.js";
import { REFUSAL_CAUSE } from "../domains/refusal-terms.js";
import { equalTo, readUpTo } from "../records/pipelines/record-reads.js";
import { mergeAll } from "../records/pipelines/write-many.js";
import type { IQuadStore } from "../steps/ports.js";
import { runEngineCopy } from "../records/domains/engine-writes.js";
import { ACCESS_SCOPE, type THeldAccess } from "../records/domains/access-ring.js";
import { MAX_CARD_PAGE_ROWS, READ_PRESENTATION } from "../steps/domains/card-projection.js";
import { GraphQuerySchema, pageBound, type TClusteredQuads, type TDensityResult, type TGraphQuery, type TRecordsPage } from "../steps/domains/quad-types.js";
import { readIdOf } from "../records/derivations/record-iri.js";
import { declareDomain } from "../domains/declared-at.js";
import type { TTurn } from "../domains/turn.js";
import { influenceDomainDefinition } from "../records/domains/influence.js";
import { influencesOf } from "../records/derivations/stated-influences.js";
import { Influences } from "../records/pipelines/influences.js";
import { VERDICT } from "../domains/protocol.js";
import { aTurn, mergedAt } from "./lib.js";
import { resolveOrigin } from "../adapters/source-files.js";

/** A record kept at any level outside every audience. A Note's audience edge names its audience as a Ledger. */
export const LEDGER = "Ledger";
const LedgerSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string(), generatedAtTime: z.string() });
const ledgerDefinition: TDomainDefinition = declareDomain({
	selectors: ["ledger"],
	schema: LedgerSchema,
	description: "A record kept outside every audience",
	topology: {
		persistedAs: LEDGER,
		identity: MADE_HERE,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});

/** A collection, whose members each state it as the one they are in. */
export const FOLDER = "Folder";
const folderDefinition: TDomainDefinition = declareDomain({
	selectors: ["folder"],
	schema: LedgerSchema,
	description: "A collection of records",
	topology: {
		persistedAs: FOLDER,
		type: AS_COLLECTION,
		identity: MADE_HERE,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});

/** A record its type attributes to whoever made it, who alone removes it. */
const MARK = "Mark";
const MarkSchema = PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), [LinkRelations.ATTRIBUTED_TO.rel]: z.string().optional() });
const markDefinition: TDomainDefinition = declareDomain({
	selectors: ["mark"],
	schema: MarkSchema,
	description: "A record that states who made it",
	topology: {
		persistedAs: MARK,
		identity: MADE_HERE,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel },
		edges: {
			[LinkRelations.ATTRIBUTED_TO.rel]: { rel: LinkRelations.ATTRIBUTED_TO.rel, range: LEDGER, reference: true, functional: true, maker: MAKER.writer, removedByMaker: true },
		},
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});

/** The declarations every store under the suite holds: a Note with the Body it owns, the Revision that keeps an earlier state of it, the step a
 *  Note names as its writer, the influence of a model on a record, a Ledger, a Folder and a Mark. */
export const AUDIENCE_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[noteDomainDefinition, bodyDomainDefinition, revisionDomainDefinition, seqPathDomainDefinition, influenceDomainDefinition, ledgerDefinition, folderDefinition, markDefinition],
	resolveOrigin,
);

const CIRCLE = "https://a.example/actors/circle";
const OTHER = "https://a.example/actors/other";
const SECRET = "secret";
/** The time each Ledger and each Note states it was written. */
const WRITTEN = "2026-11-27T08:00:00.000Z";

/** Runs `within` as a caller that reads confidential records and writes at each level, confined to `audience` and in the model's turn `turn` where each is stated. */
const callingAs = <T>(audience: string | undefined, within: () => Promise<T>, turn?: TTurn): Promise<T> =>
	runInCall(
		callerAt({
			held: [readAction(Access.confidential), ...actionsToReadAndWrite(Access.confidential, [Access.unrestricted, Access.confidential])],
			principal: undefined,
			...(audience === undefined ? {} : { audience }),
			...(turn === undefined ? {} : { turn }),
		}),
		within,
	);

/** Runs `within` as a caller that reads confidential records and writes at each level, whose bound names `records`, confined to `audience` too where it is stated. */
const namingAs = <T>(records: readonly TRecordName[], within: () => Promise<T>, audience?: string): Promise<T> =>
	runInCall(
		callerAt({
			held: actionsToReadAndWrite(Access.confidential, [Access.unrestricted, Access.confidential]),
			principal: undefined,
			records,
			...(audience === undefined ? {} : { audience }),
		}),
		within,
	);

/** A Note's fields: its text, its level and the audience it is posted in, where it is posted in one. */
const noteOf = (body: string, accessLevel: AccessLevel, audience: string | undefined, extra: Record<string, unknown>) => ({
	"@type": NOTE_LABEL,
	author: "https://a.example/actors/alice",
	body,
	accessLevel,
	generatedAtTime: WRITTEN,
	...(audience === undefined ? {} : { [LinkRelations.AUDIENCE.rel]: referenceTo(LEDGER, audience) }),
	...extra,
});

/** Whether a read's parameter is a level the read states, or states one in a field. */
type TStatesLevel<P> = P extends AccessQueryLevel | { accessLevel: AccessQueryLevel }
	? typeof AccessQuery.all extends (P extends { accessLevel: infer L } ? L : P)
		? true
		: never
	: never;
/** The store's methods that read at a level their caller states. */
type TReadAtLevel = {
	[M in Exclude<keyof IQuadStore, keyof TWrittenNodePort>]-?: NonNullable<IQuadStore[M]> extends (...args: infer P) => unknown
		? [{ [K in keyof P]-?: TStatesLevel<P[K]> }[number]] extends [never]
			? never
			: M
		: never;
}[Exclude<keyof IQuadStore, keyof TWrittenNodePort>];

/** The records the suite's reads name: their type and its schema, their ids, the id a read of one record names, and a field of the type. */
type TNamedRecords = { readonly label: string; readonly schema: z.ZodType; readonly ids: readonly string[]; readonly one: string; readonly field: string };
/** A Ledger at each level, whose id is its level. */
const LEDGERS: TNamedRecords = { label: LEDGER, schema: LedgerSchema, ids: ACCESS_BROADEST_FIRST, one: Access.confidential, field: LinkRelations.NAME.rel };

/** What each read that states a level returns. */
type TReturnedAt = { readRecords: TRecordsPage; readRecord: unknown[]; density: TDensityResult; getClusteredQuads: TClusteredQuads; recentAccess: THeldAccess[] };
/** Each read of the store that states a level, of the records named. A read the port gains is stated here before the suite compiles. */
const READS_AT: { [M in TReadAtLevel]: (store: IQuadStore, named: TNamedRecords, accessLevel: AccessQueryLevel) => Promise<TReturnedAt[M]> } = {
	readRecords: (store, { label }, accessLevel) => store.readRecords(GraphQuerySchema.parse({ label, accessLevel, bound: pageBound(MAX_PAGE_ROWS) })),
	readRecord: (store, { label, schema, ids }, accessLevel) => Promise.all(ids.map((id) => store.readRecord({ label, schema }, id, accessLevel))),
	density: (store, { label }, accessLevel) => store.density({ label, accessLevel, groupBy: "accessLevel" }),
	getClusteredQuads: (store, { label }, accessLevel) => store.getClusteredQuads({ perTypeLimit: MAX_PAGE_ROWS, types: [label], accessLevel, records: "drawn" }),
	recentAccess: async (store, { label }, accessLevel) => {
		if (store.recentAccess === undefined) throw new Error("a store under the suite holds its recent accesses");
		return (await store.recentAccess({ limit: MAX_PAGE_ROWS, scope: ACCESS_SCOPE.writes, accessLevel })).filter((entry) => entry.label === label);
	},
};
/** The ids of the records each read that states a level returns. */
const IDS_RETURNED: { [M in TReadAtLevel]: (returned: TReturnedAt[M]) => string[] } = {
	readRecords: ({ vertices }) => vertices.map(readIdOf),
	readRecord: (read) => read.flatMap((record) => (record === undefined ? [] : [String(RecordSchema.parse(record).id)])),
	density: ({ buckets }) => buckets.flatMap((bucket) => Object.keys(bucket)),
	getClusteredQuads: ({ clusters }) => clusters.flatMap(({ sampledSubjects }) => sampledSubjects),
	recentAccess: (entries) => entries.map(({ id }) => id),
};
const LEVEL_READS = Object.keys(READS_AT) as TReadAtLevel[];
/** The name of the outcome of a read at the level it states. */
const atLevel = (read: string, stated: AccessQueryLevel): string => `${read} at ${stated}`;
/** The ids of the Ledgers the read `read` returns at the level `accessLevel`. */
const ledgersRead = async <M extends TReadAtLevel>(read: M, store: IQuadStore, accessLevel: AccessQueryLevel): Promise<string[]> =>
	IDS_RETURNED[read](await READS_AT[read](store, LEDGERS, accessLevel));

/** The store's reads that state no level, each of which reads every record its caller does. */
type TReadOfCaller = Exclude<keyof IQuadStore, keyof TWritePort | keyof TWrittenNodePort | TReadAtLevel | "clear" | "close" | "isRemote" | "changesAnnounced" | "searchedTypes">;
/** Each read of the store that states no level, of the records named. A read the port gains is stated here before the suite compiles. */
const READS: { [M in TReadOfCaller]: (store: IQuadStore, named: TNamedRecords) => Promise<unknown[]> } = {
	versionOf: (store, { label, ids }) => Promise.all(ids.map((id) => store.versionOf({ label, id }))),
	get: (store, { label, ids, field }) => Promise.all(ids.map((id) => store.get(id, field, label))),
	query: (store, { label, ids }) => Promise.all(ids.map((id) => store.query({ namedGraph: label, subject: id }))),
	all: (store) => store.all(),
	distinctPropertyValues: async (store, { label, field }) => (await store.distinctPropertyValues(label, field)).values,
};

/** The ids of the Ledgers whose version `store` returns to the caller. A read of a version states no level: it reads every one the caller does. */
const versionsRead = async (store: IQuadStore): Promise<string[]> => {
	const versions = await READS.versionOf(store, LEDGERS);
	return ACCESS_BROADEST_FIRST.filter((_, at) => versions[at] !== null);
};

/** Reads of records that state another thing than their type, by what they state of the records named. */
type TRecordReads = Record<string, (named: TNamedRecords) => Omit<TGraphQuery, "accessLevel" | "bound">>;
/** The reads that find the records named: by their ids, as cards, by the start of an id, by a word, and by the link of a Note that reaches one. */
const FINDING_READS: TRecordReads = {
	"by id": ({ label, ids }) => ({ label, named: [...ids] }),
	"as cards": ({ label }) => ({ label, present: READ_PRESENTATION.card }),
	"by the start of an id": ({ label, one }) => ({ types: [label], idPrefix: one.slice(0, 1) }),
	"by a word": ({ label, one }) => ({ label, textQuery: one }),
	"that reference one": ({ label, one }) => ({ label: NOTE_LABEL, references: { label, id: one } }),
};
/** The name of the outcome of one of these reads. */
const recordsRead = (read: string): string => `records ${read}`;
/** The reads that follow the links the records named hold. */
const FOLLOWING_READS: TRecordReads = {
	"with their edges": ({ label, ids }) => ({ label, withEdges: ids.length }),
	"that one references": ({ label, one }) => ({ referencedBy: { label, id: one } }),
	"that they reference": ({ label, ids }) => ({ reachedFrom: { records: ids.map((id) => ({ label, id })) } }),
};

/** What a read gives its caller: the value it returns, or the text of its refusal. */
type TOutcome = { read: unknown } | { refused: string };
/** What each read of the store, and each of `recordReads`, gives the caller in progress of the records named, by the read and the level it states. */
async function outcomesOf(store: IQuadStore, named: TNamedRecords, recordReads: TRecordReads): Promise<Record<string, TOutcome>> {
	const atLevels: [string, (accessLevel: AccessQueryLevel) => Promise<unknown>][] = [
		...LEVEL_READS.map((read): [string, (accessLevel: AccessQueryLevel) => Promise<unknown>] => [read, (accessLevel) => READS_AT[read](store, named, accessLevel)]),
		...Object.entries(recordReads).map(([read, stated]): [string, (accessLevel: AccessQueryLevel) => Promise<unknown>] => [
			recordsRead(read),
			(accessLevel) => store.readRecords({ ...stated(named), accessLevel, bound: pageBound(MAX_CARD_PAGE_ROWS) }),
		]),
	];
	const reads: [string, () => Promise<unknown>][] = [
		...Object.entries(READS).map(([read, readBy]): [string, () => Promise<unknown>] => [read, () => readBy(store, named)]),
		...atLevels.flatMap(([read, readAt]) => AccessQueryLevelSchema.options.map((stated): [string, () => Promise<unknown>] => [atLevel(read, stated), () => readAt(stated)])),
	];
	const ended = reads.map(async ([read, reading]): Promise<[string, TOutcome]> => {
		const outcome = await reading().then(
			(returned) => ({ read: returned }),
			(err: unknown) => ({ refused: errorDetail(err) }),
		);
		return [read, outcome];
	});
	return Object.fromEntries(await Promise.all(ended));
}

/** Runs `within` as a caller whose reads the limit `ceiling` bounds, and whose confidential reads the types `reads` confine where they are stated. */
const readingTo = <T>(ceiling: Visibility, within: () => Promise<T>, reads?: readonly string[]): Promise<T> =>
	runInCall(callerAt({ held: [readAction(ceiling)], principal: undefined, ...(reads === undefined ? {} : { reads }) }), within);

/**
 * Runs the specification against one store. `make` returns a store over `AUDIENCE_DOMAINS` that reads the caller's bound from the call
 * in progress. `done` runs after each case, for a store that holds an engine.
 */
export function describeAudience(name: string, make: (domains: Record<string, TRegisteredDomain>) => Promise<IQuadStore>, done: () => Promise<void> | void): void {
	describe(`a call confined to an audience (${name})`, () => {
		afterEach(done);
		/** A store that holds a confidential Note in `CIRCLE`, a confidential Note in `OTHER`, an unrestricted and a disclosed Note, and a confidential Ledger. */
		async function held() {
			const store = await make(AUDIENCE_DOMAINS);
			const ids = {
				inCircle: await store.merge(noteOf("in the circle", Access.confidential, CIRCLE, {})),
				inOther: await store.merge(noteOf("in another group", Access.confidential, OTHER, {})),
				public: await store.merge(noteOf("for everyone", Access.unrestricted, undefined, {})),
				opened: await mergedAt(store, noteOf("widened", Access.disclosed, undefined, {}), Access.disclosed),
			};
			await store.merge({ "@type": LEDGER, id: SECRET, name: "Secret", generatedAtTime: WRITTEN, accessLevel: Access.confidential });
			return { store, ids };
		}
		/** Writes `body` into the Note `id` held at `accessLevel`, from the version a read without an audience returns, as the caller in progress. */
		const edit = async (store: IQuadStore, id: string, accessLevel: AccessLevel, body: string) =>
			store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel, body }, await store.versionOf({ label: NOTE_LABEL, id }));
		/** The ids of the records of `label` a read as `audience` returns. */
		const idsOf = async (store: IQuadStore, label: string, audience: string | undefined): Promise<string[]> =>
			(await callingAs(audience, () => readUpTo(store, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS))).map((record) => String(record.id)).sort();
		/** The confidential Bodies a read as `audience` returns. */
		const privateBodies = async (store: IQuadStore, audience: string | undefined) =>
			(await callingAs(audience, () => readUpTo(store, { accessLevel: AccessQuery.all, label: BODY_LABEL }, MAX_PAGE_ROWS))).filter(
				(body) => body.accessLevel === Access.confidential,
			);

		it("reads the confidential Notes posted in its audience with the Bodies they own, and each unrestricted and disclosed record", async () => {
			const { store, ids } = await held();
			expect(await idsOf(store, NOTE_LABEL, CIRCLE)).toEqual([ids.inCircle, ids.opened, ids.public].sort());
			expect(await privateBodies(store, CIRCLE), "the Body the Note in the audience owns").toHaveLength(1);
			expect(await idsOf(store, LEDGER, CIRCLE), "a confidential record outside any audience").toEqual([]);
		});

		it("leaves a caller without an audience reading each record within its ceiling", async () => {
			const { store, ids } = await held();
			expect(await idsOf(store, NOTE_LABEL, undefined)).toEqual(Object.values(ids).sort());
			expect(await idsOf(store, LEDGER, undefined)).toEqual([SECRET]);
		});

		it("writes into the records of its audience and unrestricted records, creates records, and removes a Note with the Body it owns and its revisions", async () => {
			const { store, ids } = await held();
			await callingAs(CIRCLE, async () => {
				await edit(store, ids.inCircle, Access.confidential, "edited in the circle");
				await edit(store, ids.public, Access.unrestricted, "edited for everyone");
				await store.merge({ "@type": LEDGER, id: "new", name: "New", generatedAtTime: WRITTEN, accessLevel: Access.confidential });
			});
			expect(await idsOf(store, LEDGER, undefined), "the new record").toEqual(["new", SECRET]);
			await callingAs(CIRCLE, () => store.remove({ label: NOTE_LABEL, id: ids.inCircle }));
			expect(await idsOf(store, NOTE_LABEL, undefined), "the Notes after the removal").toEqual([ids.inOther, ids.opened, ids.public].sort());
			expect(await privateBodies(store, undefined), "the confidential Body the removed Note owned").toHaveLength(1);
			const revisions = await callingAs(undefined, () => readUpTo(store, { accessLevel: AccessQuery.all, label: REVISION_LABEL }, MAX_PAGE_ROWS));
			expect(
				revisions.map(({ accessLevel }) => accessLevel),
				"the earlier name and text of the unrestricted Note, whose edit the removal leaves",
			).toEqual([Access.unrestricted, Access.unrestricted]);
			// A new confidential Note posted in the audience holds an edge to the Body it owns, which its unit writes.
			const posted = await callingAs(CIRCLE, () => store.merge(noteOf("posted in the circle", Access.confidential, CIRCLE, {})));
			expect(await idsOf(store, NOTE_LABEL, CIRCLE), "the new Note of the audience").toContain(posted);
		});

		it("writes into a record of its audience in a model's turn, and links the turn's influence, a confidential record no audience holds, as each other call of the turn does", async () => {
			const { store, ids } = await held();
			const turn = aTurn(Access.confidential);
			for (const body of ["the turn's text", "the turn's second text"]) await callingAs(CIRCLE, () => edit(store, ids.inCircle, Access.confidential, body), turn);
			const linked = await callingAs(undefined, () => new Influences(store).of([{ label: NOTE_LABEL, id: ids.inCircle }]));
			expect(linked).toEqual([{ verdict: VERDICT.proved, influences: influencesOf(turn).map(({ id, agent }) => ({ id, agent })) }]);
		});

		it("refuses a confidential record outside its audience and a record the store doesn't hold with one refusal", async () => {
			const { store, ids } = await held();
			const refused = (label: string, id: string) => outsideAudience(label, id, CIRCLE);
			await expect(
				callingAs(CIRCLE, () => store.merge({ "@type": LEDGER, id: SECRET, name: "Overwritten", generatedAtTime: WRITTEN, accessLevel: Access.confidential })),
			).rejects.toThrow(refused(LEDGER, SECRET));
			const version = await store.versionOf({ label: NOTE_LABEL, id: ids.inOther });
			// An edit writes the Note and the Body it owns, and the refusal names the first of them that the audience doesn't hold.
			await expect(
				callingAs(CIRCLE, () => store.update({ "@type": NOTE_LABEL, "@id": ids.inOther, accessLevel: Access.confidential, body: "overwritten" }, version)),
			).rejects.toThrow(notRecordOf(CIRCLE));
			await expect(callingAs(CIRCLE, () => store.remove({ label: LEDGER, id: SECRET }))).rejects.toThrow(refused(LEDGER, SECRET));
			const absentVersion = await store.versionOf({ label: LEDGER, id: "absent" });
			await expect(
				callingAs(CIRCLE, () => store.remove({ label: LEDGER, id: "absent" })),
				"a removal of a record the store doesn't hold",
			).rejects.toThrow(refused(LEDGER, "absent"));
			await expect(
				callingAs(CIRCLE, () => store.update({ "@type": LEDGER, "@id": "absent", accessLevel: Access.confidential, name: "Absent" }, absentVersion)),
				"an update of one",
			).rejects.toThrow(refused(LEDGER, "absent"));
			expect(await idsOf(store, LEDGER, undefined), "the records after the refusals").toEqual([SECRET]);
		});

		it("refuses a Note posted in another audience, and an owning edge to a Body outside its audience", async () => {
			const { store, ids } = await held();
			await expect(callingAs(CIRCLE, () => store.merge(noteOf("a member's Note", Access.confidential, OTHER, {})))).rejects.toThrow(writeOnlyToAudience(CIRCLE));
			const elsewhere = bodyIdOf({ label: NOTE_LABEL, id: ids.inOther }, DEFAULT_BODY_KIND);
			await expect(
				callingAs(CIRCLE, () => store.merge(noteOf("a member's Note", Access.confidential, CIRCLE, { [HAS_BODY_EDGE]: referenceTo(BODY_LABEL, elsewhere) }))),
			).rejects.toThrow(outsideAudience(BODY_LABEL, elsewhere, CIRCLE));
			expect(await privateBodies(store, CIRCLE), "the confidential Bodies the audience reads after the refusals").toHaveLength(1);
		});

		it("refuses a write into, and a removal of, an unrestricted Note of another audience", async () => {
			const { store } = await held();
			const notes: string[] = [];
			// A confidential Note of an audience isn't opened while its audience holds it, so no audience holds a disclosed one.
			for (const accessLevel of [Access.unrestricted]) {
				const id = await store.merge(noteOf(`${accessLevel} in another group`, accessLevel, OTHER, {}));
				notes.push(id);
				const version = await store.versionOf({ label: NOTE_LABEL, id });
				await expect(
					callingAs(CIRCLE, () => store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel, body: "overwritten" }, version)),
					id,
				).rejects.toThrow(notRecordOf(CIRCLE));
				// A store refuses the Note or the Body it owns, as the store removes them.
				await expect(
					callingAs(CIRCLE, () => store.remove({ label: NOTE_LABEL, id })),
					id,
				).rejects.toThrow(notRecordOf(CIRCLE));
			}
			expect(await idsOf(store, NOTE_LABEL, OTHER), "the Notes of the other audience after the refusals").toEqual(expect.arrayContaining(notes));
		});

		it("refuses to open a confidential Note of an audience, within the audience or without one, and opens it once its audience edge is removed", async () => {
			const { store, ids } = await held();
			const open = async (audience: string | undefined) =>
				callingAs(audience, async () =>
					store.update({ "@type": NOTE_LABEL, "@id": ids.inCircle, accessLevel: Access.unrestricted }, await store.versionOf({ label: NOTE_LABEL, id: ids.inCircle })),
				);
			for (const audience of [CIRCLE, undefined]) await expect(open(audience), String(audience)).rejects.toThrow(widenedInAudience(NOTE_LABEL, ids.inCircle, Access.unrestricted));
			expect(await idsOf(store, NOTE_LABEL, OTHER), "the Notes another audience reads after the refusals").not.toContain(ids.inCircle);
			await callingAs(undefined, () => store.remove({ label: NOTE_LABEL, id: ids.inCircle, edge: { rel: LinkRelations.AUDIENCE.rel, to: { label: LEDGER, id: CIRCLE } } }));
			await open(undefined);
			expect(await idsOf(store, NOTE_LABEL, OTHER), "the Notes another audience reads once the Note is opened").toContain(ids.inCircle);
		});

		it("refuses to remove a Note that a confidential record outside its audience targets, without naming that record", async () => {
			const { store, ids } = await held();
			const foreign = await store.merge(noteOf("a reply in another group", Access.confidential, OTHER, { [LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, ids.inCircle) }));
			const refused = await callingAs(CIRCLE, () => store.remove({ label: NOTE_LABEL, id: ids.inCircle })).then(
				() => "removed",
				(err: unknown) => String(err),
			);
			expect(refused).toContain(heldOutsideAudience(NOTE_LABEL, ids.inCircle, CIRCLE));
			expect(refused, "the refusal doesn't name the record outside the audience").not.toContain(foreign);
		});

		describe("under a bound that names records, as a delegation whose target is one record gives", () => {
			/** The ids of the records of `label` that a read under a bound which names `records` returns. */
			const idsNamed = async (store: IQuadStore, label: string, records: readonly TRecordName[]): Promise<string[]> =>
				(await namingAs(records, () => readUpTo(store, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS))).map((record) => String(record.id)).sort();

			it("reads the named Note and the Body it owns at confidential, each unrestricted and disclosed record, and no other confidential record, in a page and by its id", async () => {
				const { store, ids } = await held();
				const named = [{ label: NOTE_LABEL, id: ids.inCircle }];
				expect(await idsNamed(store, NOTE_LABEL, named)).toEqual([ids.inCircle, ids.opened, ids.public].sort());
				const bodies = await namingAs(named, () => readUpTo(store, { accessLevel: AccessQuery.all, label: BODY_LABEL }, MAX_PAGE_ROWS));
				expect(bodies.filter((body) => body.accessLevel === Access.confidential).map((body) => body.id)).toEqual([bodyIdOf(named[0] ?? { label: "", id: "" }, DEFAULT_BODY_KIND)]);
				expect(await idsNamed(store, LEDGER, named), "a confidential record it doesn't name").toEqual([]);
				expect(await namingAs(named, () => store.get(SECRET, LinkRelations.NAME.rel, LEDGER)), "a confidential record it doesn't name, read by its id").toBeUndefined();
				expect(await namingAs(named, () => store.get(ids.inCircle, LinkRelations.ACCESS_LEVEL.rel, NOTE_LABEL)), "the named record, read by its id").toBe(Access.confidential);
			});

			it("reads no confidential record where it names none, or names one the store doesn't hold", async () => {
				const { store, ids } = await held();
				for (const named of [[], [{ label: NOTE_LABEL, id: "held-nowhere" }]]) {
					expect(await idsNamed(store, NOTE_LABEL, named)).toEqual([ids.opened, ids.public].sort());
					expect(await idsNamed(store, LEDGER, named)).toEqual([]);
				}
			});

			it("reads the named record within its audience where the caller is confined to one, and no confidential record where the named record is outside it", async () => {
				const { store, ids } = await held();
				const named = [{ label: NOTE_LABEL, id: ids.inCircle }];
				const both = async (audience: string) =>
					(await namingAs(named, () => readUpTo(store, { accessLevel: AccessQuery.all, label: NOTE_LABEL }, MAX_PAGE_ROWS), audience)).map((record) => String(record.id)).sort();
				expect(await both(CIRCLE)).toEqual([ids.inCircle, ids.opened, ids.public].sort());
				expect(await both(OTHER)).toEqual([ids.opened, ids.public].sort());
			});

			it("writes into the named record, and is refused a write into a confidential record it doesn't name, and an owning edge from the named record to one", async () => {
				const { store, ids } = await held();
				const named = [{ label: NOTE_LABEL, id: ids.inCircle }];
				await namingAs(named, () => edit(store, ids.inCircle, Access.confidential, "edited under its grant"));
				await expect(
					namingAs(named, () => store.merge({ "@type": LEDGER, id: SECRET, name: "Overwritten", generatedAtTime: WRITTEN, accessLevel: Access.confidential })),
				).rejects.toThrow(outsideNamedRecords(LEDGER, SECRET, named));
				const elsewhere = bodyIdOf({ label: NOTE_LABEL, id: ids.inOther }, DEFAULT_BODY_KIND);
				await expect(
					namingAs(named, () => store.merge({ "@type": NOTE_LABEL, id: ids.inCircle, accessLevel: Access.confidential, [HAS_BODY_EDGE]: referenceTo(BODY_LABEL, elsewhere) })),
					"an owning edge would place its target among the records the bound reads",
				).rejects.toThrow(outsideNamedRecords(BODY_LABEL, elsewhere, named));
				expect(await callingAs(undefined, () => store.get(SECRET, LinkRelations.NAME.rel, LEDGER))).toBe("Secret");
				expect(await idsNamed(store, BODY_LABEL, named), "the Bodies it reads after the refusals").not.toContain(elsewhere);
			});

			const IN = "in-folder";
			const FOLDERS = { one: "folder-one", within: "folder-within", other: "folder-other" } as const;
			const folder = (id: string) => ({ label: FOLDER, id });
			const inFolder = (id: string) => ({ [LinkRelations.CONTEXT.rel]: referenceTo(FOLDER, id) });
			const ledger = (id: string, extra: Record<string, unknown> = {}, accessLevel: AccessLevel = Access.confidential) => ({
				"@type": LEDGER,
				id,
				name: id,
				generatedAtTime: WRITTEN,
				accessLevel,
				...extra,
			});
			/** A store that holds three private Folders, one of them inside the first, with a confidential Ledger and a confidential Note in the first, and a confidential Note that replies to that one. */
			const filed = async () => {
				const { store, ids } = await held();
				const written = await callingAs(undefined, async () => {
					for (const id of Object.values(FOLDERS)) await store.merge({ ...ledger(id), "@type": FOLDER, ...(id === FOLDERS.within ? inFolder(FOLDERS.one) : {}) });
					await store.merge(ledger(IN, inFolder(FOLDERS.one)));
					await store.merge(ledger("deeper", inFolder(FOLDERS.within)));
					const note = await store.merge(noteOf("in the folder", Access.confidential, undefined, inFolder(FOLDERS.one)));
					const reply = await store.merge(noteOf("a reply", Access.confidential, undefined, { [LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, note) }));
					return { note, reply };
				});
				return { store, ids, ...written };
			};
			const privateIds = (store: IQuadStore, label: string) =>
				readUpTo(store, { accessLevel: Access.confidential, label }, MAX_PAGE_ROWS).then((records) => records.map((record) => String(record.id)).sort());

			it("reads the members of a named collection, what they own and the members of a collection in it, and no record that replies to a member", async () => {
				const { store, note } = await filed();
				const read = await namingAs([folder(FOLDERS.one)], async () => ({
					folders: await privateIds(store, FOLDER),
					ledgers: await privateIds(store, LEDGER),
					notes: await privateIds(store, NOTE_LABEL),
					bodies: await privateIds(store, BODY_LABEL),
				}));
				expect(read).toEqual({
					folders: [FOLDERS.one, FOLDERS.within].sort(),
					ledgers: ["deeper", IN],
					notes: [note],
					bodies: [bodyIdOf({ label: NOTE_LABEL, id: note }, DEFAULT_BODY_KIND)],
				});
				expect(await namingAs([{ label: NOTE_LABEL, id: note }], () => privateIds(store, NOTE_LABEL)), "a named Note is no collection of its replies").toEqual([note]);
			});

			it("places a record in a collection only for a writer that writes both, and refuses a collection it doesn't hold as one its writer doesn't read or doesn't write", async () => {
				const { store } = await filed();
				const refused = (records: readonly TRecordName[] | undefined, node: TMergeNode) =>
					(records === undefined
						? runInCall(callerAt({ held: [readAction(Access.unrestricted)], principal: undefined }), () => store.merge(node))
						: namingAs(records, () => store.merge(node))
					).then(
						() => "written",
						(error: unknown) => errorDetail(error),
					);
				const placing = (id: string, target: string): string => unwrittenCollectionRefusal({ label: LEDGER, id }, { rel: LinkRelations.CONTEXT.rel, label: FOLDER, id: target });
				expect(await refused(undefined, ledger("new", inFolder(FOLDERS.one), Access.unrestricted))).toContain(placing("new", FOLDERS.one));
				expect(await refused(undefined, ledger("new", inFolder("held-nowhere"), Access.unrestricted))).toContain(placing("new", "held-nowhere"));
				await callingAs(undefined, () => store.merge({ ...ledger("folder-open", {}, Access.unrestricted), "@type": FOLDER }));
				const readsPrivate = callerAt({ held: [readAction(Access.confidential)], principal: undefined });
				await expect(
					runInCall(readsPrivate, () => store.merge(ledger("new", inFolder("folder-open")))),
					"a collection it reads and doesn't write",
				).rejects.toThrow(placing("new", "folder-open"));
				expect(await refused([folder(FOLDERS.one)], ledger(SECRET, inFolder(FOLDERS.one))), "a held record that the caller doesn't read").toContain(
					outsideNamedRecords(LEDGER, SECRET, [folder(FOLDERS.one)]),
				);
				expect(await refused([folder(FOLDERS.one)], ledger("new", inFolder(FOLDERS.other))), "a collection its bound doesn't name").toContain(
					outsideNamedRecords(FOLDER, FOLDERS.other, [folder(FOLDERS.one)]),
				);
				expect(await callingAs(undefined, () => store.get("new", LinkRelations.NAME.rel, LEDGER))).toBeUndefined();
			});

			it("refuses to place a record in a record that isn't a collection", async () => {
				const { store } = await filed();
				const inLedger = { [LinkRelations.CONTEXT.rel]: referenceTo(LEDGER, IN) };
				await expect(callingAs(undefined, () => store.merge(ledger("new", inLedger)))).rejects.toThrow(
					notACollectionRefusal(LEDGER, LinkRelations.CONTEXT.rel, { label: LEDGER, id: IN }),
				);
			});

			it("reads the confidential records a turn creates in a named collection, in that turn and in a later one, and no confidential record another caller wrote", async () => {
				const { store } = await filed();
				const turn = { agent: "a-model", opensAt: Access.unrestricted, records: [folder(FOLDERS.one)] };
				const inTurn = <T>(within: () => Promise<T>): Promise<T> => callingAs(undefined, () => runInTurn(turn, within));
				const CREATED = "created-in-the-turn";
				const read = await inTurn(async () => {
					await store.merge(ledger(CREATED));
					await expect(store.merge(ledger(SECRET))).rejects.toThrow(outsideNamedRecords(LEDGER, SECRET, turn.records));
					return { ledgers: await privateIds(store, LEDGER), opensAt: turnBound()?.ceiling };
				});
				expect(read.ledgers, "the record the turn created, and not the one a refused write named").toEqual([CREATED, "deeper", IN].sort());
				expect(read.opensAt, "the turn opens at the level its host is sent").toBe(Access.unrestricted);
				expect(await inTurn(() => privateIds(store, LEDGER)), "a later turn of the collection").toEqual(read.ledgers);
				const underGrant = await namingAs([folder(FOLDERS.other)], () => runInTurn(turn, () => privateIds(store, LEDGER)));
				expect(underGrant, "a turn doesn't take a record that its caller's delegation doesn't name").toEqual([]);
			});

			it("doesn't place a record that a step writes after it read a value its call isn't returned, and refuses the step's own edge that would", async () => {
				const { store } = await filed();
				const withholding = <T>(within: () => Promise<T>): Promise<T> =>
					callingAs(undefined, () =>
						runInTurn({ agent: "a-model", opensAt: Access.unrestricted, records: [folder(FOLDERS.one)] }, () =>
							runInCall(nestedOf(callInForce(), { seqPath: "0.1", reportsAt: undefined, withholds: () => true }), within),
						),
					);
				await withholding(() => store.merge(ledger("states-a-withheld-value")));
				await expect(withholding(() => store.merge(ledger("placed-by-the-step", inFolder(FOLDERS.one))))).rejects.toThrow(
					unwrittenCollectionRefusal({ label: LEDGER, id: "placed-by-the-step" }, { rel: LinkRelations.CONTEXT.rel, ...folder(FOLDERS.one) }),
				);
				expect(await namingAs([folder(FOLDERS.one)], () => privateIds(store, LEDGER))).toEqual(["deeper", IN]);
			});

			it("doesn't read a confidential record that another caller creates under an id to which the turn wrote a reference alone", async () => {
				const { store } = await filed();
				const LATER = "created-later";
				const read = await callingAs(undefined, () =>
					runInTurn({ agent: "a-model", opensAt: Access.unrestricted, records: [folder(FOLDERS.one)] }, async () => {
						await store.merge({ "@type": LEDGER, "@id": LATER, accessLevel: Access.confidential });
						await callingAs(undefined, () => store.merge(ledger(LATER)));
						return await store.get(LATER, LinkRelations.NAME.rel, LEDGER);
					}),
				);
				expect(await callingAs(undefined, () => store.get(LATER, LinkRelations.NAME.rel, LEDGER)), "the record, as its writer reads it").toBe(LATER);
				expect(read, "the record, as the turn reads it").toBeUndefined();
			});
		});
	});

	describe(`the records a read returns (${name})`, () => {
		afterEach(done);
		const LINK = LinkRelations.TARGET.rel;
		/** A store that holds a Ledger at each level, whose id is its level, and a Note at each level that targets each Ledger every reader of the
		 *  Note reads.
		 *  `levelOf` returns the level a record's id states. */
		async function held() {
			const store = await make(AUDIENCE_DOMAINS);
			for (const level of ACCESS_BROADEST_FIRST) await mergedAt(store, { "@type": LEDGER, id: level, name: level, generatedAtTime: WRITTEN }, level);
			const notes = new Map<AccessLevel, string>();
			for (const level of ACCESS_BROADEST_FIRST)
				notes.set(
					level,
					await mergedAt(store, noteOf(`at ${level}`, level, undefined, { [LINK]: levelsWithin(visibilityOf(level)).map((within) => referenceTo(LEDGER, within)) }), level),
				);
			const levelOf = new Map<string, string>([...notes].map(([level, id]) => [id, level]));
			return { store, noteAt: (level: AccessLevel): string => String(notes.get(level)), levelOf: (id: string): string => levelOf.get(id) ?? id };
		}
		const atLimits = VISIBILITIES.flatMap((ceiling) => AccessQueryLevelSchema.options.map((stated) => ({ ceiling, stated })));
		/** The levels of the records a read that states `stated` returns within the limit `ceiling`. */
		const returned = (ceiling: Visibility, stated: AccessQueryLevel) => levelsWithin(ceiling).filter((level) => stated === AccessQuery.all || stated === level);
		/** The same of the writes a store lists, by the id of each record written: the opened Ledger was written at confidential, and then at disclosed. */
		const written = (ceiling: Visibility, stated: AccessQueryLevel) => [
			...returned(ceiling, stated),
			...(returned(ceiling, stated).includes(Access.confidential) ? [Access.disclosed] : []),
		];

		it("are those stored at exactly the level it states, or at every level, within its caller's limit, whichever read it is", async () => {
			const { store } = await held();
			for (const { ceiling, stated } of atLimits)
				for (const read of LEVEL_READS)
					expect((await readingTo(ceiling, () => ledgersRead(read, store, stated))).sort(), `${read} at ${stated} within ${ceiling}`).toEqual(
						(read === "recentAccess" ? written : returned)(ceiling, stated).sort(),
					);
		});

		it("reach a record it names, and a record a link reaches, at each level within its caller's limit", async () => {
			const { store, noteAt, levelOf } = await held();
			const levelsRead = async (query: Partial<TGraphQuery>) =>
				(await store.readRecords(GraphQuerySchema.parse({ bound: pageBound(MAX_PAGE_ROWS), ...query }))).vertices.map((record) => levelOf(readIdOf(record))).sort();
			for (const { ceiling, stated } of atLimits)
				for (const named of ACCESS_BROADEST_FIRST) {
					const notes = ACCESS_BROADEST_FIRST.filter((level) => withinAccess(named, visibilityOf(level)));
					const ledgers = levelsWithin(visibilityOf(named));
					const reads: Record<string, [Partial<TGraphQuery>, AccessLevel[]]> = {
						"the Notes that target a Ledger": [{ label: NOTE_LABEL, references: { label: LEDGER, id: named, via: [LINK] } }, notes],
						"the Notes whose target is a Ledger": [{ label: NOTE_LABEL, filters: equalTo({ [LINK]: curieOf({ label: LEDGER, id: named }) }) }, notes],
						"the Ledgers a Note targets": [{ label: LEDGER, referencedBy: { label: NOTE_LABEL, id: noteAt(named), via: [LINK] } }, ledgers],
						"the records a link of a Note reaches": [{ reachedFrom: { records: [{ label: NOTE_LABEL, id: noteAt(named) }], via: [LINK] } }, ledgers],
					};
					for (const [read, [query, linked]] of Object.entries(reads)) {
						const expected = withinAccess(named, ceiling) ? returned(ceiling, stated).filter((level) => linked.includes(level)) : [];
						expect(await readingTo(ceiling, () => levelsRead({ ...query, accessLevel: stated })), `${read} ${named}, at ${stated} within ${ceiling}`).toEqual(expected.sort());
					}
				}
		});

		it("are, of the confidential records, those of the types a component's delegation names alone, in each read of more than one type", async () => {
			const { store } = await held();
			const privateTypes = async () => {
				const { clusters } = await store.getClusteredQuads({ perTypeLimit: MAX_PAGE_ROWS, accessLevel: AccessQuery.confidential, records: "drawn" });
				const recent = await store.recentAccess?.({ limit: MAX_PAGE_ROWS, scope: ACCESS_SCOPE.both, accessLevel: AccessQuery.confidential });
				return { sampled: clusters.filter(({ sampledCount }) => sampledCount > 0).map(({ type }) => type), recent: [...new Set(recent?.map(({ label }) => label))] };
			};
			expect((await readingTo(Access.confidential, privateTypes)).recent, "a caller its delegation doesn't confine to types").toContain(LEDGER);
			expect(await readingTo(Access.confidential, privateTypes, [NOTE_LABEL])).toEqual({ sampled: [NOTE_LABEL], recent: [NOTE_LABEL] });
		});

		it("are, of a type a component's delegation doesn't name, the unrestricted and the disclosed ones, in each read that names the type", async () => {
			const { store } = await held();
			const byName: Record<string, () => Promise<string[]>> = {
				versionOf: () => versionsRead(store),
				readRecords: () => ledgersRead("readRecords", store, AccessQuery.all),
				readRecord: () => ledgersRead("readRecord", store, AccessQuery.all),
			};
			for (const [read, ledgers] of Object.entries(byName)) {
				const readAs = async (reads: readonly string[]) => (await readingTo(Access.confidential, ledgers, reads)).sort();
				expect(await readAs([LEDGER]), `${read} of a type the delegation names`).toEqual([...ACCESS_BROADEST_FIRST].sort());
				expect(await readAs([NOTE_LABEL]), `${read} of another type`).toEqual(levelsWithin(Access.unrestricted).sort());
			}
		});

		it("are those whose version it reads, so a version doesn't state that the store holds a record its caller doesn't read", async () => {
			const { store } = await held();
			for (const ceiling of VISIBILITIES) expect((await readingTo(ceiling, () => versionsRead(store))).sort(), `within ${ceiling}`).toEqual(levelsWithin(ceiling).sort());
			const posted = await store.merge(noteOf("in the circle", Access.confidential, CIRCLE, {}));
			const versionAs = (audience: string) => callingAs(audience, () => store.versionOf({ label: NOTE_LABEL, id: posted }));
			expect(await versionAs(CIRCLE)).not.toBeNull();
			expect(await versionAs(OTHER)).toBeNull();
		});
	});
	describe(`what a read gives a caller of a record it doesn't read (${name})`, () => {
		afterEach(done);
		const LINK = LinkRelations.TARGET.rel;

		it("is what it gives where the store holds no such record, in each read of the store, by its value or its refusal", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			const holds = async (level: AccessLevel) => {
				await mergedAt(store, { "@type": LEDGER, id: level, name: level, generatedAtTime: WRITTEN }, level);
				await mergedAt(store, noteOf(`at ${level}`, level, undefined, { [LINK]: referenceTo(LEDGER, level) }), level);
			};
			const outcomesAt = (level: Visibility) => readingTo(level, () => outcomesOf(store, LEDGERS, FINDING_READS));
			const wider = levelsWithin(Access.unrestricted);
			for (const level of wider) await holds(level);
			const [toPublic, toPrivate] = [await outcomesAt(Access.unrestricted), await outcomesAt(Access.confidential)];
			await holds(Access.confidential);
			expect(await outcomesAt(Access.unrestricted)).toEqual(toPublic);
			// Each read finds the record for a caller that reads it, apart from a read at another level and one the store refuses every caller.
			const answered = Object.entries(await outcomesAt(Access.confidential)).filter(([, outcome]) => "read" in outcome);
			const unchanged = answered.flatMap(([read, outcome]) => (isDeepStrictEqual(outcome, toPrivate[read]) ? [read] : []));
			expect(unchanged).toEqual(answered.flatMap(([read]) => (wider.some((level) => read.endsWith(atLevel("", level))) ? [read] : [])));
		});

		// An id an IRI states as it is, so a read that names the record by its IRI alone states the id too.
		const [MARKED, NAMED] = ["mark", "named-by-a-mark"];
		/** Writes a Mark by each of `marks`, its id with its level, in one batch, each of which names the record `NAMED`. A Mark names the caller that writes it, so the record it names is
		 *  its writer. */
		const mark = async (store: IQuadStore, ...marks: [string, AccessLevel][]) => {
			const units = marks.map(([id, accessLevel]) => ({ "@type": MARK, id, generatedAtTime: WRITTEN, accessLevel, [LinkRelations.ATTRIBUTED_TO.rel]: NAMED }));
			await runInCall(callerAt({ held: actionsToReadAndWrite(Access.confidential, [...ACCESS_BROADEST_FIRST]), principal: NAMED }), () => mergeAll(store, units));
		};
		/** The reads of the Mark `MARKED` whose outcome names `NAMED` to a caller that reads to `level`. */
		const readsNaming = async (store: IQuadStore, level: Visibility) => {
			const marks: TNamedRecords = { label: MARK, schema: MarkSchema, ids: [MARKED], one: MARKED, field: LinkRelations.ATTRIBUTED_TO.rel };
			const outcomes = await readingTo(level, () => outcomesOf(store, marks, { ...FINDING_READS, ...FOLLOWING_READS }));
			return Object.entries(outcomes).flatMap(([read, outcome]) => (JSON.stringify(outcome).includes(NAMED) ? [read] : []));
		};
		const stating = ["readRecords", "readRecord", "getClusteredQuads", ...["by id", "as cards", ...Object.keys(FOLLOWING_READS)].map(recordsRead)];
		const everyRead = expect.arrayContaining(["get", "query", ...stating.map((read) => atLevel(read, AccessQuery.all))]);

		it("names a record no store holds, and doesn't name it once a store holds it, in each read of the record that references it", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			await mark(store, [MARKED, Access.unrestricted]);
			expect(await readsNaming(store, Access.unrestricted), "a record no store holds").toEqual(everyRead);
			await store.merge({ "@type": LEDGER, id: NAMED, name: "Named", generatedAtTime: WRITTEN, accessLevel: Access.confidential });
			expect(await readsNaming(store, Access.unrestricted)).toEqual([]);
			expect(await readsNaming(store, Access.confidential), "a caller that reads the record").toEqual(everyRead);
		});

		it.each<[string, [string, AccessLevel][][]]>([
			["a confidential record referenced it first", [[["private-mark", Access.confidential]], [[MARKED, Access.unrestricted]]]],
			[
				"one batch writes a confidential reference to it after the unrestricted one",
				[
					[
						[MARKED, Access.unrestricted],
						["private-mark", Access.confidential],
					],
				],
			],
			["the record was confidential when it referenced it", [[[MARKED, Access.confidential]], [[MARKED, Access.unrestricted]]]],
		])("names a record no store holds in each read of an unrestricted record that references it, where %s", async (_order, batches) => {
			const store = await make(AUDIENCE_DOMAINS);
			for (const marks of batches) await mark(store, ...marks);
			expect(await readsNaming(store, Access.unrestricted)).toEqual(everyRead);
		});
	});
	describe(`a write over a record its writer doesn't read (${name})`, () => {
		afterEach(done);
		const ALICE = "did:key:zAlice";
		const BOB = "did:key:zBob";
		/** The callers that don't read a confidential record: one whose limit is unrestricted, one a delegation confines to other types, and
		 *  one that holds no read action. */
		const UNREAD_BY: Record<string, TCallContext> = {
			[`a caller that reads to ${Access.unrestricted}`]: callerAt({ held: actionsToReadAndWrite(Access.unrestricted, [...ACCESS_BROADEST_FIRST]), principal: BOB }),
			"a caller that reads the confidential records of another type": callerAt({
				held: actionsToReadAndWrite(Access.confidential, [...ACCESS_BROADEST_FIRST]),
				principal: BOB,
				reads: [NOTE_LABEL],
			}),
			"a caller without a read action": callerAt({ held: [], principal: BOB }),
		};
		const ledgerOf = (id: string) => ({ "@type": LEDGER, id, name: "Secret", generatedAtTime: WRITTEN });
		const levelsHeld = async (store: IQuadStore, label: string, id: string) => [
			...new Set((await store.query({ namedGraph: label, subject: id })).map(({ accessLevel }) => accessLevel)),
		];
		const refusalOf = (label: string, id: string) => ({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: label, id } } });

		it("is refused where it states another level than the record's, alone and in a batch, and the record keeps its level", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			for (const [caller, call] of Object.entries(UNREAD_BY)) {
				await store.merge({ ...ledgerOf(caller), accessLevel: Access.confidential });
				const opened = { ...ledgerOf(caller), accessLevel: Access.unrestricted };
				await expect(
					runInCall(call, () => store.merge(opened)),
					caller,
				).rejects.toMatchObject(refusalOf(LEDGER, caller));
				expect(await runInCall(call, () => store.writeMany([{ verb: WRITE_VERB.merge, node: opened }])), `${caller}, in a batch`).toMatchObject([
					{ caused: refusalOf(LEDGER, caller) },
				]);
				expect(await levelsHeld(store, LEDGER, caller), caller).toEqual([Access.confidential]);
			}
		});

		it("is refused where it opens the text of a record, which its record's Body holds", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			const id = await store.merge(noteOf("a confidential text", Access.confidential, undefined, {}));
			const reader = callerAt({ held: [readAction(Access.unrestricted)], principal: BOB });
			await expect(runInCall(reader, () => store.merge({ "@type": NOTE_LABEL, "@id": id, accessLevel: Access.unrestricted }))).rejects.toMatchObject(refusalOf(NOTE_LABEL, id));
			const texts = await runInCall(reader, () => readUpTo(store, { accessLevel: AccessQuery.all, label: BODY_LABEL }, MAX_PAGE_ROWS));
			expect(texts, "the Bodies an unrestricted reader reads after the refusal").toEqual([]);
		});

		it("is written where it states the record's own level, or keeps the level the store holds", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			await store.merge({ ...ledgerOf(SECRET), accessLevel: Access.confidential });
			const reader = callerAt({ held: [readAction(Access.unrestricted)], principal: BOB });
			await runInCall(reader, () => store.merge({ "@type": LEDGER, "@id": SECRET, name: "Renamed", accessLevel: Access.confidential }));
			await runInCall(reader, () => store.merge({ "@type": LEDGER, "@id": SECRET, accessLevel: keptLevel(Access.unrestricted) }));
			expect(await levelsHeld(store, LEDGER, SECRET)).toEqual([Access.confidential]);
			expect(await store.get(SECRET, LinkRelations.NAME.rel, LEDGER)).toBe("Renamed");
		});

		it("is refused as a write of a record the store doesn't hold is, where it writes a held record alone", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			await store.merge({ ...ledgerOf(SECRET), accessLevel: Access.confidential });
			const reader = callerAt({ held: [readAction(Access.unrestricted)], principal: BOB });
			for (const id of [SECRET, "absent"])
				await expect(
					runInCall(reader, () => store.merge({ "@type": LEDGER, "@id": id, name: "Renamed", accessLevel: keptLevel() })),
					id,
				).rejects.toMatchObject({ ...refusalOf(LEDGER, id), message: expect.stringContaining(unreadLevelRefusal({ label: LEDGER, id })) });
			expect(await store.get(SECRET, LinkRelations.NAME.rel, LEDGER)).toBe(ledgerOf(SECRET).name);
		});

		it("reads an edge to a record its writer doesn't read as an edge to an absent one, alone and in a batch", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			await store.merge({ ...ledgerOf(SECRET), accessLevel: Access.confidential });
			const { "a caller without a read action": withoutRead, ...readers } = UNREAD_BY;
			const refusalsOf = async (call: TCallContext, target: string) => {
				const node = noteOf("on a ledger", Access.unrestricted, undefined, { [LinkRelations.TARGET.rel]: referenceTo(LEDGER, target) });
				const alone = await runInCall(call, () => store.merge(node)).then(
					() => "written",
					(err: unknown) => errorDetail(err),
				);
				const batched = await runInCall(call, () => store.writeMany([{ verb: WRITE_VERB.merge, node }]));
				return [alone, ...batched.map((ended) => ("refused" in ended ? ended.refused : "written"))].map((refused) => refused.replaceAll(target, "the target"));
			};
			for (const [caller, call] of Object.entries(readers)) {
				const refusals = await refusalsOf(call, SECRET);
				expect(refusals, caller).toEqual(await refusalsOf(call, "unwritten-ledger"));
				expect(refusals.join(), caller).toContain("the target");
			}
			if (withoutRead === undefined) throw new Error("the suite states a caller without a read action");
			for (const refused of await refusalsOf(withoutRead, SECRET)) expect(refused).toContain(WITHOUT_READ_REFUSAL);
		});

		it("isn't opened past a record it targets, by a write that states its level alone, in a batch that writes it first, or with the target unread", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			await store.merge({ ...ledgerOf(SECRET), accessLevel: Access.confidential });
			const about = (text: string) => noteOf(text, Access.confidential, undefined, { [LinkRelations.TARGET.rel]: referenceTo(LEDGER, SECRET) });
			const id = await store.merge(about("on a confidential ledger"));
			const opened = (note: string) => ({ "@type": NOTE_LABEL, "@id": note, accessLevel: Access.unrestricted });
			const reader = callerAt({ held: actionsToReadAndWrite(Access.confidential, [...ACCESS_BROADEST_FIRST]), principal: BOB });
			const reached = { label: LEDGER, id: SECRET, rel: LinkRelations.TARGET.rel };
			const breach = { part: { label: NOTE_LABEL, id }, level: Access.unrestricted, edge: reached, target: Access.confidential, read: true };
			await expect(runInCall(reader, () => store.merge(opened(id)))).rejects.toThrow(levelBreachRefused(breach).message);
			// A Note's id is derived from its text, so the batch opens the Note its first unit writes by the id an earlier write of the text gave.
			const derived = await store.merge(about("written and opened"));
			await store.remove({ label: NOTE_LABEL, id: derived });
			const ended = await runInCall(reader, () => store.writeMany([about("written and opened"), opened(derived)].map((node) => ({ verb: WRITE_VERB.merge, node }))));
			expect(ended).toMatchObject([{ id: derived }, { refused: expect.stringContaining(WIDER_THAN_EDGE_TARGET) }]);
			const ofNotes = callerAt({ held: actionsToReadAndWrite(Access.confidential, [...ACCESS_BROADEST_FIRST]), principal: BOB, reads: [NOTE_LABEL] });
			const refused = runInCall(ofNotes, () => store.merge(opened(id)));
			await expect(refused).rejects.toThrow(AN_UNREAD_RECORD);
			await expect(refused, "a writer that doesn't read the target isn't told which it is").rejects.not.toThrow(SECRET);
			await store.merge({ "@type": LEDGER, "@id": SECRET, accessLevel: Access.unrestricted });
			await runInCall(reader, () => store.merge(opened(id)));
			await store.merge({ "@type": LEDGER, "@id": SECRET, accessLevel: Access.confidential });
			expect(await levelsHeld(store, NOTE_LABEL, id), "a target narrowed again leaves the Note as it is").toEqual([Access.unrestricted]);
		});

		it("doesn't remove, or attribute to its writer, a record another made", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			const madeBy = (id: string, maker: string) => ({
				"@type": MARK,
				id,
				generatedAtTime: WRITTEN,
				accessLevel: Access.confidential,
				[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo(LEDGER, maker),
			});
			for (const [caller, call] of Object.entries(UNREAD_BY)) {
				await runInCall(callerAt({ held: [readAction(Access.confidential)], principal: ALICE }), () => store.create(madeBy(caller, ALICE)));
				const writes: Record<string, () => Promise<unknown>> = {
					"a removal": () => store.remove({ label: MARK, id: caller }),
					"a merge that names another maker": () => store.merge(madeBy(caller, BOB)),
				};
				for (const [write, act] of Object.entries(writes)) await expect(runInCall(call, act), `${write} by ${caller}`).rejects.toMatchObject(refusalOf(MARK, caller));
				const batched = await runInCall(call, () => store.writeMany([{ verb: WRITE_VERB.merge, node: madeBy(caller, BOB) }]));
				expect(batched, `a batch that names another maker by ${caller}`).toMatchObject([{ caused: refusalOf(MARK, caller) }]);
				expect(await store.query({ namedGraph: MARK, subject: caller, predicate: LinkRelations.ATTRIBUTED_TO.rel }), caller).toMatchObject([{ object: ALICE }]);
			}
		});

		it("keeps who made each record as another store of the instance states it, whoever has it copied", async () => {
			const store = await make(AUDIENCE_DOMAINS);
			const mark = { "@type": MARK, generatedAtTime: WRITTEN, accessLevel: Access.confidential };
			const copied = { ...mark, id: "copied", [LinkRelations.ATTRIBUTED_TO.rel]: referenceTo(LEDGER, ALICE) };
			const makersOf = async (id: string) => (await store.query({ namedGraph: MARK, subject: id, predicate: LinkRelations.ATTRIBUTED_TO.rel })).map(({ object }) => object);
			await runInCall(callerAt({ held: [EVERY_ACTION], principal: BOB }), () =>
				runEngineCopy(async () => {
					await store.create(copied);
					await store.create({ ...mark, id: "unattributed" });
				}),
			);
			expect({ copied: await makersOf("copied"), unattributed: await makersOf("unattributed") }).toEqual({ copied: [ALICE], unattributed: [] });
		});
	});
}
