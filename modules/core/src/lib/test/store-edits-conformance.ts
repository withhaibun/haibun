/**
 * The specification of an edit, which each store that holds its records as their record runs: core's store with levels, and a
 * consumer's graph engine. A write that changes a held record of a type that keeps its revisions stamps `updated` and keeps the earlier
 * state as a Revision, which is read no more widely than that state was, a type named from its text is renamed, a write that restates
 * what the store holds isn't an edit, the later of two edits from one read is refused, a record that is written once isn't changed, and a
 * removed record's revisions and drafts are removed with it. Each version a write leaves names the activity that wrote it, whose record
 * states who performed it.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	noteDomainDefinition,
	NOTE_LABEL,
	NoteRecord,
	LinkRelations,
	PersistedVertexSchema,
	PRINCIPAL_LABEL,
	REVISION_LABEL,
	RevisionSchema,
	SEQ_PATH_LABEL,
	type TDomainDefinition,
	type TRegisteredDomain,
	AccessQuery,
	WRITING_ACTIVITY_RELS,
} from "../domains/resources.js";
import { bodyDomainDefinition, revisionDomainDefinition } from "../domains/resource-domains.js";
import { BODY_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "../domains/record-labels.js";
import { ANOTHERS_CLIENT } from "../domains/draft-change.js";
import { fieldRefusal } from "../domains/refusal-terms.js";
import { DRAFT_SOURCE, TextDraftUpdateSchema, UPDATE_DRAFT, UPDATE_NONCE } from "../domains/text-draft.js";
import { updateWriting } from "./draft-changes.js";
import { WRITTEN_ONCE_ISSUE } from "../records/derivations/record-edits.js";
import { textDraftDomainDefinition, textDraftUpdateDomainDefinition } from "../domains/text-draft-domains.js";
import { quotedBodiesOf } from "../records/pipelines/anchor-digests.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import type { IQuadStore } from "../steps/ports.js";
import { newStoreChain, QuadStore } from "../steps/pipelines/quad-store.js";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import { readVersioned } from "../records/pipelines/record-versions.js";
import { readUpTo, recordOf } from "../records/pipelines/record-reads.js";
import { carriedActivities, writingActivities } from "../records/pipelines/writing-activities.js";
import { DEPENDS_ISSUE, ENGINE_WRITE_ISSUE, runCarrying, runEngineWrite, WRITER_STATED_ISSUE } from "../records/domains/engine-writes.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { carriedRefusal } from "../transport/domains/rpc-wire.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { ChangedSinceRead, curieOf, NODE_KEY, referencedIds, referenceTo, WRITE_VERB } from "../records/domains/unit.js";
import { nameMismatchRefusal } from "../records/derivations/unit-parts.js";
import { NOTE_TEXT_FIELD } from "../domains/note-domain.js";
import { declareDomain } from "../domains/declared-at.js";
import { aStepRecord } from "./actuality-records.js";
import { inTestStep, OPEN_TEST_LEVELS, TEST_ACTUALITY, testStepRecord, WRITER_DEFINITIONS } from "./declared-types.js";
import { resolveOrigin } from "../adapters/source-files.js";

export const [WRITTEN, EDITED] = ["2026-11-22T08:00:00.000Z", "2026-11-22T09:00:00.000Z"];

/** A type that keeps its revisions. */
export const DRAFT = "Draft";
export const DraftSchema = PersistedVertexSchema.extend({ id: z.string(), title: z.string(), generatedAtTime: z.string(), updated: z.string().optional() });
export const draftDefinition: TDomainDefinition = declareDomain({
	selectors: ["draft"],
	schema: DraftSchema,
	description: "A draft whose earlier states are kept",
	topology: {
		persistedAs: DRAFT,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel, title: LinkRelations.NAME.rel, updated: LinkRelations.UPDATED.rel },
		keepsRevisions: true,
		sortColumns: { generatedAtTime: "TIMESTAMPTZ" },
	},
});
/** The declarations every store under the suite holds: a Note with its Body, and a Draft, each of which keeps its revisions; the Revision;
 *  the draft of a text and its updates; and the step and the principal those records name as their writers. */
export const EDITS_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[noteDomainDefinition, bodyDomainDefinition, revisionDomainDefinition, textDraftDomainDefinition, textDraftUpdateDomainDefinition, ...WRITER_DEFINITIONS, draftDefinition],
	resolveOrigin,
);

const DRAFT_TYPE = { label: DRAFT, schema: DraftSchema };
/** The author of a Note the suite writes, the time it is written at, and its level: public,
 *  which a Note declares and each store under the suite declares for every type. An edit of the Note states the level the suite wrote it at. */
export const WRITER = { author: "did:example:a", generatedAtTime: WRITTEN, accessLevel: Access.public };

/** The clock of a store under the suite, whose time a case sets. */
export type TEditClock = { now: string };

/** Runs the specification against one store. `make` returns a store over `EDITS_DOMAINS` whose write time reads `clock`, empty. */
export function describeStoreEdits(
	name: string,
	make: (domains: Record<string, TRegisteredDomain>, clock: TEditClock) => IQuadStore | Promise<IQuadStore>,
	done?: () => Promise<void>,
): void {
	describe(`an edit of a record (${name})`, () => {
		const opened = async () => {
			const clock = { now: WRITTEN };
			return { clock, store: await make(EDITS_DOMAINS, clock) };
		};
		const revisionsIn = async (store: IQuadStore) =>
			(await readUpTo(store, { accessLevel: AccessQuery.all, label: REVISION_LABEL }, MAX_PAGE_ROWS)).map((record) => RevisionSchema.parse(record));

		/** Writes `body` as the text of the Note `id`, at the version the store holds. */
		const edit = async (store: IQuadStore, id: string, body: string) => {
			const { version } = await readVersioned(store, NoteRecord, id);
			await store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body }, version);
		};
		/** The earlier texts the store keeps of a Note's Body, the earliest edit first. */
		const earlierTexts = async (store: IQuadStore) =>
			(await revisionsIn(store))
				.map(({ fields, generatedAtTime }) => ({ at: generatedAtTime, content: JSON.parse(fields).content }))
				.filter(({ content }) => content !== undefined)
				.sort((a, b) => a.at.localeCompare(b.at))
				.map(({ content }) => content);

		it("stamps a Note's edit, renames it from its text, and keeps the earlier text and name", async () => {
			const { clock, store } = await opened();
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "The first text" });
			const written = await store.readRecord(NoteRecord, id, AccessQuery.all);
			expect([written?.name, written?.updated], "a written Note is named from its text, and isn't stamped").toEqual(["The first text", undefined]);
			clock.now = EDITED;
			await edit(store, id, "The edited text");
			const edited = await store.readRecord(NoteRecord, id, AccessQuery.all);
			expect([edited?.name, edited?.updated, edited?.generatedAtTime]).toEqual(["The edited text", EDITED, WRITTEN]);
			expect(await earlierTexts(store)).toEqual(["The first text"]);
			expect((await revisionsIn(store)).map(({ fields }) => JSON.parse(fields).name).filter((name) => name !== undefined)).toEqual(["The first text"]);
			await done?.();
		});

		it("keeps each earlier text of a Note whose text returns to an earlier one", async () => {
			const { clock, store } = await opened();
			const texts = ["First", "Second", "First", "Third"];
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: texts[0] });
			for (const [at, body] of texts.slice(1).entries()) {
				clock.now = new Date(Date.parse(EDITED) + at * 1000).toISOString();
				await edit(store, id, body);
			}
			expect(await earlierTexts(store)).toEqual(texts.slice(0, -1));
			await done?.();
		});

		it("doesn't stamp a write that states only the step that wrote the record again, as a dispatch of a step cell does", async () => {
			const { store } = await opened();
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "Text", [LinkRelations.SEQ_PATH.rel]: "actuality-1:0.1" });
			await store.merge({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, [LinkRelations.SEQ_PATH.rel]: "actuality-1:0.2" });
			expect((await store.readRecord(NoteRecord, id, AccessQuery.all))?.updated).toBeUndefined();
			expect(await revisionsIn(store)).toEqual([]);
			await done?.();
		});

		it("doesn't stamp a write that restates what the store holds, or changes the record's level alone", async () => {
			const { store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "Held", generatedAtTime: WRITTEN, accessLevel: Access.public });
			await store.merge({ "@type": DRAFT, id: "d1", title: "Held", accessLevel: Access.public });
			await store.merge({ "@type": DRAFT, id: "d1", accessLevel: Access.public });
			expect((await store.readRecord(DRAFT_TYPE, "d1", AccessQuery.all))?.updated).toBeUndefined();
			expect(await revisionsIn(store)).toEqual([]);
			await done?.();
		});

		it("keeps an earlier state at the level it was read at, where one write edits the record and opens it", async () => {
			const { store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "Private", generatedAtTime: WRITTEN, accessLevel: Access.private });
			await store.merge({ "@type": DRAFT, id: "d1", title: "For everyone", accessLevel: Access.public });
			expect((await revisionsIn(store)).map(({ accessLevel, fields }) => [accessLevel, JSON.parse(fields).title])).toEqual([[Access.private, "Private"]]);
			await done?.();
		});

		it("keeps an earlier state at the record's new level, where one write edits the record and restricts it", async () => {
			const { store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "For everyone", generatedAtTime: WRITTEN, accessLevel: Access.public });
			await store.merge({ "@type": DRAFT, id: "d1", title: "Private", accessLevel: Access.private });
			expect((await revisionsIn(store)).map(({ accessLevel, fields }) => [accessLevel, JSON.parse(fields).title])).toEqual([[Access.private, "For everyone"]]);
			await done?.();
		});

		/** The types of the records that state something of a Note or of its text alone. */
		const STATED_OF_A_NOTE = [REVISION_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL];
		/** The relations by which a record of those types depends on its target. */
		const DEPENDS_BY: readonly string[] = [LinkRelations.REVISION_OF.rel, DRAFT_SOURCE, UPDATE_DRAFT];
		/** The levels of the records of each of those types that the store holds. */
		const levelsStated = (store: IQuadStore) =>
			Promise.all(STATED_OF_A_NOTE.map(async (label) => (await readUpTo(store, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS)).map((record) => record.accessLevel)));
		/** Writes a Note, edits its text, and writes a draft of the text with one update, each at the Note's level, and returns the Note's id. */
		const editedAndDrafted = async (store: IQuadStore, text: string) => {
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: text });
			await edit(store, id, `${text}, edited`);
			const [body] = await quotedBodiesOf(store, { label: NOTE_LABEL, id });
			if (body === undefined) throw new Error("a written Note holds its text in a Body, and this one holds none");
			const source = { accessLevel: WRITER.accessLevel, [DRAFT_SOURCE]: body.id, sourceDigest: body.digest, generatedAtTime: EDITED };
			const draft = await store.merge({ "@type": TEXT_DRAFT_LABEL, id: `draft-${text}`, ...source });
			await store.merge({ "@type": TEXT_DRAFT_UPDATE_LABEL, [UPDATE_NONCE]: `update-${text}`, ...source, [UPDATE_DRAFT]: draft, update: updateWriting(`update-${text}`, "Rye") });
			return id;
		};

		it("removes a record's revisions, and the drafts of its text with their updates, with the record alone", async () => {
			const { store } = await opened();
			const heldAfter = async () => (await levelsStated(store)).map(({ length }) => length);
			const [removed] = [await editedAndDrafted(store, "One"), await editedAndDrafted(store, "Two")];
			expect(await heldAfter(), "each Note's edit keeps its earlier text and its earlier name").toEqual([4, 2, 2]);
			await store.remove({ label: NOTE_LABEL, id: removed });
			expect(await heldAfter()).toEqual([2, 1, 1]);
			await done?.();
		});

		it("restricts a record's revisions, and the drafts of its text with their updates, with the record alone, and opens none with it", async () => {
			const { store } = await opened();
			const [restricted] = [await editedAndDrafted(store, "One"), await editedAndDrafted(store, "Two")];
			const [shut, open] = [Access.private, Access.public];
			const sorted = async () => (await levelsStated(store)).map((levels) => levels.sort());
			await store.merge({ "@type": NOTE_LABEL, "@id": restricted, accessLevel: shut });
			const after = [
				[shut, shut, open, open],
				[shut, open],
				[shut, open],
			];
			expect(await sorted()).toEqual(after);
			await store.merge({ "@type": NOTE_LABEL, "@id": restricted, accessLevel: open });
			expect(await sorted(), "a draft holds what its writers deleted, so a record that is opened again doesn't open it").toEqual(after);
			await done?.();
		});

		it("refuses to remove the link from a revision, a draft or an update to what it depends on, through which a restriction of its record reaches it", async () => {
			const { store } = await opened();
			await editedAndDrafted(store, "One");
			const refused = new Set<string>();
			for (const label of STATED_OF_A_NOTE)
				for (const { id } of await readUpTo(store, { accessLevel: AccessQuery.all, label }, MAX_PAGE_ROWS))
					for (const { predicate, object, objectType } of await store.query({ subject: String(id), namedGraph: label })) {
						if (!DEPENDS_BY.includes(predicate)) continue;
						const removal = { label, id: String(id), edge: { rel: predicate, to: { label: String(objectType), id: String(object) } } };
						await expect(store.remove(removal)).rejects.toMatchObject(fieldRefusal(predicate, DEPENDS_ISSUE));
						refused.add(`${label} ${predicate}`);
					}
			expect([...refused].sort()).toEqual([
				`${REVISION_LABEL} revisionOf`,
				`${TEXT_DRAFT_LABEL} hasSource`,
				`${TEXT_DRAFT_UPDATE_LABEL} hasSource`,
				`${TEXT_DRAFT_UPDATE_LABEL} isPartOf`,
			]);
			await done?.();
		});

		it("writes a record of a type that is written once again as it is held, at its first time and at the level a write restricts it to, and refuses another value of it", async () => {
			const { store } = await opened();
			await editedAndDrafted(store, "One");
			const [held] = await readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_DRAFT_UPDATE_LABEL }, MAX_PAGE_ROWS);
			const { id, nonce, isPartOf, hasSource, sourceDigest, update, generatedAtTime } = TextDraftUpdateSchema.parse(held);
			const stated = { "@type": TEXT_DRAFT_UPDATE_LABEL, nonce, accessLevel: Access.public, isPartOf, hasSource, sourceDigest, update };
			const read = async () => TextDraftUpdateSchema.parse(await store.readRecord({ label: TEXT_DRAFT_UPDATE_LABEL, schema: TextDraftUpdateSchema }, id, AccessQuery.all));
			expect(await store.merge({ ...stated, generatedAtTime: WRITTEN })).toBe(id);
			expect((await read()).generatedAtTime).toBe(generatedAtTime);
			await expect(store.merge({ ...stated, update: updateWriting(id, "Barley") })).rejects.toMatchObject(fieldRefusal("update", WRITTEN_ONCE_ISSUE));
			await store.merge({ ...stated, accessLevel: Access.private });
			expect(await read()).toMatchObject({ update, accessLevel: Access.private });
			await expect(store.merge(stated), "a write that opens it to more readers").rejects.toMatchObject(fieldRefusal(LinkRelations.ACCESS_LEVEL.rel, WRITTEN_ONCE_ISSUE));
			await done?.();
		});

		it("refuses an update of a draft that writes as the client of another update, whose place each page would give to the update it reads first", async () => {
			const { store } = await opened();
			await editedAndDrafted(store, "One");
			const [held] = await readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_DRAFT_UPDATE_LABEL }, MAX_PAGE_ROWS);
			const { id: _held, ...stated } = { "@type": TEXT_DRAFT_UPDATE_LABEL, ...TextDraftUpdateSchema.parse(held) };
			await expect(store.merge({ ...stated, [UPDATE_NONCE]: "update-forged" })).rejects.toThrow(ANOTHERS_CLIENT);
			expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_DRAFT_UPDATE_LABEL }, MAX_PAGE_ROWS)).toHaveLength(1);
			await done?.();
		});

		it("moves a record's text with the record, where a write states the record's level alone", async () => {
			const { store } = await opened();
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "The text" });
			const textsAtPublic = async () => (await readUpTo(store, { accessLevel: Access.public, label: BODY_LABEL }, MAX_PAGE_ROWS)).length;
			await store.merge({ "@type": NOTE_LABEL, "@id": id, accessLevel: Access.private });
			expect(await textsAtPublic(), "a public reader doesn't read the text of a Note made private").toBe(0);
			await store.merge({ "@type": NOTE_LABEL, "@id": id, accessLevel: Access.public });
			expect(await textsAtPublic(), "a public reader reads the text of a Note made public").toBe(1);
			await done?.();
		});

		it("restricts the revision that one unit of a batch writes, where a later unit restricts its record", async () => {
			const { store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "First", generatedAtTime: WRITTEN, accessLevel: Access.public });
			const wrote = await store.writeMany([
				{ verb: WRITE_VERB.merge, node: { "@type": DRAFT, id: "d1", title: "Second", accessLevel: Access.public } },
				{ verb: WRITE_VERB.merge, node: { "@type": DRAFT, id: "d1", accessLevel: Access.private } },
			]);
			expect(wrote).toMatchObject([
				{ id: "d1", accessLevel: Access.public },
				{ id: "d1", accessLevel: Access.private },
			]);
			expect((await revisionsIn(store)).map(({ accessLevel }) => accessLevel)).toEqual([Access.private]);
			await done?.();
		});

		it("keeps each earlier state of a type that keeps its revisions, at the record's level, naming the record", async () => {
			const { clock, store } = await opened();
			await store.create({ "@type": DRAFT, id: "d1", title: "First", generatedAtTime: WRITTEN, accessLevel: Access.public });
			clock.now = EDITED;
			await store.merge({ "@type": DRAFT, id: "d1", title: "Second", accessLevel: Access.public });
			const revisions = await revisionsIn(store);
			expect(revisions.map(({ accessLevel, generatedAtTime }) => [accessLevel, generatedAtTime])).toEqual([[Access.public, EDITED]]);
			expect(JSON.parse(revisions[0]?.fields ?? "{}")).toMatchObject({ title: "First" });
			const [named] = await store.query({ subject: revisions[0]?.id, predicate: LinkRelations.REVISION_OF.rel, namedGraph: REVISION_LABEL });
			expect(String(named?.object)).toContain("d1");
			expect((await store.readRecord(DRAFT_TYPE, "d1", AccessQuery.all))?.updated).toBe(EDITED);
			await done?.();
		});

		/** What a record names as the activity that wrote its first version, and as the one that wrote its latest where another did. */
		const writersOf = (store: IQuadStore, label: string, id: string) =>
			Promise.all(
				[LinkRelations.WAS_GENERATED_BY.rel, LinkRelations.WAS_REVISED_BY.rel].map(async (predicate) =>
					(await store.query({ subject: id, predicate, namedGraph: label })).map(({ object, objectType }) => [objectType, object]),
				),
			);
		const step = (seqPath: string) => [SEQ_PATH_LABEL, testStepRecord(seqPath)];

		it("names the step that wrote each version of a record: its first, its latest and each earlier state it keeps", async () => {
			const { store } = await opened();
			const titled = (title: string) => ({ "@type": DRAFT, id: "d1", title, accessLevel: Access.public });
			await inTestStep("1", () => store.create({ ...titled("First"), generatedAtTime: WRITTEN }));
			expect(await writersOf(store, DRAFT, "d1"), "a record's first write").toEqual([[step("1")], []]);
			await inTestStep("2", () => store.merge(titled("Second")));
			expect(await writersOf(store, DRAFT, "d1"), "an edit").toEqual([[step("1")], [step("2")]]);
			await inTestStep("3", () => store.merge(titled("Second")));
			expect(await writersOf(store, DRAFT, "d1"), "a write that restates what the store holds leaves no version").toEqual([[step("1")], [step("2")]]);
			await inTestStep("4", () => store.writeMany([{ verb: WRITE_VERB.merge, node: titled("Third") }]));
			expect(await writersOf(store, DRAFT, "d1"), "an edit in a batch takes the place of the edit before it").toEqual([[step("1")], [step("4")]]);
			const kept = await Promise.all((await revisionsIn(store)).map(async ({ id, fields }) => [JSON.parse(fields).title, ...(await writersOf(store, REVISION_LABEL, id))]));
			expect(kept.sort(), "each earlier state names the edit that kept it").toEqual([
				["First", [step("2")], []],
				["Second", [step("4")], []],
			]);
			await done?.();
		});

		it("names the step that edits a record's text alone as the writer of the record", async () => {
			const { store } = await opened();
			const id = await inTestStep("1", () => store.create({ "@type": NOTE_LABEL, ...WRITER, body: "One title\nthe first text" }));
			const { version } = await readVersioned(store, NoteRecord, id);
			await inTestStep("2", () => store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body: "One title\nthe second text" }, version));
			expect(await writersOf(store, NOTE_LABEL, id)).toEqual([[step("1")], [step("2")]]);
			await done?.();
		});

		it("keeps the activities that wrote a record as another store of the instance moves the record here", async () => {
			const { store } = await opened();
			const from = new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(EDITS_DOMAINS));
			const titled = (id: string, title: string) => ({ "@type": DRAFT, id, title, generatedAtTime: WRITTEN, accessLevel: Access.public });
			await recordStep(from, "1", "did:example:person");
			await inTestStep("1", () => from.merge(titled("written", "First")));
			await inTestStep("1", () => from.merge(titled("revised", "First")));
			await inTestStep("2", () => from.merge(titled("revised", "Second")));
			await inTestStep("3", () => from.registerStore(store, [DRAFT, SEQ_PATH_LABEL]));
			expect(await writersOf(store, DRAFT, "written"), "a move leaves no version").toEqual([[step("1")], []]);
			expect(await writersOf(store, DRAFT, "revised")).toEqual([[step("1")], [step("2")]]);
			expect(await writersOf(store, SEQ_PATH_LABEL, testStepRecord("1"))).toEqual([[], []]);
			expect(await recordOf(store, SEQ_PATH_LABEL, testStepRecord("1"), AccessQuery.all)).toMatchObject({ performedBy: "did:example:person" });
			await done?.();
		});

		/** The refusal a write or a removal throws, as its caller reads it, or undefined where the store makes it. */
		const refusalOf = async (write: () => Promise<unknown>) => {
			try {
				await write();
				return undefined;
			} catch (caught) {
				return carriedRefusal(caught).refused;
			}
		};

		it("refuses a write of each verb that states what wrote a record, alone and in a batch, and a removal of what the store states", async () => {
			const { store } = await opened();
			const titled = (title: string) => ({ "@type": DRAFT, title, accessLevel: Access.public });
			await inTestStep("1", () => store.create({ ...titled("First"), id: "d1", generatedAtTime: WRITTEN }));
			await inTestStep("2", () => store.merge({ ...titled("Second"), id: "d1" }));
			const { version } = await readVersioned(store, DRAFT_TYPE, "d1");
			for (const rel of WRITING_ACTIVITY_RELS) {
				const refused = { cause: REFUSAL_CAUSE.invalid, field: rel, issue: WRITER_STATED_ISSUE };
				const forged = { [rel]: referenceTo(SEQ_PATH_LABEL, testStepRecord("9")) };
				const node = { ...titled("Third"), id: "d1", ...forged };
				const writes: [string, () => Promise<unknown>][] = [
					["a create", () => store.create({ ...titled("Another"), id: "d2", generatedAtTime: WRITTEN, ...forged })],
					["a merge", () => store.merge(node)],
					["an update", () => store.update(node, version)],
					["a write of the edge alone", () => store.merge({ "@type": DRAFT, "@id": "d1", accessLevel: Access.public, ...forged })],
					["a write that clears the edge", () => store.merge({ "@type": DRAFT, "@id": "d1", accessLevel: Access.public, [rel]: null })],
					["a write of the step in progress itself", () => store.merge({ ...node, [rel]: referenceTo(SEQ_PATH_LABEL, testStepRecord("3")) })],
					["a removal", () => store.remove({ label: DRAFT, id: "d1", edge: { rel, to: { label: SEQ_PATH_LABEL, id: testStepRecord("1") } } })],
				];
				for (const [said, write] of writes) expect(await inTestStep("3", () => refusalOf(write)), `${said} that states ${rel}`).toEqual(refused);
				expect(await inTestStep("3", () => store.writeMany([{ verb: WRITE_VERB.merge, node }])), `a unit of a batch that states ${rel}`).toMatchObject([{ caused: { refused } }]);
			}
			expect(await writersOf(store, DRAFT, "d1")).toEqual([[step("1")], [step("2")]]);
			expect(await store.versionOf({ label: DRAFT, id: "d2" })).toBeNull();
			await done?.();
		});

		/** A step of another instance's actuality, and its record. */
		const ELSEWHERE = "77-1.0.1";
		const elsewhere = (stated: Record<string, unknown> = {}) => aStepRecord(ELSEWHERE, Date.parse(WRITTEN), { accessLevel: WRITER.accessLevel, ...stated });
		/** Runs `write` as one that carries the activities `ids` names for `writer`. */
		const carrying = async <T>(store: IQuadStore, writer: string | undefined, write: () => Promise<T>, ids: readonly string[] = [ELSEWHERE]): Promise<T> => {
			const { allowed } = await carriedActivities(store, ids, TEST_ACTUALITY, writer);
			return await runCarrying({ activities: allowed, keepsGeneration: false }, write);
		};
		/** Writes the record of a step of this instance that `performer` performed, as the engine does. */
		const recordStep = (store: IQuadStore, seqPath: string, performer: string, stated: Record<string, unknown> = {}) =>
			runEngineWrite(() => store.merge(aStepRecord(testStepRecord(seqPath), Date.parse(WRITTEN), { performedBy: performer, endedAtTime: WRITTEN, ...stated })));

		it("keeps what a document states generated a record beside the step that imports it, and leaves out what revised it there", async () => {
			const { store } = await opened();
			const document = {
				"@type": NOTE_LABEL,
				...WRITER,
				body: "A note from elsewhere",
				wasGeneratedBy: referenceTo(SEQ_PATH_LABEL, ELSEWHERE),
				wasRevisedBy: referenceTo(SEQ_PATH_LABEL, "77-1.0.2"),
			};
			const id = await inTestStep("1", () => runCarrying({ activities: new Map(), keepsGeneration: true }, () => store.create(document)));
			expect(await writersOf(store, NOTE_LABEL, id)).toEqual([[[SEQ_PATH_LABEL, ELSEWHERE]], [step("1")]]);
			await done?.();
		});

		it("keeps the id a document states of an edited record, and refuses a caller's create that takes the id another author's record derives", async () => {
			const { store } = await opened();
			const id = await inTestStep("1", () => store.create({ "@type": NOTE_LABEL, ...WRITER, body: "The first text" }));
			await store.remove({ label: NOTE_LABEL, id });
			const edited = { "@type": NOTE_LABEL, ...WRITER, id, author: "did:example:another", body: "Another text", updated: EDITED };
			const create = () => inTestStep("2", () => store.create(edited));
			const taken = { cause: REFUSAL_CAUSE.mismatch, field: "id", stated: id };
			expect(await refusalOf(create), "a caller's create").toMatchObject(taken);
			expect(await refusalOf(() => runCarrying({ activities: new Map(), keepsGeneration: false }, create)), "a write that another instance's caller makes here").toMatchObject(
				taken,
			);
			expect(await runCarrying({ activities: new Map(), keepsGeneration: true }, create), "a document's record").toBe(id);
			await done?.();
		});

		it("refuses a write and a removal of an activity's record outside the engine, whose performer a caller could state", async () => {
			const { store } = await opened();
			await recordStep(store, "1", "did:example:person");
			const refused = { cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: ENGINE_WRITE_ISSUE };
			const id = testStepRecord("1");
			const forged = { "@type": SEQ_PATH_LABEL, "@id": id, accessLevel: Access.private };
			const writes: [string, () => Promise<unknown>][] = [
				["a create", () => store.create(aStepRecord(testStepRecord("5"), Date.parse(WRITTEN)))],
				["another performer", () => store.merge({ ...forged, performedBy: "did:example:another" })],
				["another turn's level", () => store.merge({ ...forged, turnCeiling: Access.public })],
				["a removal", () => store.remove({ label: SEQ_PATH_LABEL, id })],
				["a removal of its performer", () => store.remove({ label: SEQ_PATH_LABEL, id, edge: { rel: "performedBy", to: { label: PRINCIPAL_LABEL, id: "did:example:person" } } })],
				[
					"a create carried from another instance",
					() => carrying(store, "did:example:sibling", () => store.create(aStepRecord(testStepRecord("5"), Date.parse(WRITTEN))), [testStepRecord("5")]),
				],
			];
			for (const [said, write] of writes) expect(await inTestStep("3", () => refusalOf(write)), said).toEqual(refused);
			await done?.();
		});

		it("lets the principal who brought an activity's record from another instance change it, and nobody else", async () => {
			const { store } = await opened();
			await recordStep(store, "1", "did:example:sibling");
			await recordStep(store, "2", "did:example:another");
			await inTestStep("1", () => carrying(store, "did:example:sibling", () => store.merge(elsewhere())));
			expect(await writersOf(store, SEQ_PATH_LABEL, ELSEWHERE), "a step from elsewhere names the activity that brought it").toEqual([[step("1")], []]);
			await inTestStep("1", () => carrying(store, "did:example:sibling", () => store.merge(elsewhere({ stepText: "a step that ended" }))));
			const change = (writer: string | undefined) => () => carrying(store, writer, () => store.merge(elsewhere({ stepText: "a forged step" })));
			const refused = { cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: ENGINE_WRITE_ISSUE };
			for (const writer of ["did:example:another", undefined]) expect(await inTestStep("2", () => refusalOf(change(writer))), String(writer)).toEqual(refused);
			const { allowed } = await carriedActivities(store, ["77-1.0.3"], TEST_ACTUALITY, "did:example:another");
			await inTestStep("1", () => carrying(store, "did:example:sibling", () => store.merge(aStepRecord("77-1.0.3", Date.parse(WRITTEN))), ["77-1.0.3"]));
			await expect(
				inTestStep("2", () =>
					runCarrying({ activities: allowed, keepsGeneration: false }, () => store.merge(aStepRecord("77-1.0.3", Date.parse(WRITTEN), { stepText: "a race" }))),
				),
				"a write allowed before another caller wrote the activity",
			).rejects.toThrow(ChangedSinceRead);
			expect(await recordOf(store, SEQ_PATH_LABEL, ELSEWHERE, AccessQuery.all)).toMatchObject({ stepText: "a step that ended" });
			await done?.();
		});

		it("returns the activities that wrote a record as this instance recorded them, the latest and the first, and none where one isn't known", async () => {
			const { store } = await opened();
			const titled = (id: string, title: string) => ({ "@type": DRAFT, id, title, accessLevel: Access.public, generatedAtTime: WRITTEN });
			const names = ["ended", "revised", "running", "begun", "unrecorded", "imported", "importedHere"].map((id) => ({ label: DRAFT, id }));
			await recordStep(store, "1", "did:example:person");
			await recordStep(store, "2", "did:example:model", { turnCeiling: Access.private });
			await runEngineWrite(() => store.merge(aStepRecord(testStepRecord("3"), Date.parse(WRITTEN), { endedAtTime: undefined })));
			await inTestStep("1", () => store.create(titled("ended", "One")));
			await inTestStep("1", () => store.create(titled("revised", "One")));
			await inTestStep("2", () => store.merge(titled("revised", "Two")));
			await inTestStep("3", () => store.create(titled("running", "One")));
			await inTestStep("3", () => store.create(titled("begun", "One")));
			await inTestStep("1", () => store.merge(titled("begun", "Two")));
			await inTestStep("4", () => store.create(titled("unrecorded", "One")));
			const importing = (id: string, generatedBy: string) => () =>
				runCarrying({ activities: new Map(), keepsGeneration: true }, () => store.create({ ...titled(id, "One"), wasGeneratedBy: referenceTo(SEQ_PATH_LABEL, generatedBy) }));
			await inTestStep("4", importing("imported", testStepRecord("1")));
			await inTestStep("1", importing("importedHere", ELSEWHERE));
			const written = await writingActivities(store, names);
			expect(Object.fromEntries([...written].map(([curie, writers]) => [curie, writers.map(({ performedBy }) => referencedIds(performedBy))]))).toEqual({
				[curieOf({ label: DRAFT, id: "ended" })]: [["did:example:person"]],
				[curieOf({ label: DRAFT, id: "revised" })]: [["did:example:model"], ["did:example:person"]],
				[curieOf({ label: DRAFT, id: "importedHere" })]: [["did:example:person"]],
			});
			await done?.();
		});

		it("names no writer beside an activity's own record, which states who performed it, nor on what that record owns", async () => {
			const { store } = await opened();
			const id = testStepRecord("1");
			await inTestStep("2", () => runEngineWrite(() => store.create(aStepRecord(id, Date.parse(WRITTEN), { result: "what the step returned", accessLevel: WRITER.accessLevel }))));
			const [body, ...others] = await store.query({ subject: id, predicate: LinkRelations.HAS_BODY.rel, namedGraph: SEQ_PATH_LABEL });
			expect(others).toEqual([]);
			expect([await writersOf(store, SEQ_PATH_LABEL, id), await writersOf(store, BODY_LABEL, String(body?.object))]).toEqual([
				[[], []],
				[[], []],
			]);
			await done?.();
		});

		it("refuses the later of two edits from one read", async () => {
			const { store } = await opened();
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "The first text" });
			const { version } = await readVersioned(store, NoteRecord, id);
			await store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body: "One edit" }, version);
			await expect(store.update({ "@type": NOTE_LABEL, "@id": id, accessLevel: WRITER.accessLevel, body: "Another edit" }, version)).rejects.toThrow(ChangedSinceRead);
			await done?.();
		});

		it("admits a record that restates the name its text gives, as an export states it, and refuses another name", async () => {
			const { store } = await opened();
			await expect(store.create({ "@type": NOTE_LABEL, ...WRITER, body: "Text", name: "Another name" })).rejects.toThrow(nameMismatchRefusal(NOTE_LABEL, NOTE_TEXT_FIELD));
			const id = await store.create({ "@type": NOTE_LABEL, ...WRITER, body: "Text", name: "Text" });
			expect((await store.readRecord(NoteRecord, id, AccessQuery.all))?.name).toBe("Text");
			await done?.();
		});
	});
}
