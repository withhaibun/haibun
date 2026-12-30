/**
 * The specification of who a record's store states wrote it, which each store that holds its records as their record runs. A change of a record is a change of one of its
 * fields or of one of its edges, an edge's removal included, whichever write makes it. The store links the activity that made the latest change, and each model that took part in
 * it. A record that another owns is part of its owner's content, so a change of it alone is a change of each owner, and needs what a write of the owner needs.
 */
import { OUTSIDE_ACTIVITY_LABEL } from "../domains/record-labels.js";
import { MAKER } from "../domains/domain-topology.js";
import { MADE_HERE } from "../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { callerAt, runAsInstance, runInCall, type TBoundaryCaller } from "../domains/capability-context.js";
import { declareDomain } from "../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { EARL_LABEL, EARL_MODE, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, waypointTestCase } from "../domains/earl.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { itemAt } from "../domains/item-at.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { BODY_LABEL, HAS_BODY_EDGE, PRINCIPAL_LABEL, REVISION_LABEL } from "../domains/record-labels.js";
import { fieldRefusal } from "../domains/refusal-terms.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../domains/refusal.js";
import { bodyDomainDefinition, revisionDomainDefinition } from "../domains/resource-domains.js";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	AccessQuery,
	BODY_DIGEST,
	SOURCE_DIGEST,
	LinkRelations,
	PersistedVertexSchema,
	SEQ_PATH_LABEL,
	type TDomainDefinition,
	type THypermediaTopology,
} from "../domains/resources.js";
import { actionsToReadAndWrite, heldOutsideAudience, readAction, writeAction } from "../domains/actions.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { WIDER_THAN_EDGE_TARGET } from "../records/derivations/level-bounds.js";
import { OWNERS_BOUND, SECOND_OWNER_ISSUE } from "../records/derivations/record-changes.js";
import { WRITTEN_ONCE_ISSUE, writtenOnceRefusal } from "../records/derivations/record-edits.js";
import { ENGINE_WRITE_ISSUE, runImporting, runEngineCopy, runEngineWrite, STEPS_WRITE_ISSUE } from "../records/domains/engine-writes.js";
import { keptLevel, NODE_KEY, referenceTo, WRITE_VERB, type TMergeNode, type TNode, type TRecordName } from "../records/domains/unit.js";
import { writeEarlAssertions } from "../records/pipelines/earl-assertions.js";
import { readUpTo } from "../records/pipelines/record-reads.js";
import type { IQuadStore } from "../steps/ports.js";
import type { TRegisteredDomain } from "../domains/resources.js";
import { aStepRecord } from "./actuality-records.js";
import { inTestCallOf, inTestStep, testStepRecord, WRITER_DEFINITIONS, writersOf } from "./declared-types.js";
import { aTurn, personCall } from "./lib.js";

const AT = "2026-12-25T08:00:00.000Z";
/** The relations of a letter: every letter it answers, the one letter it opens with, and the letter it encloses, which a field names. A folder's relation to the letters and folders it owns. */
const [ANSWERS, OPENS_WITH, ENCLOSES, HOLDS, NEAR] = ["answers", "opensWith", "encloses", "holds", "near"];
const [MADE_BY, QUOTES] = [LinkRelations.ATTRIBUTED_TO.rel, LinkRelations.HAS_SOURCE.rel];
/** The audience a letter is addressed to, where it is addressed to one. */
const CLUB = "the-club";
/** A letter, whose text is a Body it owns; one whose type keeps its revisions; one that is written once; one that only its steps write; and one whose text the engine alone writes. A folder
 *  owns letters and folders. */
const [LETTER, KEPT, STATUTE, DECREE, SEALED, FOLDER] = ["Letter", "KeptLetter", "Statute", "Decree", "SealedLetter", "Folder"];

const letterOf = (
	persistedAs: string,
	stated: Pick<THypermediaTopology, "keepsRevisions" | "writtenOnce" | "writtenByEngine"> = {},
	sealed?: { writtenByEngine: true },
): TDomainDefinition =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		description: `A ${persistedAs}`,
		schema: PersistedVertexSchema.extend({
			id: z.string(),
			title: z.string().optional(),
			content: z.string().optional(),
			generatedAtTime: z.string(),
			updated: z.string().optional(),
			[ENCLOSES]: z.string().optional(),
		}),
		topology: {
			persistedAs,
			identity: MADE_HERE,
			id: "id",
			accessLevel: ACCESS_BROADEST_FIRST,
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				title: LinkRelations.NAME.rel,
				content: { rel: LinkRelations.CONTENT.rel, mediaType: MEDIA_TYPE.plain, ...sealed },
				updated: LinkRelations.UPDATED.rel,
			},
			edges: {
				[ANSWERS]: { rel: LinkRelations.IN_REPLY_TO.rel, range: persistedAs, reference: true },
				[OPENS_WITH]: { rel: LinkRelations.PART_OF.rel, range: persistedAs, reference: true, functional: true },
				[ENCLOSES]: { rel: LinkRelations.ATTACHMENT.rel, range: persistedAs, reference: true },
				[LinkRelations.AUDIENCE.rel]: { rel: LinkRelations.AUDIENCE.rel, range: persistedAs, reference: true, maker: MAKER.source },
			},
			...stated,
		},
	});
const folderDefinition: TDomainDefinition = declareDomain({
	selectors: ["folder"],
	description: "A folder, which owns what it holds",
	schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string() }),
	topology: {
		persistedAs: FOLDER,
		identity: MADE_HERE,
		id: "id",
		accessLevel: ACCESS_BROADEST_FIRST,
		properties: { id: LinkRelations.IDENTIFIER.rel },
		edges: { [HOLDS]: { rel: LinkRelations.CONTEXT.rel, range: [LETTER, FOLDER], owns: true } },
	},
});

/** A record of the pantry, by its type: one that its title and its book name, one whose shelf and place no other holds, one whose fields are checked together, one that names who made it, and one that quotes a text. */
const [RECIPE, JAR, TIMER, LABELLED, QUOTED] = ["Recipe", "Jar", "Timer", "Labelled", "Quoted"];
const pantryOf = (
	persistedAs: string,
	fields: readonly string[],
	stated: Partial<Pick<THypermediaTopology, "identity" | "unique" | "edges">> = {},
	check: (held: Record<string, unknown>) => boolean = () => true,
) => {
	const schema = PersistedVertexSchema.extend({ id: z.string(), ...Object.fromEntries(fields.map((field) => [field, z.string().optional()])), generatedAtTime: z.string() });
	const properties = Object.fromEntries(fields.map((field) => [field, field === SOURCE_DIGEST ? LinkRelations.SOURCE_DIGEST.rel : LinkRelations.TAG.rel]));
	return declareDomain({
		selectors: [persistedAs.toLowerCase()],
		description: `A ${persistedAs}`,
		schema: persistedAs === TIMER ? schema.refine(check, "a timer states its end or its duration") : schema,
		topology: { persistedAs, identity: MADE_HERE, id: "id", accessLevel: ACCESS_BROADEST_FIRST, properties: { id: LinkRelations.IDENTIFIER.rel, ...properties }, ...stated },
	});
};
const pantry = [
	pantryOf(RECIPE, ["title", "book", "servings"], { identity: [{ key: ["title", "book"] }] }),
	pantryOf(JAR, ["shelf", "place", "holds"], { unique: [["shelf", "place"]] }),
	pantryOf(
		TIMER,
		["ends", "lasts"],
		{ edges: { [NEAR]: { rel: LinkRelations.CONTEXT.rel, range: LETTER, reference: true } } },
		({ ends, lasts }) => ends === undefined || lasts === undefined,
	),
	pantryOf(LABELLED, ["title"], { edges: { [MADE_BY]: { rel: MADE_BY, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.writer } } }),
	pantryOf(QUOTED, [SOURCE_DIGEST], { edges: { [QUOTES]: { rel: QUOTES, range: BODY_LABEL, reference: true } } }),
];

/** The principal who makes an assertion in person, and whose agent changes it. */
const MAKER_DID = "did:key:zMaker";
const OTHER_DID = "did:key:zOther";
const CLOSED = { accessLevel: Access.private };
/** A caller who proved no key and reads and writes at every level. */
const READS_PRIVATE = { held: actionsToReadAndWrite(Access.private, [...ACCESS_BROADEST_FIRST]), principal: undefined };

/** The declarations every store under the suite holds. */
export const WRITERS_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[
		bodyDomainDefinition,
		revisionDomainDefinition,
		...WRITER_DEFINITIONS,
		...earlDomainDefinitions,
		letterOf(LETTER),
		letterOf(KEPT, { keepsRevisions: true }),
		letterOf(STATUTE, { writtenOnce: true }),
		letterOf(DECREE, { writtenByEngine: ["Office-issueDecree"] }),
		letterOf(SEALED, {}, { writtenByEngine: true }),
		folderDefinition,
		...pantry,
	],
	resolveOrigin,
);

/** Runs the specification against one store. `make` returns a store over `WRITERS_DOMAINS`, empty, whose current step is the one `inTestStep` runs. */
export function describeStoreWriters(name: string, make: (domains: Record<string, TRegisteredDomain>) => IQuadStore | Promise<IQuadStore>, done?: () => Promise<void>): void {
	describe(`who a store states wrote a record (${name})`, () => {
		const wrote = (...steps: string[]) => steps.map((at) => [SEQ_PATH_LABEL, testStepRecord(at)]);
		const level = { accessLevel: Access.public };
		const letter = (label: string, id: string, stated: Record<string, unknown> = {}): TNode => ({
			[NODE_KEY.type]: label,
			id,
			title: id,
			content: `the text of ${id}`,
			generatedAtTime: AT,
			...level,
			...stated,
		});
		/** A node that names the record `id` and states `stated` of it alone. */
		const stating = (label: string, id: string, stated: Record<string, unknown>) => ({ [NODE_KEY.type]: label, [NODE_KEY.id]: id, ...level, ...stated });
		const bodyOf = async (store: IQuadStore, label: string, id: string): Promise<string> =>
			String(itemAt(await store.query({ subject: id, predicate: HAS_BODY_EDGE, namedGraph: label }), 0).object);
		/** A write of the Body `id` by itself. */
		const text = (id: string, content: string, stated: Record<string, unknown> = {}) => ({
			[NODE_KEY.type]: BODY_LABEL,
			id,
			...level,
			content,
			mediaType: MEDIA_TYPE.plain,
			...stated,
		});
		const textOf = async (store: IQuadStore, body: string) => (await store.query({ subject: body, predicate: "content", namedGraph: BODY_LABEL })).map(({ object }) => object);
		const written = async (...nodes: TNode[]) => {
			const store = await make(WRITERS_DOMAINS);
			await inTestStep("1", async () => {
				for (const node of nodes) await store.create(node);
			});
			return store;
		};
		const refusalOf = async (write: () => Promise<unknown>): Promise<unknown> => {
			try {
				await write();
			} catch (refused) {
				return refused;
			}
			throw new Error("the write was admitted");
		};

		it("links the step that changes an edge of a record, removes one, replaces one or clears a relation, and not a step that restates what the record holds", async () => {
			const store = await written(
				letter(LETTER, "a"),
				letter(LETTER, "b"),
				letter(LETTER, "c", { [ANSWERS]: referenceTo(LETTER, "a"), [OPENS_WITH]: referenceTo(LETTER, "a"), [ENCLOSES]: "a" }),
			);
			const edge = (rel: string, id: string) => ({ label: LETTER, id: "c", edge: { rel, to: { label: LETTER, id } } });
			const writes: [string, (() => Promise<unknown>)[]][] = [
				["adds an edge", [() => store.merge(stating(LETTER, "c", { [ANSWERS]: referenceTo(LETTER, "b") }))]],
				["removes an edge", [() => store.remove(edge(ANSWERS, "b"))]],
				["replaces the one edge of a relation", [() => store.merge(stating(LETTER, "c", { [OPENS_WITH]: referenceTo(LETTER, "b") }))]],
				["clears a relation", [() => store.merge(stating(LETTER, "c", { [ENCLOSES]: null }))]],
				["adds an edge in a batch", [() => store.writeMany([{ verb: WRITE_VERB.merge, node: stating(LETTER, "c", { [ANSWERS]: referenceTo(LETTER, "b") }) }])]],
				["changes a field", [() => store.merge(stating(LETTER, "c", { title: "another title" }))]],
			];
			for (const [at, [said, each]] of writes.entries()) {
				const step = `2.${at + 1}`;
				for (const write of each) await inTestStep(step, write);
				expect(await writersOf(store, LETTER, "c"), `a write that ${said}`).toEqual([wrote("1"), wrote(step)]);
			}
			const last = `2.${writes.length}`;
			const restated: [string, () => Promise<unknown>][] = [
				["an edge it holds", () => store.merge(stating(LETTER, "c", { [ANSWERS]: referenceTo(LETTER, "b") }))],
				["the one edge of a relation", () => store.merge(stating(LETTER, "c", { [OPENS_WITH]: referenceTo(LETTER, "b") }))],
				["its text", () => store.merge(stating(LETTER, "c", { content: "the text of c" }))],
				["its id alone", () => store.merge(stating(LETTER, "c", {}))],
				["the absence of a relation", () => store.merge(stating(LETTER, "c", { [ENCLOSES]: null }))],
				["the removal of an edge it doesn't hold", () => store.remove(edge(ANSWERS, "c"))],
			];
			for (const [said, write] of restated) {
				await inTestStep("3", write);
				expect(await writersOf(store, LETTER, "c"), `a write that restates ${said}`).toEqual([wrote("1"), wrote(last)]);
			}
			await done?.();
		});

		it("links the step of the unit of a batch that changes a record, and not that of a later unit that restates it", async () => {
			const store = await written(letter(LETTER, "a"), letter(LETTER, "b"));
			const answers = stating(LETTER, "b", { [ANSWERS]: referenceTo(LETTER, "a") });
			await inTestStep("2", () => store.merge(stating(LETTER, "b", { title: "two" })));
			await inTestStep("3", () => store.writeMany([answers, answers].map((node) => ({ verb: WRITE_VERB.merge, node }))));
			await inTestStep("4", () => store.writeMany([answers, answers].map((node) => ({ verb: WRITE_VERB.merge, node }))));
			expect(await writersOf(store, LETTER, "b")).toEqual([wrote("1"), wrote("3")]);
			await done?.();
		});

		it("links the model whose turn removes an edge of a record", async () => {
			const store = await written(letter(LETTER, "a", CLOSED), letter(LETTER, "b", { ...CLOSED, [ANSWERS]: referenceTo(LETTER, "a") }));
			const turn = callerAt({ ...READS_PRIVATE, turn: aTurn(Access.private) });
			await runInCall(turn, () => inTestStep("2", () => store.remove({ label: LETTER, id: "b", edge: { rel: ANSWERS, to: { label: LETTER, id: "a" } } })));
			expect(await store.query({ subject: "b", predicate: LinkRelations.QUALIFIED_INFLUENCE.rel, namedGraph: LETTER })).toHaveLength(1);
			await done?.();
		});

		it("keeps no earlier state and sets no time of an edit where a write changes an edge alone", async () => {
			const store = await written(letter(KEPT, "a"), letter(KEPT, "b"));
			await inTestStep("2", () => store.merge(stating(KEPT, "b", { [ANSWERS]: referenceTo(KEPT, "a") })));
			expect(await writersOf(store, KEPT, "b")).toEqual([wrote("1"), wrote("2")]);
			expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: REVISION_LABEL }, MAX_PAGE_ROWS)).toEqual([]);
			expect(await store.query({ subject: "b", predicate: LinkRelations.UPDATED.rel, namedGraph: KEPT })).toEqual([]);
			await done?.();
		});

		it("names one first writer of a record that a document stated by its id and its links before a step created it", async () => {
			const store = await written(letter(LETTER, "a"));
			const generated = { [LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(OUTSIDE_ACTIVITY_LABEL, "an activity there") };
			const importing = (node: TNode) => inTestStep("2", () => runImporting(() => store.create(node)));
			await importing(stating(LETTER, "b", { ...generated, [ANSWERS]: referenceTo(LETTER, "a") }));
			await inTestStep("3", () => store.create(letter(LETTER, "b")));
			expect(await writersOf(store, LETTER, "b"), "the step that stated its links is named beside the one that created it").toEqual([wrote("3"), wrote("2")]);
			await done?.();
		});

		describe("for a record that another owns", () => {
			const folder = (id: string, stated: Record<string, unknown>, ...held: unknown[]): TNode => ({
				[NODE_KEY.type]: FOLDER,
				id,
				generatedAtTime: AT,
				...level,
				...stated,
				...(held.length === 0 ? {} : { [HOLDS]: held }),
			});
			const [INNER, OUTER] = [
				{ label: FOLDER, id: "inner" },
				{ label: FOLDER, id: "outer" },
			] as const;
			const latestOf = (store: IQuadStore, names: readonly TRecordName[]) => Promise.all(names.map(async ({ label, id }) => itemAt(await writersOf(store, label, id), 1)));

			it("links the step that changes the owned record alone to it and to each record above it, up to the one at the top", async () => {
				const store = await written(folder("outer", {}, folder("inner", {}, letter(LETTER, "a"))));
				const body = await bodyOf(store, LETTER, "a");
				const above = [{ label: LETTER, id: "a" }, INNER, OUTER];
				const all = (step: string) => above.map(() => wrote(step));
				await inTestStep("2", () => store.merge(text(body, "another's words")));
				expect([await textOf(store, body), await latestOf(store, above)]).toEqual([["another's words"], all("2")]);
				await inTestStep("3", () => store.merge(text(body, "another's words")));
				expect(await latestOf(store, above), "a write that restates the text").toEqual(all("2"));
				await inTestStep("4", () => store.writeMany([stating(LETTER, "a", { title: "four" }), text(body, "four")].map((node) => ({ verb: WRITE_VERB.merge, node }))));
				expect(await latestOf(store, above), "a batch's writes of the letter and its text").toEqual(all("4"));
				await inTestStep("5", () => store.remove({ label: BODY_LABEL, id: body }));
				expect(await latestOf(store, above), "the removal of the text alone").toEqual(all("5"));
				await inTestStep("6", () => store.remove({ label: LETTER, id: "a" }));
				expect(await latestOf(store, [INNER, OUTER]), "the removal of the letter").toEqual([wrote("6"), wrote("6")]);
				await done?.();
			});

			it("keeps the writers each record's own store states where an import or an update writes what it owns", async () => {
				const store = await written(folder("outer", {}, letter(LETTER, "a")));
				await inTestStep("2", () => runEngineCopy(() => store.merge(stating(LETTER, "a", { title: "as its new shape states it" }))));
				expect(await latestOf(store, [{ label: LETTER, id: "a" }, OUTER])).toEqual([[], []]);
				await done?.();
			});

			it("refuses a second owner of a record, whichever write states it, and names no owner that the caller doesn't read", async () => {
				const store = await written(folder("outer", CLOSED, letter(LETTER, "a", CLOSED)), folder("inner", CLOSED));
				const second = fieldRefusal(HOLDS, SECOND_OWNER_ISSUE);
				const holding = stating(FOLDER, "inner", { ...CLOSED, [HOLDS]: referenceTo(LETTER, "a") });
				const refusedAs = (write: () => Promise<unknown>, reads?: string[]) =>
					runInCall(callerAt({ ...READS_PRIVATE, ...(reads === undefined ? {} : { reads }) }), () => inTestStep("2", () => refusalOf(write)));
				expect(await refusedAs(() => store.merge(holding)), "by a reference").toMatchObject({ refused: second.refused });
				expect(await refusedAs(() => store.create(folder("third", CLOSED, letter(LETTER, "a", CLOSED)))), "embedded").toMatchObject({ refused: second.refused });
				const both = folder("third", CLOSED, folder("fourth", CLOSED, letter(LETTER, "b", CLOSED)), letter(LETTER, "b", CLOSED));
				expect(await refusedAs(() => store.create(both)), "twice in one write").toMatchObject({ refused: second.refused });
				const unread = await refusedAs(() => store.merge(stating(FOLDER, "inner", { ...CLOSED, [HOLDS]: referenceTo(LETTER, "a") })), [LETTER, BODY_LABEL]);
				expect(String(unread)).not.toContain("outer");
				const [opened, titled] = [{}, { ...CLOSED, title: "another's" }].map((fields) => refusedAs(() => store.merge(stating(LETTER, "a", fields)), [LETTER, BODY_LABEL]));
				expect(await opened, "a write that opens the letter is refused as any other write of it is").toEqual(await titled);
				await inTestStep("3", () => store.merge(stating(FOLDER, "outer", { ...CLOSED, [HOLDS]: referenceTo(LETTER, "a") })));
				expect(await latestOf(store, [INNER, OUTER]), "a write that restates the owner").toEqual([[], []]);
				await done?.();
			});

			it("refuses a write that leaves an owned record read more widely than its owner, and restricts what a restricted owner owns", async () => {
				const store = await written(folder("outer", CLOSED, letter(LETTER, "a", CLOSED)));
				const body = await bodyOf(store, LETTER, "a");
				const exceeds = { refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: Access.public, held: Access.private } };
				const writes: [string, () => Promise<unknown>][] = [
					["the text", () => store.merge(text(body, "the text of a"))],
					["the letter", () => store.merge(stating(LETTER, "a", {}))],
					["a new letter", () => store.create(folder("third", CLOSED, letter(LETTER, "b")))],
				];
				for (const [said, write] of writes) expect(await inTestStep("2", () => refusalOf(write)), said).toMatchObject(exceeds);
				const batched = await inTestStep("2", () => store.writeMany([{ verb: WRITE_VERB.merge, node: stating(LETTER, "a", {}) }]));
				expect(batched, "in a batch").toMatchObject([{ refused: expect.stringContaining(WIDER_THAN_EDGE_TARGET) }]);
				const levelsOf = async () =>
					(await Promise.all([OUTER, { label: LETTER, id: "a" }, { label: BODY_LABEL, id: body }].map(({ label, id }) => store.query({ subject: id, namedGraph: label })))).map(
						(quads) => [...new Set(quads.map(({ accessLevel }) => accessLevel))],
					);
				await inTestStep("3", () => store.merge(folder("outer", {}, letter(LETTER, "a"))));
				expect(await levelsOf(), "each opened in one write").toEqual([[Access.public], [Access.public], [Access.public]]);
				await inTestStep("4", () => store.merge(stating(FOLDER, "outer", CLOSED)));
				expect(await levelsOf(), "the folder restricted").toEqual([[Access.private], [Access.private], [Access.private]]);
				await done?.();
			});

			it("ends at a cycle of owners, and refuses a write that reaches more owners than the bound", async () => {
				const store = await written(folder("outer", {}, folder("inner", {}, letter(LETTER, "a"))));
				await inTestStep("2", () => store.merge(stating(FOLDER, "inner", { [HOLDS]: referenceTo(FOLDER, "outer") })));
				await inTestStep("3", () => store.merge(stating(LETTER, "a", { title: "three" })));
				expect(await latestOf(store, [INNER, OUTER])).toEqual([wrote("3"), wrote("3")]);
				const chain = Array.from({ length: OWNERS_BOUND + 1 }).reduce<TNode>((held, _, at) => folder(`f${at}`, {}, held), letter(LETTER, "deep"));
				await inTestStep("4", () => store.create(chain));
				const beyond = { refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, held: String(OWNERS_BOUND) } };
				expect(await inTestStep("5", () => refusalOf(() => store.merge(stating(LETTER, "deep", { title: "five" }))))).toMatchObject(beyond);
				await done?.();
			});

			it("keeps the earlier text of an owner that keeps its revisions, where a write changes its text alone", async () => {
				const store = await written(letter(KEPT, "a"));
				await inTestStep("2", async () => store.merge(text(await bodyOf(store, KEPT, "a"), "another's words")));
				const kept = await readUpTo(store, { accessLevel: AccessQuery.all, label: REVISION_LABEL }, MAX_PAGE_ROWS);
				expect(kept.map(({ fields }) => JSON.parse(String(fields)).content)).toEqual(["the text of a"]);
				expect(await store.query({ subject: "a", predicate: LinkRelations.UPDATED.rel, namedGraph: KEPT })).toHaveLength(1);
				await done?.();
			});

			it("refuses a change of what a record that is written once owns, in a write of the record and in one of the owned record alone", async () => {
				const store = await written(letter(STATUTE, "a"), letter(STATUTE, "b"));
				const body = await bodyOf(store, STATUTE, "a");
				const writes: [string, string, () => Promise<unknown>][] = [
					["another title", "title", () => store.merge(stating(STATUTE, "a", { title: "another title" }))],
					["another edge", ANSWERS, () => store.merge(stating(STATUTE, "a", { [ANSWERS]: referenceTo(STATUTE, "b") }))],
					["another text", "content", () => store.merge(stating(STATUTE, "a", { content: "another's words" }))],
					["another text, in its Body alone", "content", () => store.merge(text(body, "another's words"))],
					["no text", HAS_BODY_EDGE, () => store.remove({ label: STATUTE, id: "a", edge: { rel: HAS_BODY_EDGE, to: { label: BODY_LABEL, id: body } } })],
					["no Body", HAS_BODY_EDGE, () => store.remove({ label: BODY_LABEL, id: body })],
				];
				for (const [said, field, write] of writes) expect(await inTestStep("2", () => refusalOf(write)), said).toMatchObject(fieldRefusal(field, WRITTEN_ONCE_ISSUE));
				await inTestStep("2", () => store.merge(text(body, "the text of a")));
				expect([await textOf(store, body), await writersOf(store, STATUTE, "a")]).toEqual([["the text of a"], [wrote("1"), []]]);
				await done?.();
			});

			it("refuses a change of what a record owns where an engine or its steps write the record, or the field that the owned record holds, outside the path that writes the owner", async () => {
				const store = await written(letter(LETTER, "a"));
				const id = testStepRecord("1");
				await runEngineWrite(async () => {
					await store.create(aStepRecord(id, Date.parse(AT), { result: "what the step returned", ...level }));
					await store.create(letter(DECREE, "d"));
					await store.create(letter(SEALED, "s"));
				});
				const held: [string, string, string, string][] = [
					[SEQ_PATH_LABEL, id, ENGINE_WRITE_ISSUE, NODE_KEY.type],
					[DECREE, "d", STEPS_WRITE_ISSUE, NODE_KEY.type],
					[SEALED, "s", ENGINE_WRITE_ISSUE, "content"],
				];
				for (const [label, owner, issue, field] of held) {
					const body = await bodyOf(store, label, owner);
					const refused = { refused: { cause: REFUSAL_CAUSE.invalid, field, issue } };
					expect(await inTestStep("2", () => refusalOf(() => store.merge(text(body, "another's words")))), `a write of the text of a ${label}`).toMatchObject(refused);
					expect(await inTestStep("2", () => refusalOf(() => store.remove({ label: BODY_LABEL, id: body }))), `a removal of the text of a ${label}`).toMatchObject(refused);
				}
				await inTestStep("3", () => store.merge(stating(SEALED, "s", { title: "a new title" })));
				await done?.();
			});

			it("refuses a change of what an assertion owns by a caller who didn't make the assertion, and states the mode of its maker's change", async () => {
				const store = await make(WRITERS_DOMAINS);
				const [test, step] = [waypointTestCase("the release is signed").id, "step 1"];
				const outcomeOf = async (id: string) => (await store.query({ subject: id, predicate: "outcome", namedGraph: EARL_LABEL.testResult })).map(({ object }) => object);
				// Another write of an assertion is refused for its type, so each call here is on the path that writes one.
				const asAgentOf =
					(principal: string) =>
					<T>(call: () => T): T =>
						inTestCallOf(callerAt({ held: ["*"], principal }), () => runEngineWrite(call));
				const asOther = asAgentOf("did:key:zOther");
				const [ofInstance, ofPerson] = ["urn:test:instance", "urn:test:person"];
				const asserting = (subject: string) =>
					writeEarlAssertions(
						store,
						{
							...CLOSED,
							assertor: { id: "urn:test:assertor", name: "the assertor of the test" },
							subject: { id: subject },
							step,
							results: [{ test: { id: test, name: test, kind: TEST_CASE_KIND.waypoint }, result: { outcome: EARL_OUTCOME.failed, pointers: ["where it failed"] } }],
						},
						AT,
					);
				await runAsInstance(() => inTestStep("1", () => asserting(ofInstance)));
				await inTestCallOf(personCall(MAKER_DID, ["*"]), () => asserting(ofPerson));
				const stated = { ...CLOSED, generatedAtTime: AT };
				for (const subject of [ofInstance, ofPerson]) {
					const assertion = `${step} ${subject} ${test}`;
					const result = { [NODE_KEY.type]: EARL_LABEL.testResult, id: `${assertion} result`, outcome: EARL_OUTCOME.passed, ...stated };
					const pointer = { [NODE_KEY.type]: EARL_LABEL.pointer, id: `${assertion} pointer 0`, expression: "nowhere", ...stated };
					const writes: [string, () => Promise<unknown>][] = [
						["a merge of its result", () => store.merge(result)],
						["a merge of its pointer", () => store.merge(pointer)],
						["an update of its result", async () => store.update(result, await store.versionOf({ label: EARL_LABEL.testResult, id: result.id }))],
						["a removal of its pointer", () => store.remove({ label: EARL_LABEL.pointer, id: pointer.id })],
					];
					const refused = { refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: EARL_LABEL.assertion, id: assertion } } };
					for (const [said, write] of writes) expect(await asOther(() => refusalOf(write)), said).toMatchObject(refused);
					expect(await asOther(() => store.writeMany([{ verb: WRITE_VERB.merge, node: result }])), "a merge of its result in a batch").toMatchObject([{ caused: refused }]);
					expect(await outcomeOf(result.id)).toEqual([EARL_OUTCOME.failed]);
				}
				const assertion = `${step} ${ofPerson} ${test}`;
				const modeOf = async () => (await store.query({ subject: assertion, predicate: "mode", namedGraph: EARL_LABEL.assertion })).map(({ object }) => object);
				expect(await modeOf()).toEqual([EARL_MODE.manual]);
				await asAgentOf(MAKER_DID)(() => store.merge({ [NODE_KEY.type]: EARL_LABEL.testResult, id: `${assertion} result`, outcome: EARL_OUTCOME.passed, ...stated }));
				expect([await outcomeOf(`${assertion} result`), await modeOf()], "a change that its maker's agent makes").toEqual([[EARL_OUTCOME.passed], [EARL_MODE.automatic]]);
				await done?.();
			});

			it("refuses a change of an owned record, to a caller who doesn't read its owner, as one of a record the store doesn't hold, and names no owner", async () => {
				const inClub = letter(LETTER, "a", { ...CLOSED, [LinkRelations.AUDIENCE.rel]: referenceTo(LETTER, CLUB) });
				const store = await written(folder("outer", CLOSED, inClub));
				const stranger = (confined: Partial<TBoundaryCaller>, write: () => Promise<unknown>) =>
					runInCall(callerAt({ ...READS_PRIVATE, ...confined }), () => inTestStep("3", () => refusalOf(write)));
				const change = () => store.merge(stating(LETTER, "a", { ...CLOSED, title: "a stranger's words" }));
				const removal = () => store.remove({ label: LETTER, id: "a" });
				const [ofTypes, ofAudience] = [{ reads: [LETTER, BODY_LABEL] }, { audience: CLUB }];
				const unheld = { refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: LETTER, id: "a" } } };
				const refusals = [await stranger(ofTypes, change), await stranger(ofTypes, removal), await stranger(ofAudience, change)];
				for (const refused of refusals) expect(refused).toMatchObject(unheld);
				// A call confined to an audience is refused a removal that reaches a record outside it before the owners are read.
				const outside = await stranger(ofAudience, removal);
				expect(String(outside)).toContain(heldOutsideAudience(LETTER, "a", CLUB));
				for (const refused of [...refusals, outside]) expect(JSON.stringify([refused, String(refused)])).not.toMatch(/outer|Folder/);
				expect(await writersOf(store, LETTER, "a")).toEqual([wrote("1"), []]);
				await done?.();
			});
		});

		describe("into a record that its caller doesn't read", () => {
			/** A caller that writes private records and reads public ones alone. */
			const WRITER = callerAt({ held: [readAction(Access.public), `Write:${Access.private}`], principal: MAKER_DID });
			const unheld = (label: string) => ({ refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: label } } });
			const held = (label: string, stated: Record<string, unknown>): TNode => ({ [NODE_KEY.type]: label, generatedAtTime: AT, ...CLOSED, ...stated }) as TNode;
			const answerOf = (write: () => Promise<unknown>) =>
				runInCall(WRITER, () => inTestStep("3", write)).then(
					(written) => ({ written }),
					({ refused, message }: { refused?: unknown; message: string }) => ({ refused, message }),
				);
			/** The answers to a merge of `node` by itself, in a batch and in an import. */
			const answersTo = async (store: IQuadStore, node: TMergeNode) => {
				const [batched] = [await answerOf(() => store.writeMany([{ verb: WRITE_VERB.merge, node }]))];
				const [one] = "written" in batched ? (batched.written as { caused?: { refused: unknown }; refused?: string }[]) : [];
				const inBatch = "refused" in batched ? batched : one?.caused === undefined ? { written: one } : { refused: one.caused.refused, message: one.refused };
				return [await answerOf(() => store.merge(node)), inBatch, await answerOf(() => runImporting(() => store.merge(node)))];
			};

			it("is refused as one of a record the store doesn't hold where its answer needs a comparison with the record, whether or not the values match", async () => {
				const recipe = held(RECIPE, { title: "Halva", book: "Sweets", servings: "12" });
				const store = await written(
					recipe,
					letter(STATUTE, "s", CLOSED),
					held(JAR, { id: "j", shelf: "top", place: "1" }),
					held(TIMER, { id: "t", ends: "noon" }),
					held(TIMER, { id: "u" }),
					held(FOLDER, { id: "one", [HOLDS]: [letter(LETTER, "a", CLOSED)] }),
					held(FOLDER, { id: "two" }),
					held(LABELLED, { id: "l", title: "salt", [MADE_BY]: referenceTo(PRINCIPAL_LABEL, OTHER_DID) }),
				);
				const renamed = held(RECIPE, { title: "Baklava", book: "Sweets", servings: "12" });
				const id = await inTestStep("1", () => store.merge(renamed as TMergeNode));
				const version = await store.versionOf({ label: RECIPE, id });
				await inTestStep("2", () => store.update({ [NODE_KEY.type]: RECIPE, [NODE_KEY.id]: id, title: "Tahini halva", ...CLOSED } as TNode, version));
				const body = await bodyOf(store, STATUTE, "s");
				// The first of each pair of writes states what the store holds, and the second doesn't.
				const writes: [string, string, TMergeNode, TMergeNode][] = [
					["a record named by its fields", RECIPE, recipe as TMergeNode, { ...recipe, servings: "11" } as TMergeNode],
					["a record whose naming fields changed", RECIPE, recipe as TMergeNode, renamed as TMergeNode],
					["a record that is written once", STATUTE, stating(STATUTE, "s", { ...CLOSED, title: "s" }), stating(STATUTE, "s", { ...CLOSED, title: "another" })],
					["the text of a record that is written once", BODY_LABEL, text(body, "the text of s", CLOSED), text(body, "another text", CLOSED)],
					["some of the values no two records share", JAR, stating(JAR, "j", { ...CLOSED, place: "1" }), stating(JAR, "j", { ...CLOSED, place: "2" })],
				];
				for (const [said, label, same, other] of writes) {
					const [toSame, toOther] = [await answersTo(store, same), await answersTo(store, other)];
					// A document's record is held under the id its own store gave it, so an import compares no naming field.
					const compared = ([alone, inBatch, imported]: unknown[]) => (label === RECIPE ? [alone, inBatch] : [alone, inBatch, imported]);
					for (const answer of [...compared(toSame), ...compared(toOther)]) expect(answer, said).toMatchObject(unheld(label));
					const [importsSame, importsOther] = [toSame, toOther].map((answers) => Object.keys(itemAt(answers, 2)));
					expect(importsOther, said).toEqual(importsSame);
					if (label !== RECIPE) expect(toOther, said).toEqual(toSame);
				}
				for (const timer of ["t", "u"])
					for (const answer of await answersTo(store, stating(TIMER, timer, { ...CLOSED, lasts: "an hour" }))) expect(answer, timer).toMatchObject(unheld(TIMER));
				for (const owner of ["one", "two"])
					for (const answer of await answersTo(store, stating(FOLDER, owner, { ...CLOSED, [HOLDS]: [stating(LETTER, "a", CLOSED)] })))
						expect(answer, `a letter that ${owner} states`).toMatchObject(unheld(FOLDER));
				const labelled = await answersTo(store, stating(LABELLED, "l", { ...CLOSED, [MADE_BY]: referenceTo(PRINCIPAL_LABEL, MAKER_DID) }));
				for (const answer of labelled) expect(answer, "a record whose maker the write states").toMatchObject(unheld(LABELLED));
				expect(JSON.stringify(labelled), "names no maker").not.toContain(OTHER_DID);
				const [digest] = (await store.query({ subject: body, predicate: BODY_DIGEST, namedGraph: BODY_LABEL })).map(({ object }) => object);
				expect(digest).toEqual(expect.any(String));
				const quoting = (stated: unknown) => answerOf(() => store.create(held(QUOTED, { id: "q", [SOURCE_DIGEST]: stated, [QUOTES]: referenceTo(BODY_LABEL, body) })));
				const quoted = await quoting(digest);
				expect(quoted, "a quote of a text").toHaveProperty("refused");
				expect(await quoting("another digest"), "a quote of a text").toEqual(quoted);
				const creating = (place: string) => answerOf(() => store.create(held(JAR, { id: "j", shelf: "top", place })));
				expect(await creating("2"), "a create of a held record").toEqual(await creating("1"));
				expect(await store.merge({ ...recipe, servings: "11" } as TMergeNode), "a merge by the instance").toEqual(expect.any(String));
				await done?.();
			});

			it("is compared with the fields of a public record, which everyone may read, and never with what a public record owns", async () => {
				const open = { accessLevel: Access.public };
				const store = await written(
					held(TIMER, { ...open, id: "t", ends: "noon" }),
					held(FOLDER, { ...open, id: "one" }),
					held(FOLDER, { ...open, id: "two" }),
					letter(STATUTE, "s", open),
				);
				const writing = callerAt({ held: [writeAction(Access.public)], principal: MAKER_DID });
				const merging = (id: string, stated: Record<string, unknown>) => runInCall(writing, () => inTestStep("3", () => store.merge(stating(TIMER, id, { ...open, ...stated }))));
				expect(await merging("t", { ends: "midnight" })).toBe("t");
				expect((await store.query({ subject: "t", predicate: "ends", namedGraph: TIMER })).map(({ object }) => object)).toEqual(["midnight"]);
				const enacting = (title: string) => runInCall(writing, () => inTestStep("3", () => store.merge(stating(STATUTE, "s", { ...open, title }))));
				expect(await enacting("s"), "a record that is written once, as it is held").toBe("s");
				await expect(enacting("another"), "a record that is written once").rejects.toThrow(writtenOnceRefusal({ label: STATUTE, id: "s" }, ["title"]));
				for (const owner of ["one", "two"]) {
					const owning = () => store.merge(stating(FOLDER, owner, { ...open, [HOLDS]: [letter(LETTER, "a", open)] }));
					await expect(
						runInCall(writing, () => inTestStep("4", owning)),
						owner,
					).rejects.toMatchObject(unheld(FOLDER));
				}
				await done?.();
			});

			it("is never compared with the links of a public record, which can reach a record that a read leaves out", async () => {
				const open = { accessLevel: Access.public };
				const linked = { [ANSWERS]: referenceTo(STATUTE, "p"), [ENCLOSES]: "p" };
				const store = await written(letter(STATUTE, "p", CLOSED), letter(STATUTE, "q", CLOSED), letter(STATUTE, "s", { ...open, ...linked }), letter(STATUTE, "u", open));
				const writing = callerAt({ held: [writeAction(Access.public)], principal: MAKER_DID });
				for (const id of ["s", "u"])
					for (const link of [{ [ANSWERS]: referenceTo(STATUTE, "p") }, { [ANSWERS]: referenceTo(STATUTE, "q") }, { [ENCLOSES]: null }])
						await expect(
							runInCall(writing, () => inTestStep("3", () => store.merge(stating(STATUTE, id, { ...open, ...link })))),
							`${id} ${JSON.stringify(link)}`,
						).rejects.toMatchObject(unheld(STATUTE));
				await done?.();
			});

			it("is written at the held level where its answer states nothing of what the record holds, and states no version", async () => {
				const store = await written(letter(LETTER, "a", CLOSED), letter(KEPT, "k", CLOSED), held(TIMER, { id: "t", ends: "noon" }));
				const titled = (title: string) => answerOf(() => store.writeMany([{ verb: WRITE_VERB.merge, node: stating(LETTER, "a", { ...CLOSED, title }) }]));
				const answer = { written: [{ id: "a", version: null }] };
				expect([await titled("a"), await titled("another")]).toEqual([answer, answer]);
				expect((await store.query({ subject: "a", predicate: "title", namedGraph: LETTER })).map(({ object }) => object)).toEqual(["another"]);
				await inTestStep("1", () => store.create(letter(LETTER, "b", { accessLevel: Access.opened })));
				const keeping = (id: string) =>
					answerOf(() => store.writeMany([{ verb: WRITE_VERB.merge, node: stating(LETTER, id, { accessLevel: keptLevel(Access.public), title: "kept" }) }]));
				for (const id of ["a", "b"]) expect(await keeping(id), "a merge that keeps the held level").toEqual({ written: [{ ...answer.written[0], id }] });
				expect(await answerOf(() => store.merge(stating(TIMER, "t", { ...CLOSED, [NEAR]: referenceTo(LETTER, "a") }))), "a link alone, where fields are checked together").toEqual({
					written: "t",
				});
				expect(await answerOf(() => store.merge(stating(KEPT, "k", { ...CLOSED, content: "another text" }))), "a text the record's own content gives").toEqual({ written: "k" });
				await done?.();
			});
		});
	});
}
