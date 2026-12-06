/**
 * A write of a record that others depend on joins the queue as an invalidation, a tick flags each dependent stale, transitively and once
 * for one write, and a write makes due and evaluates each standing query that read it at a level that reads it. The step `{record} is stale`
 * reads the invalidation that flags a record over the same store. A flagged step cell whose statement is a read is dispatched again and
 * written again, within a bound of dispatches in one tick, and a cell that doesn't hold a statement, as a model's turn, stays flagged.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { QUEUED_STATUS } from "../domains/queue.js";
import { NODE_KEY, WRITE_VERB, curieOf, referenceTo, type TWriteVerb } from "../domains/unit.js";
import {
	INVALIDATION_DOMAINS,
	INVALIDATION_FANOUT,
	INVALIDATION_LABEL,
	InvalidationRecord,
	REDISPATCH_BOUND,
	StandingQueryRecord,
	STANDING_QUERY_EDGE,
	STANDING_QUERY_LABEL,
	invalidationIdOf,
} from "../domains/invalidation.js";
import { invalidationOfWrite, staleInvalidation, stalenessTick, type TRedispatch, type TStalenessPorts } from "./staleness.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/typed-links.js";
import { refusalSaid } from "../../transport/domains/rpc-wire.js";
import type { TQueueAt } from "./queue.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import {
	Access,
	CONCEPT_LABEL,
	LinkRelations,
	NOTE_LABEL,
	NoteRecord,
	PersistedVertexSchema,
	TAGGING_LABEL,
	noteDomainDefinition,
	type AccessLevel,
} from "../../domains/resources.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "../../domains/taxonomy-domains.js";
import { OA_TAGGING } from "../../domains/vocabularies.js";
import { callerAt, readerAt, runInCall } from "../../domains/capability-context.js";
import { EVERY_ACTION } from "../../domains/actions.js";
import { EXPR } from "../../steps/domains/statement-ast.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, earlDomainDefinitions, waypointTestCase } from "../../domains/earl.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { recordOf } from "./record-reads.js";
import { getDefaultWorld } from "../../test/lib.js";
import { setStepperWorldsAndDomains } from "../../domains/util.js";
import { holdStalenessStore } from "../domains/write-queues.js";
import { StalenessStepper } from "../staleness-stepper.js";

const AT = new Date("2026-12-05T00:00:00.000Z");
const [PAGE, SUMMARY, DIGEST] = ["Page", "Summary", "Digest"];
/** A read statement a standing query holds: a read of the pages. */
const PAGES_READ = { statement: { functor: "pages_held", args: [{ name: "type", expr: { kind: EXPR.literal, text: PAGE } }], options: [] }, line: `list "${PAGE}"` };
const Identified = PersistedVertexSchema.extend({ id: z.string() });
const DOMAINS = [
	declareDomain({
		selectors: ["page"],
		schema: Identified,
		description: "A page.",
		topology: { persistedAs: PAGE, id: "id", accessLevel: [Access.private, Access.public], properties: { id: "identifier" } },
	}),
	declareDomain({
		selectors: ["summary"],
		schema: Identified,
		description: "A summary derived from a page.",
		topology: {
			persistedAs: SUMMARY,
			id: "id",
			accessLevel: [Access.private, Access.public],
			properties: { id: "identifier" },
			edges: { [LinkRelations.WAS_DERIVED_FROM.rel]: { rel: LinkRelations.WAS_DERIVED_FROM.rel, range: PAGE } },
		},
	}),
	declareDomain({
		selectors: ["digest"],
		schema: Identified,
		description: "A digest that used a summary, and that a summary of it used in turn.",
		topology: {
			persistedAs: DIGEST,
			id: "id",
			accessLevel: [Access.private, Access.public],
			properties: { id: "identifier" },
			edges: { [LinkRelations.USED.rel]: { rel: LinkRelations.USED.rel, range: [SUMMARY, DIGEST] } },
		},
	}),
	...INVALIDATION_DOMAINS,
	...earlDomainDefinitions,
	seqPathDomainDefinition,
];

/** The step cells' statement the tests dispatch again: a read of the pages, which the fake dispatch runs. */
const CELL_READ = PAGES_READ;
/** The record of the step of a cell's `count`th dispatch again, and its path. */
const redispatchOf = (count: number): TRedispatch => ({ step: `1790000000000-1.0.${count}`, seqPath: `0.0.${count}` });

/** A store of `domains`, and the engine's ports over it, whose evaluation of a standing query returns `verdicts`' entry and whose dispatch
 *  of a step cell again records the cell and returns the next step's record. */
function engine(verdicts: Map<string, TVerdict> = new Map(), domains: TDomainDefinition[] = DOMAINS) {
	const store = storeOfDomains(domains, OPEN_TEST_LEVELS);
	const evaluated: string[] = [];
	const redispatched: string[] = [];
	const clock = { now: AT };
	const ports: TStalenessPorts = {
		store,
		domains: mapDefinitionsToDomains(domains, resolveOrigin),
		now: () => clock.now,
		atLevel: (_level, work) => work(),
		asInstance: (read) => read(),
		evaluate: (query) => {
			evaluated.push(query.id);
			const verdict = verdicts.get(query.id);
			if (verdict === undefined) throw new Error(`the test doesn't state a verdict of ${query.id}`);
			const readKeys = [PAGE, SHOWN];
			const step = evaluationStep(evaluated.length);
			const waypoint = query.name === WAYPOINT_QUERY;
			return Promise.resolve(
				verdict === VERDICT.proved ? { verdict, readKeys, step, waypoint } : { verdict, cause: `${query.name} holds as ${verdict}`, readKeys, step, waypoint },
			);
		},
		redispatch: (cell) => {
			redispatched.push(cell.id);
			return Promise.resolve(redispatchOf(redispatched.length));
		},
	};
	/** Moves the engine's clock a second later, as a later write's time is. */
	const later = () => {
		clock.now = new Date(clock.now.getTime() + 1_000);
	};
	return { store, ports, evaluated, redispatched, later };
}
/** The step record of a standing query's `count`th evaluation, under which its derivation is recorded: each evaluation is a step of its own. */
/** The name of the standing query the tests register as a waypoint's: a waypoint's outcome, which its evaluations assert. */
const WAYPOINT_QUERY = "a page is held";
const evaluationStep = (count: number): string => `1790000000000-1.1.${count}`;
/** A record an evaluation reads, by its key. */
const SHOWN = curieOf({ label: PAGE, id: "shown" });
const at: TQueueAt = { now: () => AT, signal: new AbortController().signal, startsRoundsUntil: new Date(AT.getTime() + 60_000) };
/** Ticks until a tick completes no invalidation, and returns how many each tick completed. A child at a more public level than its
 *  parent is attempted in the same tick, and one at a more restricted level in the next. */
async function settled(ports: TStalenessPorts): Promise<number[]> {
	const completed: number[] = [];
	for (;;) {
		const { invalidations } = await stalenessTick(ports, { ...at, now: ports.now, startsRoundsUntil: new Date(ports.now().getTime() + 60_000) });
		const count = Object.values(invalidations).reduce((sum, { completed }) => sum + completed, 0);
		if (count === 0) return completed;
		completed.push(count);
	}
}
/** The unit a write of the record `id` of `label` states, as the engine reads it. */
const unitOf = (verb: TWriteVerb, label: string, id: string) => ({ verb, version: undefined, record: { label, id }, parts: [] });
const record = (label: string, id: string, accessLevel: AccessLevel, edges: Record<string, unknown> = {}) => ({ [NODE_KEY.type]: label, id, accessLevel, ...edges });

/** Writes the root invalidation a write of `id` of `label` joins the queue with, as the store's write would. */
async function written(ports: TStalenessPorts, verb: TWriteVerb, label: string, id: string): Promise<number> {
	const nodes = await invalidationOfWrite(ports, unitOf(verb, label, id));
	for (const node of nodes) await ports.store.writeMany([{ verb: WRITE_VERB.create, node }]);
	return nodes.length;
}

describe("the staleness engine", () => {
	it("doesn't queue a write that nothing depends on or subscribes to, nor a create, which has no dependents yet", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.public));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(0);
		await store.merge(record(SUMMARY, "s1", Access.public, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.create, PAGE, "p1")).toBe(0);
	});

	it("flags each dependent stale transitively, once for one write through a cycle, each at the more restricted level", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.public));
		await store.merge(record(SUMMARY, "s1", Access.public, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		await store.merge(record(DIGEST, "d1", Access.private, { [LinkRelations.USED.rel]: referenceTo(SUMMARY, "s1") }));
		// A digest that used d1, which d1 doesn't use, and d1 using d2 closes a cycle the engine reaches once.
		await store.merge(record(DIGEST, "d2", Access.public, { [LinkRelations.USED.rel]: [referenceTo(DIGEST, "d1")] }));
		await store.merge(record(DIGEST, "d1", Access.private, { [LinkRelations.USED.rel]: [referenceTo(SUMMARY, "s1"), referenceTo(DIGEST, "d2")] }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		expect(await settled(ports)).toEqual([2, 2]);
		const of = async (label: string, id: string) => store.readRecord(InvalidationRecord, invalidationIdOf({ label, id }, AT.toISOString()), AccessQuery.all);
		expect(await of(PAGE, "p1")).toMatchObject({ depth: 0, accessLevel: Access.private, actionStatus: QUEUED_STATUS.completed });
		expect(await of(SUMMARY, "s1")).toMatchObject({ depth: 1, accessLevel: Access.public, actionStatus: QUEUED_STATUS.completed });
		expect(await of(DIGEST, "d1")).toMatchObject({ depth: 2, accessLevel: Access.private });
		expect(await of(DIGEST, "d2")).toMatchObject({ depth: 3, accessLevel: Access.private });
		const { total } = await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(total).toBe(4);
	});

	it("reads a record stale once a write of a record it depends on flags it, and current once it is written again, though nothing depends on it", async () => {
		const { store, ports, later } = engine();
		await store.merge(record(PAGE, "p1", Access.public));
		await store.merge(record(SUMMARY, "s1", Access.public, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		const summary = { label: SUMMARY, id: "s1" };
		expect(await staleInvalidation(ports, summary)).toBeUndefined();
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await settled(ports);
		expect(await staleInvalidation(ports, summary)).toMatchObject({ invalidatedType: SUMMARY, invalidatedId: "s1", depth: 1, atTime: AT.toISOString() });
		expect(await staleInvalidation(ports, { label: PAGE, id: "p1" }), "the written record's own invalidation doesn't flag it").toBeUndefined();

		later();
		expect(await written(ports, WRITE_VERB.merge, SUMMARY, "s1"), "a write of a flagged record joins the queue").toBe(1);
		await settled(ports);
		expect(await staleInvalidation(ports, summary)).toBeUndefined();
		expect(await written(ports, WRITE_VERB.merge, SUMMARY, "s1"), "a write of a current record nothing depends on doesn't").toBe(0);

		later();
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await settled(ports);
		expect(await staleInvalidation(ports, summary)).toMatchObject({ depth: 1 });
	});

	it("runs the step `{record} is stale` over the engine's store: it returns the invalidation of a flagged record, and is refuted for a current one", async () => {
		const { store, ports } = engine();
		const world = getDefaultWorld();
		const stepper = new StalenessStepper();
		await setStepperWorldsAndDomains([stepper], world);
		holdStalenessStore(world, { store, readingKeys: async (within) => ({ value: await within(), readKeys: [] }) });
		await store.merge(record(PAGE, "p1", Access.public));
		await store.merge(record(SUMMARY, "s1", Access.public, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await settled(ports);
		const isStale = (id: string) => inTestStep("0.1", () => stepper.steps.isStale.action({ record: { persistedAs: SUMMARY, id } }));
		expect(await isStale("s1")).toMatchObject({ ok: true, products: { invalidatedType: SUMMARY, invalidatedId: "s1", depth: 1 } });
		expect(await isStale("s2")).toMatchObject({ ok: false });
	});

	it("fails an invalidation whose dependents pass the fan-out bound with the bound as its cause and the remedy that opens the written record, and flags none", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.public));
		for (let at = 0; at <= INVALIDATION_FANOUT; at++)
			await store.merge(record(SUMMARY, `s${at}`, Access.public, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await stalenessTick(ports, at);
		const refused = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.dependents, stated: String(INVALIDATION_FANOUT + 1), held: String(INVALIDATION_FANOUT) };
		const remedy = individualRemedy({ persistedAs: PAGE, id: "p1" });
		expect(await store.readRecord(InvalidationRecord, invalidationIdOf({ label: PAGE, id: "p1" }, AT.toISOString()), AccessQuery.all)).toMatchObject({
			actionStatus: QUEUED_STATUS.failed,
			refused,
			remedy,
			error: refusalSaid(refused, remedy),
		});
		expect((await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all })).total).toBe(1);
	});

	it("evaluates a new standing query, and again after a write it read at a level that reads the write, and not after a private write", async () => {
		const verdicts = new Map<string, TVerdict>([["pages", VERDICT.refuted]]);
		const { store, ports, evaluated } = engine(verdicts);
		const query = {
			id: "pages",
			name: WAYPOINT_QUERY,
			statement: PAGES_READ,
			actionStatus: QUEUED_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			generatedAtTime: AT.toISOString(),
		};
		await store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...query, accessLevel: Access.public });
		await stalenessTick(ports, at);
		expect(await store.readRecord(StandingQueryRecord, "pages", AccessQuery.all)).toMatchObject({
			verdict: VERDICT.refuted,
			readKeys: [PAGE, SHOWN],
			actionStatus: QUEUED_STATUS.completed,
		});
		const held = await recordOf(store, STANDING_QUERY_LABEL, "pages", AccessQuery.all);
		expect(held?.[STANDING_QUERY_EDGE.evaluatedBy], "the standing query links the step record of its evaluation").toEqual([referenceTo(SEQ_PATH_LABEL, evaluationStep(1))]);
		const testCase = await recordOf(store, EARL_LABEL.testCase, waypointTestCase(query.name).id, AccessQuery.all);
		expect(testCase?.[EARL_ASSERTION_EDGE.used], "the waypoint's test case, which every level shares, states no record read").toBeUndefined();
		const asserted = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(asserted.total, "the evaluation asserts the waypoint's test case").toBe(1);
		expect(asserted.vertices[0]?.[EARL_ASSERTION_EDGE.used], "the assertion uses each record the evaluation read").toEqual([{ [NODE_KEY.id]: SHOWN }]);

		await store.merge(record(PAGE, "hidden", Access.private));
		expect(await written(ports, WRITE_VERB.create, PAGE, "hidden")).toBe(1);
		await stalenessTick(ports, at);
		expect(evaluated).toEqual(["pages"]);

		verdicts.set("pages", VERDICT.proved);
		await store.merge(record(PAGE, "shown", Access.public));
		expect(await written(ports, WRITE_VERB.create, PAGE, "shown")).toBe(1);
		await stalenessTick(ports, at);
		expect(evaluated).toEqual(["pages", "pages"]);
		expect(await store.readRecord(StandingQueryRecord, "pages", AccessQuery.all)).toMatchObject({ verdict: VERDICT.proved });
	});

	it("asserts one waypoint at two levels apart: a public reader reads the public assertion alone, and no record the private one read", async () => {
		const { store, ports } = engine();
		const [SECRET, OPEN] = [curieOf({ label: PAGE, id: "secret" }), curieOf({ label: PAGE, id: "open" })];
		const readOf = new Map([
			["wp-private", SECRET],
			["wp-public", OPEN],
		]);
		const levelled: TStalenessPorts = {
			...ports,
			atLevel: (level, work) => runInCall(readerAt(level), work),
			evaluate: (query) =>
				Promise.resolve({ verdict: VERDICT.proved, readKeys: [PAGE, readOf.get(query.id) ?? ""], step: evaluationStep(query.id === "wp-private" ? 1 : 2), waypoint: true }),
		};
		const due = {
			name: WAYPOINT_QUERY,
			statement: PAGES_READ,
			actionStatus: QUEUED_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			generatedAtTime: AT.toISOString(),
		};
		await store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: "wp-private", accessLevel: Access.private });
		await store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: "wp-public", accessLevel: Access.public });
		await stalenessTick(levelled, at);
		const publicly = await runInCall(readerAt(Access.public), async () => ({
			assertions: (await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices,
			testCases: (await store.readRecords({ label: EARL_LABEL.testCase, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices,
		}));
		expect(
			publicly.assertions.map((assertion) => assertion[EARL_ASSERTION_EDGE.used]),
			"the public assertion alone, with what the public query read",
		).toEqual([[{ [NODE_KEY.id]: OPEN }]]);
		expect(JSON.stringify(publicly), "no record the private query read").not.toContain("secret");
		expect(
			publicly.testCases.map(({ id, name }) => ({ id, name })),
			"the test case states the waypoint's outcome alone",
		).toEqual([{ id: waypointTestCase(WAYPOINT_QUERY).id, name: WAYPOINT_QUERY }]);
		const privately = await runInCall(readerAt(Access.private), () => store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all }));
		expect(privately.total, "a private reader reads both assertions").toBe(2);
	});

	it("flags the later cells of an edited Note's branch of a thread, and not the cells of a sibling branch or the cell it replies to", async () => {
		const { store, ports } = engine(new Map(), [noteDomainDefinition, bodyDomainDefinition, ...INVALIDATION_DOMAINS]);
		const AUTHOR = "did:example:reader";
		const cell = (step: string, body: string, replyTo?: string) =>
			inTestStep(step, () =>
				store.create({
					[NODE_KEY.type]: NOTE_LABEL,
					author: AUTHOR,
					generatedAtTime: AT.toISOString(),
					accessLevel: Access.public,
					body,
					...(replyTo === undefined ? {} : { [LinkRelations.NARRATE.rel]: referenceTo(NOTE_LABEL, replyTo) }),
				}),
			);
		const root = await cell("0.1", "the question");
		const branch = await cell("0.2", "one answer", root);
		const sibling = await cell("0.3", "another answer", root);
		const later = await cell("0.4", "a step after the answer", branch);
		const read = await store.versionOf({ label: NOTE_LABEL, id: branch });
		await inTestStep("0.2", () => store.update({ [NODE_KEY.type]: NOTE_LABEL, id: branch, body: "the answer, edited" }, read));
		expect(await written(ports, WRITE_VERB.update, NOTE_LABEL, branch)).toBe(1);
		await settled(ports);
		const { vertices } = await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all });
		const invalidated = vertices.map((vertex) => InvalidationRecord.schema.parse(vertex)).map(({ invalidatedId, depth }) => ({ invalidatedId, depth }));
		expect(invalidated).toEqual(
			expect.arrayContaining([
				{ invalidatedId: branch, depth: 0 },
				{ invalidatedId: later, depth: 1 },
			]),
		);
		expect(invalidated.map(({ invalidatedId }) => invalidatedId)).not.toContain(sibling);
		expect(invalidated.map(({ invalidatedId }) => invalidatedId)).not.toContain(root);
	});

	/** A store of Notes and the engine over it, with `note`, which writes a cell of a thread at its own step. */
	function thread() {
		const held = engine(new Map(), [noteDomainDefinition, bodyDomainDefinition, ...INVALIDATION_DOMAINS]);
		let steps = 0;
		const note = (body: string, fields: Record<string, unknown> = {}, replyTo?: string) =>
			inTestStep(`0.${++steps}`, () =>
				held.store.create({
					[NODE_KEY.type]: NOTE_LABEL,
					author: "did:example:reader",
					generatedAtTime: AT.toISOString(),
					accessLevel: Access.public,
					body,
					...fields,
					...(replyTo === undefined ? {} : { [LinkRelations.NARRATE.rel]: referenceTo(NOTE_LABEL, replyTo) }),
				}),
			);
		/** Edits the cell `id`, as a person edits an earlier cell of a thread, and joins the write's invalidation to the queue. */
		const edit = async (id: string, body: string) => {
			const read = await held.store.versionOf({ label: NOTE_LABEL, id });
			await inTestStep(`0.${++steps}`, () => held.store.update({ [NODE_KEY.type]: NOTE_LABEL, id, body }, read));
			return await written(held.ports, WRITE_VERB.update, NOTE_LABEL, id);
		};
		const stale = (id: string) => staleInvalidation(held.ports, { label: NOTE_LABEL, id });
		const invalidationOf = (id: string) => held.store.readRecord(InvalidationRecord, invalidationIdOf({ label: NOTE_LABEL, id }, AT.toISOString()), AccessQuery.all);
		return { ...held, note, edit, stale, invalidationOf };
	}

	it("dispatches a flagged step cell whose statement reads again and writes it again, so it reads current, and leaves a model's turn flagged", async () => {
		const { store, ports, redispatched, later, note, edit, stale, invalidationOf } = thread();
		const question = await note("the question");
		const cell = await note(CELL_READ.line, { statement: CELL_READ }, question);
		const answer = await note("the model's answer", {}, question);
		expect(await edit(question, "the question, edited")).toBe(1);
		await settled(ports);
		expect(redispatched, "the step cell alone is dispatched again").toEqual([cell]);
		expect(await store.readRecord(NoteRecord, cell, AccessQuery.all), "the cell states the path of the step that ran").toMatchObject({ seqPath: "0.0.1" });
		expect(await invalidationOf(cell)).toMatchObject({ actionStatus: QUEUED_STATUS.completed });
		expect(await stale(answer), "a model's turn stays flagged for its control").toMatchObject({ depth: 1 });
		expect(await invalidationOf(answer)).toMatchObject({ actionStatus: QUEUED_STATUS.completed });

		later();
		expect(await written(ports, WRITE_VERB.merge, NOTE_LABEL, cell), "the engine's write of the flagged cell joins the queue").toBe(1);
		await settled(ports);
		expect(await stale(cell), "the cell's own write states it current").toBeUndefined();
		expect(redispatched, "a current cell isn't dispatched again").toEqual([cell]);
	});

	it("dispatches at most REDISPATCH_BOUND step cells in one tick, and refuses the next with the bound, the count and the remedy that opens the cell", async () => {
		const { store, ports, redispatched, note, edit, stale, invalidationOf } = thread();
		const question = await note("the question");
		const cells: string[] = [];
		for (let at = 0; at <= REDISPATCH_BOUND; at++) cells.push(await note(`${CELL_READ.line} ${at}`, { statement: CELL_READ }, question));
		expect(await edit(question, "the question, edited")).toBe(1);
		await settled(ports);
		expect(redispatched).toHaveLength(REDISPATCH_BOUND);
		const [refusedCell] = cells.filter((cell) => !redispatched.includes(cell));
		if (refusedCell === undefined) throw new Error("the tick dispatched every cell again");
		const refused = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.redispatches, stated: String(REDISPATCH_BOUND + 1), held: String(REDISPATCH_BOUND) };
		const remedy = individualRemedy({ persistedAs: NOTE_LABEL, id: refusedCell });
		expect(await invalidationOf(refusedCell)).toMatchObject({ actionStatus: QUEUED_STATUS.failed, refused, remedy, error: refusalSaid(refused, remedy) });
		expect(await stale(refusedCell), "the refused cell stays flagged").toMatchObject({ depth: 1 });
		const seqPaths = await Promise.all(cells.map(async (cell) => (await store.readRecord(NoteRecord, cell, AccessQuery.all))?.seqPath));
		expect(
			seqPaths.filter((seqPath) => seqPath !== undefined),
			"each dispatched cell is written again",
		).toHaveLength(REDISPATCH_BOUND);
	});

	it("flags a tagging stale when the concept it names as its body is edited", async () => {
		const { store, ports } = engine(new Map(), [noteDomainDefinition, bodyDomainDefinition, conceptDomainDefinition, taggingDomainDefinition, ...INVALIDATION_DOMAINS]);
		const TAGGER = "did:example:reader";
		const note = await inTestStep("0.1", async () => {
			await store.create({ [NODE_KEY.type]: CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT.toISOString(), accessLevel: Access.public });
			return await store.create({ [NODE_KEY.type]: NOTE_LABEL, author: TAGGER, generatedAtTime: AT.toISOString(), accessLevel: Access.public, body: "the tagged note" });
		});
		const tagging = await runInCall(callerAt({ held: [EVERY_ACTION], principal: TAGGER }), () =>
			store.create({
				[NODE_KEY.type]: TAGGING_LABEL,
				motivatedBy: OA_TAGGING,
				generatedAtTime: AT.toISOString(),
				accessLevel: Access.public,
				[LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, note),
				[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, "verified"),
				[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo("Principal", TAGGER),
			}),
		);
		await store.merge({ [NODE_KEY.type]: CONCEPT_LABEL, id: "verified", prefLabel: "verified by a second reader", generatedAtTime: AT.toISOString(), accessLevel: Access.public });
		expect(await written(ports, WRITE_VERB.merge, CONCEPT_LABEL, "verified")).toBe(1);
		await settled(ports);
		expect(await store.readRecord(InvalidationRecord, invalidationIdOf({ label: TAGGING_LABEL, id: tagging }, AT.toISOString()), AccessQuery.all)).toMatchObject({
			depth: 1,
			accessLevel: Access.public,
		});
	});
});
