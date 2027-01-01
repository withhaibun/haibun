/**
 * The records a reading of a text writes beyond its edges: a reference in place of a record a typed link names that the store doesn't
 * hold yet, at the text's level narrowed to its type's, and the records the text's rows declare, which the text alone writes.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as z from "zod";
import type { QuadStore } from "../../steps/pipelines/quad-store.js";
import {
	Access,
	ACCESS_BROADEST_FIRST,
	AccessQuery,
	LinkRelations,
	NOTE_LABEL,
	OWNED_BODY,
	noteDomainDefinition,
	PersistedVertexSchema,
	READING_LABEL,
	ReadingSchema,
	SPECIFIC_RESOURCE_LABEL,
	StatedRecordSchema,
	TEXT_QUOTE_SELECTOR_LABEL,
	type AccessLevel,
} from "../../domains/resources.js";
import { bodyDomainDefinition, readingDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition } from "../../domains/resource-domains.js";
import { DECLARED_BY_AN_UNREAD_TEXT, DECLARED_STATE, declaringText, levelWithin, readingIdFor, readProseLinks, readTypedLinks } from "./discourse-writes.js";
import { recordOf } from "./record-reads.js";
import { declaredTypeOf, storeDeclaring, TEST_LEVELS, type TDeclaredType } from "../../test/declared-types.js";
import { edgeDeclarationsOf } from "../derivations/edge-declarations.js";
import { declarationAnchor, type TLinkVocabulary } from "../../mdld/domains/typed-links.js";
import { iriIn, namespacesOfType } from "../../domains/context-terms.js";
import { individualRemedy, partRemedy, typeCollectionRemedy } from "../../domains/references.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { fromJsonText } from "../../domains/json-text.js";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { readAction, readCeilingOf, writeAction } from "../../domains/actions.js";
import { runAuthorizedWith, runReadingAt } from "../../domains/capability-context.js";
import { statementsWith, unresolvedReferences } from "../../steps/pipelines/statements.js";
import { SCHEMA_ACTIVE_ACTION_STATUS, SCHEMA_COMPLETED_ACTION_STATUS, SCHEMA_DESCRIPTION, SCHEMA_POTENTIAL_ACTION_STATUS } from "../../domains/vocabularies.js";
import { curieOf, NODE_KEY, referenceTo, type TUnitWrite, type TUnitWritten } from "../domains/unit.js";

const REPORT = "FieldReport";
const TASK = "Task";
/** A type whose records are confidential alone. */
const SECRET = "Secret";
const READ_AT = "2026-07-01T00:00:00.000Z";
const REPORT_TEXT = { field: "text", mediaType: MEDIA_TYPE.markdown };
const { CITES, REQUIRES, PART_OF, WAS_STATED_BY } = LinkRelations;

const TaskSchema = PersistedVertexSchema.extend({
	id: z.string(),
	name: z.string().min(1),
	description: z.string().optional(),
	// A row's status link writes a status by its name, and the schema holds it as its compact IRI, as a consumer's schema does.
	actionStatus: z.preprocess(
		(value) => (typeof value === "string" && !value.includes(":") ? `schema:${value}` : value),
		z.enum([SCHEMA_POTENTIAL_ACTION_STATUS, SCHEMA_ACTIVE_ACTION_STATUS, SCHEMA_COMPLETED_ACTION_STATUS]),
	),
	effort: z.string().optional(),
	generatedAtTime: z.string(),
}).strict();
/** The fields of a Task, by the term each maps to, as a declared type's topology maps them. */
const TASK_FIELDS: Record<string, string> = {
	[LinkRelations.NAME.rel]: "name",
	[SCHEMA_DESCRIPTION]: "description",
	[LinkRelations.ACTION_STATUS.rel]: "actionStatus",
	[LinkRelations.ESTIMATED_DURATION.rel]: "effort",
	[PART_OF.rel]: PART_OF.rel,
	[REQUIRES.rel]: REQUIRES.rel,
	[CITES.rel]: CITES.rel,
	[LinkRelations.GENERATED_AT_TIME.rel]: "generatedAtTime",
};
const REFERENCE_EDGE = { reference: true as const };
/** A text of two rows that cites two records the store doesn't hold, both with the same relation. */
const TEXT_OF_THE_REPORT = [
	'- [ ] <a id="Task:one"></a> **One task**',
	'- [ ] <a id="Task:two"></a> **Two tasks**',
	"",
	"The report [first:cites](#FieldReport:absent-1) and [second:cites](#FieldReport:absent-2) on its own.",
].join("\n");
const DECLARED: Record<string, TDeclaredType> = Object.fromEntries([
	...[noteDomainDefinition, bodyDomainDefinition, specificResourceDomainDefinition, textQuoteSelectorDomainDefinition, readingDomainDefinition].map(declaredTypeOf),
	[
		REPORT,
		{
			relations: { [CITES.rel]: [REPORT, TASK, SECRET, SPECIFIC_RESOURCE_LABEL], [REQUIRES.rel]: [TASK] },
			edges: edgeDeclarationsOf({
				[OWNED_BODY.rel]: { range: OWNED_BODY.range, owns: OWNED_BODY.owns },
				[CITES.rel]: { range: [REPORT, TASK, SECRET, SPECIFIC_RESOURCE_LABEL], ...REFERENCE_EDGE },
				[REQUIRES.rel]: { range: TASK, ...REFERENCE_EDGE },
			}),
			contents: [REPORT_TEXT],
		},
	],
	[
		TASK,
		{
			schema: TaskSchema,
			relations: { [PART_OF.rel]: [TASK], [REQUIRES.rel]: [TASK], [CITES.rel]: [REPORT] },
			edges: edgeDeclarationsOf({ [PART_OF.rel]: { range: TASK, ...REFERENCE_EDGE }, [REQUIRES.rel]: { range: TASK, ...REFERENCE_EDGE }, [CITES.rel]: { range: REPORT } }),
		},
	],
	[SECRET, {}],
]);
const LEVELS: Record<string, readonly AccessLevel[]> = { [SECRET]: [Access.confidential] };
const levelsOf = (type: string): readonly AccessLevel[] => LEVELS[type] ?? ACCESS_BROADEST_FIRST;
/** The store's levels: every type at every level, but a Secret at confidential alone. */
const STORE_LEVELS = { ...TEST_LEVELS, declared: (type: string) => ({ type, levels: levelsOf(type) }) };
const TYPES = new Set(Object.keys(DECLARED));
const typed = (name: string) => ({
	levels: levelsOf(name),
	id: "id",
	instrumentation: false,
	fieldOf: (term: string) => (name === TASK ? TASK_FIELDS[term] : undefined),
	rangeOf: () => undefined,
});
const vocab: TLinkVocabulary = {
	relRange: (rel) => Object.values(LinkRelations).find((e) => e.rel === rel && !(e as { abstract?: boolean }).abstract)?.range,
	isType: (name) => TYPES.has(name),
	types: () => [...TYPES],
	typeOf: (name) => (TYPES.has(name) ? typed(name) : undefined),
	locatedAt: () => undefined,
};

/** Runs `within` as a caller that holds `held`, reading at the broadest level it holds. */
const as = <T>(held: string[], within: () => Promise<T>): Promise<T> => runAuthorizedWith(held, () => runReadingAt(readCeilingOf(held), within));
const PRIVATE_READER = [readAction(Access.confidential)];
const PUBLIC_READER = [readAction(Access.unrestricted)];

const edgesOf = async (store: QuadStore, label: string, subject: string, rel: string) =>
	(await store.query({ subject, predicate: rel, namedGraph: label })).map((q) => String(q.object));

/** `store` with each batch of units it writes recorded in `batches`, and the type of each record it writes on its own in `singles`. */
function countingWrites(store: QuadStore, batches: TUnitWrite[][], singles: string[]): QuadStore {
	return new Proxy(store, {
		get: (target, key, receiver) => {
			const value = Reflect.get(target, key, receiver) as unknown;
			if (key === "writeMany")
				return (units: readonly TUnitWrite[]): Promise<TUnitWritten[]> => {
					batches.push([...units]);
					return target.writeMany(units);
				};
			if (key === "merge" || key === "create")
				return (node: Record<string, unknown>): Promise<string> => {
					singles.push(String(node[NODE_KEY.type]));
					return (value as (written: Record<string, unknown>) => Promise<string>).call(target, node);
				};
			return value;
		},
	});
}
const statedOf = async (store: QuadStore, label: string, id: string) =>
	(await store.readRecord({ label: READING_LABEL, schema: ReadingSchema }, readingIdFor(label, id), AccessQuery.all))?.stated.map((entry) =>
		fromJsonText(StatedRecordSchema).parse(entry),
	);

describe("levelWithin", () => {
	it("returns the text's level where the type declares it, else the type's level nearest to it that isn't read more widely", () => {
		expect(levelWithin(Access.unrestricted, ACCESS_BROADEST_FIRST)).toBe(Access.unrestricted);
		expect(levelWithin(Access.confidential, ACCESS_BROADEST_FIRST)).toBe(Access.confidential);
		expect(levelWithin(Access.unrestricted, [Access.disclosed, Access.confidential])).toBe(Access.disclosed);
		expect(levelWithin(Access.confidential, [Access.unrestricted]), "a type whose every level is read more widely than the text").toBe(Access.unrestricted);
	});
});

describe("a reading's forward references", () => {
	let store: QuadStore;
	const source = { label: REPORT, id: "report-1" };
	const report = (id: string, accessLevel: AccessLevel) => store.merge({ "@type": REPORT, id, generatedAtTime: READ_AT, text: "A report.", accessLevel });

	beforeEach(async () => {
		store = storeDeclaring(DECLARED, STORE_LEVELS);
		await report(source.id, Access.unrestricted);
	});

	it("writes a reference in place of an absent record a typed link names, with the edge to it, and lists both in the reading", async () => {
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		expect(await edgesOf(store, REPORT, source.id, CITES.rel)).toEqual(["absent-1"]);
		expect(await store.versionOf({ label: REPORT, id: "absent-1" }), "a reference isn't a record").toBeNull();
		expect(await statedOf(store, REPORT, source.id)).toEqual([
			{ kind: "reference", label: REPORT, id: "absent-1" },
			{ kind: "edge", s: source.id, sLabel: REPORT, rel: CITES.rel, o: "absent-1", oLabel: REPORT },
		]);
	});

	it("retracts the reference and its edge when the text no longer states the link", async () => {
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		await readTypedLinks(store, vocab, source, "No link now.", READ_AT);
		expect(await edgesOf(store, REPORT, source.id, CITES.rel)).toEqual([]);
		expect(await unresolvedReferences(store)).toEqual([]);
	});

	it("lets an edge declared a reference reach a reference, and refuses one that requires a held target", async () => {
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		const task = { "@type": TASK, id: "t1", name: "A task", actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS, generatedAtTime: READ_AT, accessLevel: Access.unrestricted };
		await expect(store.merge({ ...task, [CITES.rel]: referenceTo(REPORT, "absent-1") }), "a Task's cites requires a held FieldReport").rejects.toThrow("absent-1");
		await store.merge({ ...task, [REQUIRES.rel]: referenceTo(TASK, "absent-task") });
		expect(await edgesOf(store, TASK, "t1", REQUIRES.rel), "a Task's requires is declared a reference").toEqual(["absent-task"]);
	});

	it("keeps a reference another text's edge reaches when one text no longer states its link", async () => {
		await report("report-2", Access.unrestricted);
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		await readTypedLinks(store, vocab, { label: REPORT, id: "report-2" }, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		await readTypedLinks(store, vocab, source, "No link now.", READ_AT);
		expect(await edgesOf(store, REPORT, "report-2", CITES.rel)).toEqual(["absent-1"]);
		expect(await unresolvedReferences(store)).toMatchObject([{ reference: { "@id": "absent-1", "@type": REPORT } }]);
	});

	it("promotes the reference in place when the record is written, keeping one edge and the reading's statement", async () => {
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		await report("absent-1", Access.unrestricted);
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		expect(await edgesOf(store, REPORT, source.id, CITES.rel)).toEqual(["absent-1"]);
		expect(await recordOf(store, REPORT, "absent-1", AccessQuery.all)).toMatchObject({ generatedAtTime: READ_AT });
		expect((await statementsWith(store, CITES.rel)).map((row) => row.reading?.["@id"])).toEqual([readingIdFor(REPORT, source.id)]);
		await readTypedLinks(store, vocab, source, "No link now.", READ_AT);
		expect(await recordOf(store, REPORT, "absent-1", AccessQuery.all), "a retraction doesn't remove the record that replaced the reference").toBeDefined();
	});

	it("lists an unresolved reference as a statement row and a reference row, each with the remedies that open it and its type", async () => {
		await readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT);
		const remedies = [individualRemedy({ persistedAs: REPORT, id: "absent-1" }), typeCollectionRemedy(REPORT)];
		expect(await statementsWith(store, CITES.rel)).toMatchObject([{ object: { "@id": "absent-1", "@type": REPORT }, unresolved: { remedies } }]);
		expect(await unresolvedReferences(store)).toEqual([
			{ reference: { "@id": "absent-1", "@type": REPORT }, reading: { "@id": readingIdFor(REPORT, source.id), "@type": READING_LABEL }, remedies },
		]);
		await report("absent-1", Access.unrestricted);
		expect((await statementsWith(store, CITES.rel))[0]?.unresolved, "a written record resolves it").toBeUndefined();
		expect(await unresolvedReferences(store)).toEqual([]);
	});

	it("keeps what the text still states when it is read again, and removes the one link it no longer states", async () => {
		await report("held", Access.unrestricted);
		const kept = "It [quotes:cites](#FieldReport:held:~:text=A%20report) and [first:cites](#FieldReport:absent-1)";
		await readTypedLinks(store, vocab, source, `${kept} and [second:cites](#FieldReport:absent-2).`, READ_AT);
		const cited = await edgesOf(store, REPORT, source.id, CITES.rel);
		const removes = vi.spyOn(store, "remove");
		await readTypedLinks(store, vocab, source, `${kept} and [second:cites](#FieldReport:absent-2).`, READ_AT);
		expect(removes, "a second reading of an unchanged text removes nothing").not.toHaveBeenCalled();
		expect(await edgesOf(store, REPORT, source.id, CITES.rel)).toEqual(cited);
		await readTypedLinks(store, vocab, source, `${kept}.`, READ_AT);
		expect(removes.mock.calls.map(([removal]) => removal)).toEqual([
			{ label: REPORT, id: source.id, edge: { rel: CITES.rel, to: { label: REPORT, id: "absent-2" } } },
			{ label: REPORT, id: "absent-2", reference: true },
		]);
		expect(await edgesOf(store, REPORT, source.id, CITES.rel)).toEqual(cited.filter((id) => id !== "absent-2"));
	});

	it("hands the store its declared records, its references and its edges as two batches, and the links of one relation as one unit", async () => {
		const batches: TUnitWrite[][] = [];
		const singles: string[] = [];
		await readTypedLinks(countingWrites(store, batches, singles), vocab, source, TEXT_OF_THE_REPORT, READ_AT);
		// The two rows' records are one batch; the second holds a reference for each absent record the text cites and one edge unit for
		// the two cites links, which share the record they start from and the relation.
		expect(
			batches.map((units) => units.length),
			`the reading wrote its records in batches of ${batches.map((units) => units.length).join(", ")}`,
		).toEqual([2, 3]);
		expect(singles, `the reading wrote a record on its own: ${singles.join(", ")}`).toEqual([READING_LABEL, READING_LABEL]);
	});

	it("reads the records its links name in as many reads whatever number of links it holds", async () => {
		const readsOf = async (count: number) => {
			const ids = Array.from({ length: count }, (_, at) => `cited-${count}-${at}`);
			for (const id of ids) await report(id, Access.unrestricted);
			const reads = vi.spyOn(store, "readRecords");
			await readTypedLinks(store, vocab, source, ids.map((id) => `[it:cites](#FieldReport:${id})`).join(" "), READ_AT);
			const made = reads.mock.calls.length;
			reads.mockRestore();
			expect(await edgesOf(store, REPORT, source.id, CITES.rel)).toHaveLength(count);
			return made;
		};
		await readsOf(1);
		expect(await readsOf(40)).toBe(await readsOf(1));
	});

	it("refuses a typed link to a part of an absent record, as unheld, with the type's records as its remedy", async () => {
		await expect(readTypedLinks(store, vocab, source, "[that clause:cites](#FieldReport:absent-1:~:text=a%20clause)", READ_AT)).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: REPORT, id: "absent-1" } },
			remedy: typeCollectionRemedy(REPORT),
		});
		expect(await statedOf(store, REPORT, source.id), "and its reading states nothing").toEqual([]);
	});

	it("anchors a typed link's passage of a held record with the words its text fragment states around the quote", async () => {
		await store.merge({ "@type": REPORT, id: "held-1", generatedAtTime: READ_AT, text: "The words before a clause and after it.", accessLevel: Access.unrestricted });
		await readTypedLinks(store, vocab, source, "[that clause:cites](#FieldReport:held-1:~:text=before%20-,a%20clause,-%20and)", READ_AT);
		const selector = async (field: string) => (await store.query({ predicate: field, namedGraph: TEXT_QUOTE_SELECTOR_LABEL })).map((q) => String(q.object));
		expect([await selector("exact"), await selector("prefix"), await selector("suffix")]).toEqual([["a clause"], ["before "], [" and"]]);
	});

	it("refuses a caller that doesn't hold the write of the reference's level, with the request of that action as its remedy", async () => {
		const action = writeAction(Access.unrestricted);
		await expect(as(PRIVATE_READER, () => readTypedLinks(store, vocab, source, "[the plan:cites](#FieldReport:absent-1)", READ_AT))).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.lacksAction, action },
			remedy: { do: "request", action },
		});
		expect(await edgesOf(store, REPORT, source.id, CITES.rel), "and writes neither the edge").toEqual([]);
		expect(await statedOf(store, REPORT, source.id), "and its reading states nothing").toEqual([]);
	});

	it("writes a reference at the text's level narrowed to its type's, so an unrestricted reader doesn't read a confidential text's reference", async () => {
		await report("private-1", Access.confidential);
		const secret = { label: REPORT, id: "private-1" };
		await readTypedLinks(store, vocab, secret, "[the plan:cites](#FieldReport:absent-1) and [the key:cites](#Secret:s1)", READ_AT);
		await readTypedLinks(store, vocab, source, "[the key:cites](#Secret:s2)", READ_AT);
		expect(await as(PUBLIC_READER, () => statementsWith(store, CITES.rel)), "an unrestricted text's link to a confidential type's reference").toMatchObject([
			{ subject: { "@id": source.id }, object: { "@id": "s2", "@type": SECRET } },
		]);
		expect(await as(PUBLIC_READER, () => edgesOf(store, REPORT, secret.id, CITES.rel)), "a confidential text's links").toEqual([]);
	});

	it("keeps the level of a confidential record an unrestricted reader's text names, and states it to that reader as it states an absent one", async () => {
		await report("private-1", Access.confidential);
		for (const id of ["private-1", "absent-1"]) {
			await as(PUBLIC_READER, () => readTypedLinks(store, vocab, source, `[the plan:cites](#FieldReport:${id})`, READ_AT));
			expect(await statedOf(store, REPORT, source.id), id).toEqual([
				{ kind: "reference", label: REPORT, id },
				{ kind: "edge", s: source.id, sLabel: REPORT, rel: CITES.rel, o: id, oLabel: REPORT },
			]);
			expect(await edgesOf(store, REPORT, source.id, CITES.rel), "the reading of the text again undoes its previous one").toEqual([id]);
		}
		expect([...new Set((await store.query({ subject: "private-1", namedGraph: REPORT })).map(({ accessLevel }) => accessLevel))]).toEqual([Access.confidential]);
		expect(await as(PUBLIC_READER, () => store.query({ subject: "private-1", namedGraph: REPORT })), "what the unrestricted reader reads of the record").toEqual([]);
	});

	it("promotes a reference only through its type's schema and the writer's levels", async () => {
		await readTypedLinks(store, vocab, source, "[the next task:requires](#Task:t1)", READ_AT);
		await expect(
			store.merge({ "@type": TASK, id: "t1", name: "", actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS, generatedAtTime: READ_AT, accessLevel: Access.unrestricted }),
		).rejects.toThrow("name");
		const node = { "@type": TASK, id: "t1", name: "The next task", actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS, generatedAtTime: READ_AT, accessLevel: Access.unrestricted };
		await expect(as(PRIVATE_READER, () => store.merge(node))).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action: writeAction(Access.unrestricted) } });
		expect(await store.versionOf({ label: TASK, id: "t1" }), "the reference stays").toBeNull();
		await store.merge(node);
		expect(await edgesOf(store, REPORT, source.id, REQUIRES.rel)).toEqual(["t1"]);
	});
});

describe("a reference's defining document", () => {
	let store: QuadStore;
	const plan = { label: REPORT, id: "docs/plan.md" };
	const other = { label: REPORT, id: "docs/notes.md" };
	/** A vocabulary that locates the record of a document by its path, as a document read in place names one. */
	const documents: TLinkVocabulary = { ...vocab, locatedAt: (location) => ({ persistedAs: REPORT, id: location }) };
	const reading = (source: typeof plan, markdown: string) => readTypedLinks(store, documents, source, markdown, READ_AT, { document: { path: source.id } });
	const referenceOf = async (source: typeof plan) => (await statedOf(store, source.label, source.id))?.find((entry) => entry.kind === "reference");
	const IS_DEFINED_BY = LinkRelations.IS_DEFINED_BY.rel;

	beforeEach(async () => {
		store = storeDeclaring(DECLARED, STORE_LEVELS);
		for (const { id } of [plan, other]) await store.merge({ "@type": REPORT, id, generatedAtTime: READ_AT, text: "A document.", accessLevel: Access.unrestricted });
	});

	it("states the record of the other document a link names in the reading's entry of the reference", async () => {
		await reading(plan, "[the lane:requires](completed/lanes.md#Task:lane-1)");
		expect(await referenceOf(plan)).toEqual({ kind: "reference", label: TASK, id: "lane-1", [IS_DEFINED_BY]: { label: REPORT, id: "docs/completed/lanes.md" } });
	});

	it("states no document where the link names a record by a path to its own document", async () => {
		await reading(plan, "[the lane:requires](plan.md#Task:lane-1)");
		expect(await referenceOf(plan)).toEqual({ kind: "reference", label: TASK, id: "lane-1" });
	});

	it("keeps in each reading's entry the document its own link names, where two texts name one reference", async () => {
		await reading(plan, "[the lane:requires](completed/lanes.md#Task:lane-1)");
		await reading(other, "[the lane:requires](archive/lanes.md#Task:lane-1)");
		expect((await referenceOf(plan))?.[IS_DEFINED_BY]).toEqual({ label: REPORT, id: "docs/completed/lanes.md" });
		expect((await referenceOf(other))?.[IS_DEFINED_BY]).toEqual({ label: REPORT, id: "docs/archive/lanes.md" });
	});
});

describe("a text's declared rows", () => {
	let store: QuadStore;
	const plan = { label: REPORT, id: "plan" };
	const PLAN = [
		'## <a id="Task:stage"></a> **The stage** [in progress:actionStatus](ActiveActionStatus)',
		"",
		'- [ ] <a id="Task:write"></a> **Write the store contract**: it [needs:requires](#Task:read) and [follows:cites](#FieldReport:spec)',
		'- [x] <a id="Task:read"></a> **Read the specification**',
		"",
		"The document [cites:cites](#FieldReport:spec) on its own.",
	].join("\n");
	const taskOf = (id: string) => store.readRecord({ label: TASK, schema: TaskSchema }, id, AccessQuery.all);

	beforeEach(async () => {
		store = storeDeclaring(DECLARED, STORE_LEVELS);
		for (const id of [plan.id, "spec", "other"]) await store.merge({ "@type": REPORT, id, generatedAtTime: READ_AT, text: "A text.", accessLevel: Access.unrestricted });
	});

	it("writes each row's record with its name, description, status and the heading it is part of, generated by the reading", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		expect(await taskOf("stage")).toMatchObject({ name: "The stage", actionStatus: SCHEMA_ACTIVE_ACTION_STATUS, accessLevel: Access.unrestricted });
		expect(await taskOf("write")).toMatchObject({
			name: "Write the store contract",
			description: "it [needs:requires](#Task:read) and [follows:cites](#FieldReport:spec)",
			actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS,
		});
		expect(await taskOf("read")).toMatchObject({ actionStatus: SCHEMA_COMPLETED_ACTION_STATUS });
		expect(await edgesOf(store, TASK, "write", PART_OF.rel)).toEqual(["stage"]);
		expect(await declaringText(store, { label: TASK, id: "write" })).toEqual({ reading: readingIdFor(REPORT, plan.id), text: plan });
	});

	it("states a row's links about the row's record, and the text's other links about the text", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		expect(await edgesOf(store, TASK, "write", REQUIRES.rel)).toEqual(["read"]);
		expect(await edgesOf(store, TASK, "write", CITES.rel)).toEqual(["spec"]);
		expect(await edgesOf(store, REPORT, plan.id, CITES.rel)).toEqual(["spec"]);
	});

	it("updates a row's record in place when the text is read again, keeping another text's edge to it", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		await readTypedLinks(store, vocab, { label: REPORT, id: "other" }, "[the work:cites](#Task:write)", READ_AT);
		await readTypedLinks(store, vocab, plan, PLAN.replace("- [ ] ", "- [x] ").replace(": it [needs:requires](#Task:read) and [follows:cites](#FieldReport:spec)", ""), READ_AT);
		const write = await taskOf("write");
		expect(write).toMatchObject({ actionStatus: SCHEMA_COMPLETED_ACTION_STATUS });
		expect(write?.description, "a description the row no longer states").toBeUndefined();
		expect(await edgesOf(store, TASK, "write", REQUIRES.rel)).toEqual([]);
		expect(await edgesOf(store, REPORT, "other", CITES.rel)).toEqual(["write"]);
	});

	it("removes the field of a label that the text declares and the row no longer states", async () => {
		const labelled = (row: string) =>
			`[Effort:estimatedDuration](${iriIn(namespacesOfType({}), LinkRelations.ESTIMATED_DURATION.uri)}) is a label.\n\n- [ ] <a id="Task:sized"></a> **Sized**. ${row}`;
		await readTypedLinks(store, vocab, plan, labelled("Effort: PT2H."), READ_AT);
		expect(await recordOf(store, TASK, "sized", AccessQuery.all)).toMatchObject({ effort: "PT2H" });
		await readTypedLinks(store, vocab, plan, labelled(""), READ_AT);
		expect(await recordOf(store, TASK, "sized", AccessQuery.all)).not.toHaveProperty("effort");
	});

	it("removes a row's record when the text no longer declares it", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		await readTypedLinks(store, vocab, plan, PLAN.split("\n").slice(0, 3).join("\n"), READ_AT);
		expect(await taskOf("read")).toBeUndefined();
		expect(await taskOf("write")).toBeDefined();
	});

	it("refuses a second text that declares the same record, with the remedy that opens the row of the text that declares it", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		const record = { persistedAs: TASK, id: "read" };
		await expect(readTypedLinks(store, vocab, { label: REPORT, id: "other" }, '- [ ] <a id="Task:read"></a> **Read it again**', READ_AT)).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.lifecycle, record, state: DECLARED_STATE.declared },
			remedy: partRemedy({ persistedAs: REPORT, id: plan.id }, { exact: declarationAnchor(record) }),
		});
		expect((await taskOf("read"))?.name).toBe("Read the specification");
	});

	it("refuses a record a confidential text declares to a caller that doesn't read the text, and doesn't name the text", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		await store.merge({ "@type": REPORT, "@id": plan.id, accessLevel: Access.confidential });
		await store.merge({ "@type": REPORT, id: "other", generatedAtTime: READ_AT, text: "Another report.", accessLevel: Access.unrestricted });
		const read = { label: TASK, id: "read" };
		expect(await as(PUBLIC_READER, () => declaringText(store, read)), "an unrestricted reader's write of the record by hand").toMatchObject({ text: plan });
		const refused = as(PUBLIC_READER, () => readTypedLinks(store, vocab, { label: REPORT, id: "other" }, '- [ ] <a id="Task:read"></a> **Read it again**', READ_AT));
		await expect(refused).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.lifecycle, state: DECLARED_STATE.declared },
			remedy: individualRemedy({ persistedAs: TASK, id: "read" }),
		});
		await expect(refused).rejects.toThrow(DECLARED_BY_AN_UNREAD_TEXT);
		await expect(refused).rejects.not.toThrow(plan.id);
	});

	it("refuses a row that declares a record written by hand", async () => {
		await store.merge({ "@type": TASK, id: "read", name: "By hand", actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS, generatedAtTime: READ_AT, accessLevel: Access.unrestricted });
		await expect(readTypedLinks(store, vocab, plan, PLAN, READ_AT)).rejects.toMatchObject({
			refused: { cause: REFUSAL_CAUSE.lifecycle, record: { persistedAs: TASK, id: "read" }, state: DECLARED_STATE.undeclared },
			remedy: individualRemedy({ persistedAs: TASK, id: "read" }),
		});
	});

	it("promotes a reference another text made when a row declares its record", async () => {
		await readTypedLinks(store, vocab, { label: REPORT, id: "other" }, "[the work:cites](#Task:write)", READ_AT);
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		expect((await taskOf("write"))?.name).toBe("Write the store contract");
		expect(await edgesOf(store, REPORT, "other", CITES.rel)).toEqual(["write"]);
		expect(await unresolvedReferences(store)).toEqual([]);
	});

	it("reads a text again after a reading of it stopped partway, and removes a record the stopped reading declared that the text no longer does", async () => {
		const stopping = `${PLAN}\n\n[that clause:cites](#FieldReport:absent-1:~:text=a%20clause)`;
		await expect(readTypedLinks(store, vocab, plan, stopping, READ_AT)).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
		expect(await declaringText(store, { label: TASK, id: "read" })).toEqual({ reading: readingIdFor(REPORT, plan.id), text: { label: REPORT, id: plan.id } });
		await readTypedLinks(store, vocab, plan, PLAN.split("\n").slice(0, 3).join("\n"), READ_AT);
		expect(await taskOf("read")).toBeUndefined();
		expect((await taskOf("write"))?.name).toBe("Write the store contract");
	});

	it("names the reading as the generator of each record the text declares", async () => {
		await readTypedLinks(store, vocab, plan, PLAN, READ_AT);
		expect(await edgesOf(store, TASK, "stage", WAS_STATED_BY.rel)).toEqual([readingIdFor(REPORT, plan.id)]);
		expect(curieOf({ label: TASK, id: "stage" })).toBe("Task:stage");
		expect(await store.query({ subject: NOTE_LABEL })).toEqual([]);
	});
});

describe("a feature's prose reading", () => {
	let store: QuadStore;
	const step = { label: REPORT, id: "step-1" };
	const feature = { label: REPORT, id: "feature-1" };
	const { CONFORMS_TO } = LinkRelations;
	const task = (id: string, extra: Record<string, unknown> = {}) =>
		store.merge({ "@type": TASK, id, name: id, actionStatus: SCHEMA_POTENTIAL_ACTION_STATUS, generatedAtTime: READ_AT, accessLevel: Access.unrestricted, ...extra });

	beforeEach(async () => {
		store = storeDeclaring(DECLARED, STORE_LEVELS);
		for (const { id } of [step, feature]) await store.merge({ "@type": REPORT, id, generatedAtTime: READ_AT, text: "A report.", accessLevel: Access.unrestricted });
		await task("implements", { [CONFORMS_TO.rel]: referenceTo(feature.label, feature.id) });
	});

	it("states a prerequisite of the feature, of the step and of each record that conforms to the feature, each in one edge", async () => {
		await readProseLinks(store, vocab, step, "[needs:requires](#Task:absent)", step.id, READ_AT, feature);
		for (const { label, id } of [step, feature, { label: TASK, id: "implements" }]) expect(await edgesOf(store, label, id, REQUIRES.rel), id).toEqual(["absent"]);
		expect(new Set((await unresolvedReferences(store)).map(({ reference }) => reference["@id"]))).toEqual(new Set(["absent"]));
	});

	it("states a conformance of the feature and of its conforming records, and leaves a link of another relation on the step alone", async () => {
		await readProseLinks(store, vocab, step, "[proves:conformsTo](#Task:spec) [also:cites](#FieldReport:feature-1)", step.id, READ_AT, feature);
		expect(await edgesOf(store, TASK, "implements", CONFORMS_TO.rel)).toEqual([feature.id, "spec"]);
		expect(await edgesOf(store, feature.label, feature.id, CITES.rel)).toEqual([]);
		expect(await edgesOf(store, step.label, step.id, CITES.rel)).toEqual([feature.id]);
	});

	it("replaces the feature's edges where a second reading states others, and states the step alone where no feature is passed", async () => {
		await readProseLinks(store, vocab, step, "[needs:requires](#Task:absent)", step.id, READ_AT, feature);
		await readProseLinks(store, vocab, step, "[needs:requires](#Task:other)", step.id, READ_AT, feature);
		expect(await edgesOf(store, feature.label, feature.id, REQUIRES.rel)).toEqual(["other"]);
		await readProseLinks(store, vocab, step, "[needs:requires](#Task:absent)", step.id, READ_AT);
		expect(await edgesOf(store, feature.label, feature.id, REQUIRES.rel)).toEqual([]);
		expect(await edgesOf(store, step.label, step.id, REQUIRES.rel)).toEqual(["absent"]);
	});
});
