/**
 * A write of a record that others depend on joins the queue as an invalidation, a tick flags each dependent stale, transitively and once
 * for one write, and a write makes due and evaluates each standing query that read it at a level that reads it. The step `{record} is stale`
 * reads the invalidation that flags a record over the same store. A flagged step cell whose statement is a read is dispatched again and
 * written again, within a bound of dispatches in one tick, and a cell that doesn't hold a statement, as a model's turn, stays flagged.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it, vi } from "vitest";
import { runEngineWrite } from "../domains/engine-writes.js";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import type { TStoreLevels } from "../../steps/ports.js";
import { mapDefinitionsToDomains, registerDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { VERDICT, verdictOf, type TVerdict } from "../../domains/protocol.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { NODE_KEY, WRITE_VERB, curieOf, referencedNames, referenceTo, type TNode, type TRecordName, type TUnitWrite, type TWriteVerb } from "../domains/unit.js";
import { registeredWaypointQuery, rootInvalidation, standingQueryIdOf, waypointQueryIdOf } from "../derivations/dependencies.js";
import { mergeAll, writeAll } from "./write-many.js";
import { STORE_WIDE } from "../../actuality/domains/feature-trace.js";
import {
	INVALIDATION_DEPTH,
	INVALIDATION_DOMAINS,
	INVALIDATION_FANOUT,
	INVALIDATION_LABEL,
	InvalidationRecord,
	REDISPATCH_BOUND,
	STANDING_QUERY_ASSERTOR,
	StandingQueryRecord,
	STANDING_QUERY_EDGE,
	STANDING_QUERY_LABEL,
	invalidationIdOf,
} from "../domains/invalidation.js";
import { invalidationOfRemoval, invalidationOfWrite, staleInvalidation, stalenessTick, type TRedispatch, type TStalenessPorts } from "./staleness.js";
import { stalenessOfRecord } from "./stale-reads.js";
import { RECORD_CHANGE, type TStaleness } from "../domains/individual-with-edges.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { refusalSaid, requestRemedy } from "../../transport/domains/rpc-wire.js";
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
	type Visibility,
	visibilityOf,
	levelsWithin,
} from "../../domains/resources.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "../../domains/taxonomy-domains.js";
import { OA_TAGGING } from "../../domains/vocabularies.js";
import { accessBound, callerAt, readerAt, runAsInstance, runInCall, runReadingAsTheInstance, runWritingAt, writeBound } from "../../domains/capability-context.js";
import { EVERY_ACTION, readAction, writeAction } from "../../domains/actions.js";
import { EXPR } from "../../steps/domains/statement-ast.js";
import { pageBound } from "../../steps/domains/quad-types.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions, watchedTestCase, waypointAssertions, waypointTestCase } from "../../domains/earl.js";
import { writeEarlAssertions } from "./earl-assertions.js";
import { assertionsOfTests } from "./corrections.js";
import { holdsOneOf } from "../../steps/domains/quad-types.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD, seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { writeStepRecord } from "../../test/actuality-records.js";
import { EDGE_TARGET } from "../derivations/edge-declarations.js";
import { recordOf } from "./record-reads.js";
import { itemAt } from "../../domains/item-at.js";
import { getDefaultWorld } from "../../test/lib.js";
import { Resolver } from "../../actuality/pipelines/resolver.js";
import { createStepHandler } from "../../steps/pipelines/step-registry.js";
import { constructorName } from "../../domains/constructor-name.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { setStepperWorldsAndDomains } from "../../domains/util.js";
import { holdStalenessStore } from "../domains/write-queues.js";
import { StalenessStepper } from "../staleness-stepper.js";
import { ACTION_STATUS } from "../../domains/action-status.js";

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
		topology: { persistedAs: PAGE, identity: MADE_HERE, id: "id", accessLevel: [Access.confidential, Access.unrestricted], properties: { id: "identifier" } },
	}),
	declareDomain({
		selectors: ["summary"],
		schema: Identified,
		description: "A summary derived from a page.",
		topology: {
			persistedAs: SUMMARY,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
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
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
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
const redispatchOf = (count: number): TRedispatch => ({ step: `1790000000000-1.0.${count}` });

/** A store of `domains`, and the engine's ports over it, whose evaluation of a standing query returns `verdicts`' entry and whose dispatch
 *  of a step cell again records the cell and returns the next step's record. */
function engine(verdicts: Map<string, TVerdict> = new Map(), domains: TDomainDefinition[] = DOMAINS, levels: TStoreLevels = OPEN_TEST_LEVELS) {
	const store = storeOfDomains(domains, levels);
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
			return Promise.resolve(verdict === VERDICT.proved ? { verdict, readKeys, step } : { verdict, cause: `${query.name} holds as ${verdict}`, readKeys, step });
		},
		declaredStatements: (outcome) => (outcome === WAYPOINT_QUERY ? [PAGES_READ] : []),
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
/** The outcome of another waypoint, whose declared rule states a statement other than the pages' read. */
const OTHER_OUTCOME = "a summary is held";
/** The statement of the rule of `OTHER_OUTCOME`: a read of the summaries. */
const OTHER_READ = { statement: { functor: "summaries_held", args: [{ name: "type", expr: { kind: EXPR.literal, text: SUMMARY } }], options: [] }, line: `list "${SUMMARY}"` };
const evaluationStep = (count: number): string => `1790000000000-1.1.${count}`;
/** A record an evaluation reads, by its key. */
const SHOWN = curieOf({ label: PAGE, id: "shown" });
const at: TQueueAt = { now: () => AT, signal: new AbortController().signal, startsRoundsUntil: new Date(AT.getTime() + 60_000) };
/** Ticks until a tick completes no invalidation, and returns how many each tick completed. A child at a more unrestricted level than its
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
const unitOf = (verb: TWriteVerb, label: string, id: string, ran?: string) => ({
	verb,
	version: undefined,
	record: { label, id },
	parts:
		ran === undefined
			? []
			: [
					{
						label,
						id,
						fields: { accessLevel: Access.unrestricted },
						edges: [{ rel: LinkRelations.SEQ_PATH.rel, label: SEQ_PATH_LABEL, id: ran, target: EDGE_TARGET.reference, replaces: false }],
					},
				],
});
const record = (label: string, id: string, accessLevel: AccessLevel, edges: Record<string, unknown> = {}) => ({ [NODE_KEY.type]: label, id, accessLevel, ...edges });

/** Writes the invalidations a write of `id` of `label` joins the queue with, as the store's write would, where the write states that the step `ran` ran last. */
async function written(ports: TStalenessPorts, verb: TWriteVerb, label: string, id: string, ran?: string): Promise<number> {
	const nodes = await invalidationOfWrite(ports, unitOf(verb, label, id, ran));
	for (const node of nodes) await runEngineWrite(() => ports.store.writeMany([{ verb: WRITE_VERB.create, node }]));
	return nodes.length;
}

/** The units `store` writes from now on, collected as its writes would join the queue. */
function writesOf(store: TStalenessPorts["store"]): TUnitWrite[] {
	const wrote: TUnitWrite[] = [];
	const writeMany = store.writeMany.bind(store);
	store.writeMany = (units) => {
		wrote.push(...units);
		return writeMany(units);
	};
	return wrote;
}

/** Writes the root invalidation of each unit of `wrote` as the store's write would, and empties it. */
async function joined(ports: TStalenessPorts, wrote: TUnitWrite[]): Promise<void> {
	for (const { verb, node } of wrote.splice(0)) await written(ports, verb, String(node[NODE_KEY.type]), String(node.id));
}

describe("the staleness engine", () => {
	it("doesn't queue a write that nothing depends on or subscribes to, nor a create, which has no dependents yet", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.unrestricted));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(0);
		await store.merge(record(SUMMARY, "s1", Access.unrestricted, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.create, PAGE, "p1")).toBe(0);
	});

	it("flags each dependent stale transitively, once for one write through a cycle, each at the more restricted level", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.unrestricted));
		await store.merge(record(SUMMARY, "s1", Access.unrestricted, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		await store.merge(record(DIGEST, "d1", Access.confidential, { [LinkRelations.USED.rel]: referenceTo(SUMMARY, "s1") }));
		// A digest that used d1, which d1 doesn't use, and d1 using d2 closes a cycle the engine reaches once.
		await store.merge(record(DIGEST, "d2", Access.unrestricted, { [LinkRelations.USED.rel]: [referenceTo(DIGEST, "d1")] }));
		await store.merge(record(DIGEST, "d1", Access.confidential, { [LinkRelations.USED.rel]: [referenceTo(SUMMARY, "s1"), referenceTo(DIGEST, "d2")] }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		expect(await settled(ports)).toEqual([2, 2]);
		const of = async (label: string, id: string) => store.readRecord(InvalidationRecord, invalidationIdOf({ label, id }, AT.toISOString()), AccessQuery.all);
		expect(await of(PAGE, "p1")).toMatchObject({ depth: 0, accessLevel: Access.confidential, actionStatus: ACTION_STATUS.completed });
		expect(await of(SUMMARY, "s1")).toMatchObject({ depth: 1, accessLevel: Access.unrestricted, actionStatus: ACTION_STATUS.completed });
		expect(await of(DIGEST, "d1")).toMatchObject({ depth: 2, accessLevel: Access.confidential });
		expect(await of(DIGEST, "d2")).toMatchObject({ depth: 3, accessLevel: Access.confidential });
		const { total } = await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(total).toBe(4);
	});

	it("reads a record stale once a write of a record it depends on flags it, and current once it is written again, though nothing depends on it", async () => {
		const { store, ports, later } = engine();
		await store.merge(record(PAGE, "p1", Access.unrestricted));
		await store.merge(record(SUMMARY, "s1", Access.unrestricted, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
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
		await store.merge(record(PAGE, "p1", Access.unrestricted));
		await store.merge(record(SUMMARY, "s1", Access.unrestricted, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await settled(ports);
		const isStale = (id: string) => inTestStep("0.1", () => stepper.steps.isStale.action({ record: { persistedAs: SUMMARY, id } }));
		expect(await isStale("s1")).toMatchObject({ ok: true, products: { invalidatedType: SUMMARY, invalidatedId: "s1", depth: 1 } });
		expect(await isStale("s2")).toMatchObject({ ok: false });
	});

	it("leaves a record that no invalidation a reader at unrestricted or disclosed reads states stale unknown to that reader, alike where a confidential source made it stale and where it has no source", async () => {
		const { store, ports } = engine();
		const world = getDefaultWorld();
		const stepper = new StalenessStepper();
		await setStepperWorldsAndDomains([stepper], world);
		registerDomains(world, [DOMAINS]);
		world.shared.getStore = () => store;
		holdStalenessStore(world, { store, readingKeys: async (within) => ({ value: await within(), readKeys: [] }) });
		await store.merge(record(PAGE, "hidden", Access.confidential));
		await store.merge(record(SUMMARY, "derived", Access.unrestricted, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "hidden") }));
		await store.merge(record(SUMMARY, "alone", Access.unrestricted));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "hidden")).toBe(1);
		await settled(ports);
		const isStale = createStepHandler(constructorName(stepper), "isStale", stepper.steps.isStale);
		const staleTo = (level: Visibility, id: string) => {
			const line = new Resolver([stepper], []).parsedStep(`${JSON.stringify({ persistedAs: SUMMARY, id })} is stale`, undefined, [0]);
			return runInCall(readerAt(level), () => inTestStep("0.1", () => isStale(line, world)));
		};
		expect([verdictOf(await staleTo(Access.confidential, "derived")), verdictOf(await staleTo(Access.confidential, "alone"))]).toEqual([VERDICT.proved, VERDICT.refuted]);
		const toPublic = await staleTo(Access.unrestricted, "derived");
		expect(toPublic).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.exceeds, stated: Access.confidential, held: levelsWithin(Access.unrestricted).join(", ") } });
		expect(verdictOf(toPublic)).toBe(VERDICT.unknown);
		expect(toPublic, "a record without a source reads the same").toEqual(await staleTo(Access.unrestricted, "alone"));
		expect(await staleTo(Access.unrestricted, "absent"), "a record that isn't held").toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
	});

	it("refuses a watch whose call writes at a level it doesn't read at, which its evaluation would read at, with the read action the caller lacks", async () => {
		const { store } = engine();
		const world = getDefaultWorld();
		const stepper = new StalenessStepper();
		const steppers = [stepper, new Haibun()];
		await setStepperWorldsAndDomains(steppers, world);
		holdStalenessStore(world, { store, readingKeys: async (within) => ({ value: await within(), readKeys: [] }) });
		const statement = [new Resolver(steppers, []).parsedStep("show steps", undefined, [0])];
		const action = readAction(Access.confidential);
		const principal = "did:key:zWriter";
		for (const caller of [
			callerAt({ held: [readAction(Access.unrestricted), writeAction(Access.confidential)], principal }),
			callerAt({ held: [action, writeAction(Access.confidential)], principal, records: [{ label: NOTE_LABEL, id: "a-note" }] }),
		]) {
			const watched = runInCall(caller, () => runWritingAt(Access.confidential, () => inTestStep("0.1", () => stepper.steps.watch.action({ name: "above", statement }))));
			await expect(watched).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.lacksAction, action }, remedy: requestRemedy(action) });
		}
	});

	it("fails an invalidation whose dependents pass the fan-out bound with the bound as its cause and the remedy that opens the written record, and flags none", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.unrestricted));
		for (let at = 0; at <= INVALIDATION_FANOUT; at++)
			await store.merge(record(SUMMARY, `s${at}`, Access.unrestricted, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await stalenessTick(ports, at);
		const refused = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.dependents, stated: String(INVALIDATION_FANOUT + 1), held: String(INVALIDATION_FANOUT) };
		const remedy = individualRemedy({ persistedAs: PAGE, id: "p1" });
		expect(await store.readRecord(InvalidationRecord, invalidationIdOf({ label: PAGE, id: "p1" }, AT.toISOString()), AccessQuery.all)).toMatchObject({
			actionStatus: ACTION_STATUS.failed,
			refused,
			remedy,
			error: refusalSaid(refused, remedy),
		});
		expect((await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all })).total).toBe(1);
	});

	it("evaluates a new standing query, and again after a write it read at a level that reads the write, and not after a confidential write", async () => {
		const PAGES = waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted);
		const verdicts = new Map<string, TVerdict>([[PAGES, VERDICT.refuted]]);
		const { store, ports, evaluated } = engine(verdicts);
		const query = {
			id: PAGES,
			name: WAYPOINT_QUERY,
			statement: PAGES_READ,
			actionStatus: ACTION_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			generatedAtTime: AT.toISOString(),
		};
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...query, accessLevel: Access.unrestricted }));
		await stalenessTick(ports, at);
		expect(await store.readRecord(StandingQueryRecord, PAGES, AccessQuery.all)).toMatchObject({
			verdict: VERDICT.refuted,
			readKeys: [PAGE, SHOWN],
			actionStatus: ACTION_STATUS.completed,
		});
		const held = await recordOf(store, STANDING_QUERY_LABEL, PAGES, AccessQuery.all);
		expect(held?.[STANDING_QUERY_EDGE.evaluatedBy], "the standing query links the step record of its evaluation").toEqual([referenceTo(SEQ_PATH_LABEL, evaluationStep(1))]);
		const testCase = await recordOf(store, EARL_LABEL.testCase, waypointTestCase(query.name).id, AccessQuery.all);
		expect(testCase?.[EARL_ASSERTION_EDGE.used], "the waypoint's test case, which every level shares, states no record read").toBeUndefined();
		const asserted = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(asserted.total, "the evaluation asserts the waypoint's test case").toBe(1);
		expect(asserted.vertices[0]?.[EARL_ASSERTION_EDGE.used], "the assertion uses each record the evaluation read").toEqual([{ [NODE_KEY.id]: SHOWN }]);

		await store.merge(record(PAGE, "hidden", Access.confidential));
		expect(await written(ports, WRITE_VERB.create, PAGE, "hidden")).toBe(1);
		await stalenessTick(ports, at);
		expect(evaluated).toEqual([PAGES]);

		verdicts.set(PAGES, VERDICT.proved);
		await store.merge(record(PAGE, "shown", Access.unrestricted));
		expect(await written(ports, WRITE_VERB.create, PAGE, "shown")).toBe(1);
		await stalenessTick(ports, at);
		expect(evaluated).toEqual([PAGES, PAGES]);
		expect(await store.readRecord(StandingQueryRecord, PAGES, AccessQuery.all)).toMatchObject({ verdict: VERDICT.proved });
	});

	it("asserts each standing query against its own test case, a waypoint's where a declared rule states its statement, and refuses one no rule states", async () => {
		const [WAYPOINT, WATCHED, FORGED] = [
			waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted),
			standingQueryIdOf(WAYPOINT_QUERY, Access.unrestricted, "did:key:subscriber"),
			waypointQueryIdOf(OTHER_OUTCOME, Access.unrestricted),
		];
		const verdicts = new Map<string, TVerdict>([WAYPOINT, WATCHED, FORGED].map((id) => [id, VERDICT.proved]));
		const { store, ports, evaluated } = engine(verdicts);
		const due = {
			statement: PAGES_READ,
			actionStatus: ACTION_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			generatedAtTime: AT.toISOString(),
			accessLevel: Access.unrestricted,
		};
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: WAYPOINT, name: WAYPOINT_QUERY }));
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: WATCHED, name: WAYPOINT_QUERY, sourcePath: "suite/features/pages.feature" }));
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: FORGED, name: OTHER_OUTCOME }));
		const forgedPorts: TStalenessPorts = { ...ports, declaredStatements: (outcome) => (outcome === OTHER_OUTCOME ? [OTHER_READ] : ports.declaredStatements(outcome)) };
		await stalenessTick(forgedPorts, at);
		expect(evaluated, "the forged query isn't evaluated").toEqual(expect.arrayContaining([WAYPOINT, WATCHED]));
		expect(evaluated).not.toContain(FORGED);
		const asserted = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all });
		const testOf = (query: string) =>
			asserted.vertices.filter((one) => JSON.stringify(one[EARL_ASSERTION_EDGE.subject]).includes(query)).map((one) => referencedNames(one[EARL_ASSERTION_EDGE.test])[0]?.id);
		expect(asserted.total, "the waypoint's evaluation and the watched query's each assert once").toBe(2);
		expect(testOf(WAYPOINT), "the waypoint's query asserts the waypoint's test case").toEqual([waypointTestCase(WAYPOINT_QUERY).id]);
		expect(testOf(WATCHED), "a watched query of the same name asserts its own test case, which its id names").toEqual([watchedTestCase(WATCHED).id]);
		expect(
			await recordOf(store, EARL_LABEL.testCase, watchedTestCase(WATCHED).id, AccessQuery.all),
			"whose name is the name it is watched as, with the path of the file that watches it",
		).toMatchObject({ name: WAYPOINT_QUERY, sourcePath: "suite/features/pages.feature" });
		expect(
			(await recordOf(store, EARL_LABEL.testCase, waypointTestCase(WAYPOINT_QUERY).id, AccessQuery.all))?.sourcePath,
			"a query that states no source's path asserts a test that states none",
		).toBeUndefined();
		expect(await store.readRecord(StandingQueryRecord, FORGED, AccessQuery.all), "the forged query is refused with the declared statement").toMatchObject({
			actionStatus: ACTION_STATUS.failed,
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "statement", expected: OTHER_READ.line, stated: PAGES_READ.line },
			remedy: individualRemedy({ persistedAs: STANDING_QUERY_LABEL, id: FORGED }),
		});
	});

	it("makes a standing query due again by another writer's assertion it read, not by the records its own evaluation wrote, and writes no assertion again where its evaluation is unchanged", async () => {
		const { store, ports, evaluated } = engine(new Map([[waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted), VERDICT.proved]]));
		const wrote = writesOf(store);
		const readsAssertions: TStalenessPorts = {
			...ports,
			evaluate: async (query) => ({ ...(await ports.evaluate(query)), readKeys: [EARL_LABEL.assertion, EARL_LABEL.testCase, STORE_WIDE] }),
		};
		await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(WAYPOINT_QUERY, PAGES_READ, Access.unrestricted, AT)]));
		await stalenessTick(readsAssertions, at);
		expect(evaluated).toHaveLength(1);
		const labels = new Set(wrote.map(({ node }) => node[NODE_KEY.type]));
		expect([...labels], "the engine wrote the query's registration, its evaluation's fields and its assertion").toEqual(
			expect.arrayContaining([STANDING_QUERY_LABEL, EARL_LABEL.assertion, EARL_LABEL.testCase, EARL_LABEL.testSubject]),
		);
		await joined(ports, wrote);
		await stalenessTick(readsAssertions, at);
		expect(evaluated, "its own assertion doesn't make it due again").toHaveLength(1);
		const other = waypointAssertions(
			STANDING_QUERY_ASSERTOR,
			{ id: "another subject" },
			{ step: evaluationStep(9), outcome: OTHER_OUTCOME, verdict: VERDICT.proved, info: "read", used: [], accessLevel: Access.unrestricted, testCaseLevel: Access.unrestricted },
		);
		await runAsInstance(() => writeEarlAssertions(store, other, AT.toISOString()));
		await joined(ports, wrote);
		await stalenessTick(readsAssertions, at);
		expect(evaluated, "another writer's assertion that it read makes it due again").toHaveLength(2);
		const asserted = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(asserted.total, "its unchanged evaluation writes no assertion again").toBe(2);
	});

	it("states the same keys for an evaluation that reads its own earlier assertions, and writes no assertion for it again", async () => {
		const { store, ports, evaluated } = engine(new Map([[waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted), VERDICT.proved]]));
		const wrote = writesOf(store);
		const [test, subject] = [waypointTestCase(WAYPOINT_QUERY).id, curieOf({ label: STANDING_QUERY_LABEL, id: waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted) })];
		const readsOwn: TStalenessPorts = {
			...ports,
			evaluate: async (query) => {
				const own = (await assertionsOfTests(store, [test], [holdsOneOf(EARL_ASSERTION_EDGE.subject, [subject])])).get(test) ?? [];
				const read = own.map(({ assertion }) => curieOf({ label: EARL_LABEL.assertion, id: assertion }));
				return { ...(await ports.evaluate(query)), readKeys: [EARL_LABEL.assertion, ...read] };
			},
		};
		await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(WAYPOINT_QUERY, PAGES_READ, Access.unrestricted, AT)]));
		await stalenessTick(readsOwn, at);
		await joined(ports, wrote);
		const other = waypointAssertions(
			STANDING_QUERY_ASSERTOR,
			{ id: "another subject" },
			{ step: evaluationStep(9), outcome: OTHER_OUTCOME, verdict: VERDICT.proved, info: "read", used: [], accessLevel: Access.unrestricted, testCaseLevel: Access.unrestricted },
		);
		await runAsInstance(() => writeEarlAssertions(store, other, AT.toISOString()));
		await joined(ports, wrote);
		await stalenessTick(readsOwn, at);
		expect(evaluated, "another writer's assertion makes it due again").toHaveLength(2);
		const asserted = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(asserted.total, "the evaluation that read its own assertion states the keys the first stated, so it asserts nothing again").toBe(2);
	});

	it("settles two standing queries that read each other's assertions", async () => {
		const [PAGES, SUMMARIES] = [waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted), waypointQueryIdOf(OTHER_OUTCOME, Access.unrestricted)];
		const { store, ports, evaluated } = engine(new Map([PAGES, SUMMARIES].map((id) => [id, VERDICT.proved])));
		const wrote = writesOf(store);
		const eachOther: TStalenessPorts = {
			...ports,
			declaredStatements: (outcome) => (outcome === OTHER_OUTCOME ? [OTHER_READ] : ports.declaredStatements(outcome)),
			evaluate: async (query) => ({ ...(await ports.evaluate(query)), readKeys: [EARL_LABEL.assertion] }),
		};
		await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(WAYPOINT_QUERY, PAGES_READ, Access.unrestricted, AT)]));
		await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(OTHER_OUTCOME, OTHER_READ, Access.unrestricted, AT)]));
		const counts: number[] = [];
		for (let ticks = 0; ticks < INVALIDATION_DEPTH; ticks++) {
			const before = evaluated.length;
			await stalenessTick(eachOther, at);
			await joined(ports, wrote);
			counts.push(evaluated.length - before);
			if (evaluated.length === before) break;
		}
		expect(counts.at(-1), "a tick evaluates nothing once both evaluations are unchanged").toBe(0);
		expect(evaluated.length, "each query is evaluated once, and once more for the other's first assertion").toBe(4);
	});

	it("evaluates and asserts four waypoints registered in sequence within one tick, though writes keep its invalidation queue due", async () => {
		const { store, ports } = engine();
		const outcomes = ["first", "second", "third", "fourth"].map((n) => `the ${n} waypoint holds`);
		let clock = AT.getTime();
		// Each read of the clock moves it 10ms later, so the tick's rounds end while invalidations are still due.
		const now = () => new Date((clock += 10));
		const flooded: TStalenessPorts = {
			...ports,
			now,
			declaredStatements: (outcome) => (outcomes.includes(outcome) ? [PAGES_READ] : []),
			evaluate: () => Promise.resolve({ verdict: VERDICT.proved, readKeys: [PAGE], step: evaluationStep(1) }),
		};
		for (const outcome of outcomes) await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(outcome, PAGES_READ, Access.unrestricted, AT)]));
		const notes = Array.from({ length: 500 }, (_, n) => ({ verb: WRITE_VERB.create, node: rootInvalidation({ label: PAGE, id: `observed-${n}` }, AT, Access.confidential) }));
		await runEngineWrite(() => writeAll(store, notes));
		const tick = await stalenessTick(flooded, { now, signal: new AbortController().signal, startsRoundsUntil: new Date(AT.getTime() + 2_000) });
		expect(
			Object.values(tick.invalidations).reduce((sum, { attempted }) => sum + attempted, 0),
			"invalidations are still due",
		).toBeLessThan(notes.length);
		const queries = (await store.readRecords({ label: STANDING_QUERY_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices;
		expect(queries.map(({ name, verdict }) => ({ name, verdict }))).toEqual(expect.arrayContaining(outcomes.map((name) => ({ name, verdict: VERDICT.proved }))));
		const asserted = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all });
		expect(asserted.total, "each waypoint's assertion").toBe(outcomes.length);
	});

	it("keeps each waypoint's proved verdict and assertion where a second tick and a registration's merge run while an evaluation runs", async () => {
		const { store, ports } = engine();
		const outcomes = ["first", "second", "third", "fourth"].map((n) => `the ${n} waypoint holds`);
		const tickAt = (): TQueueAt => ({ ...at, now: ports.now, startsRoundsUntil: new Date(ports.now().getTime() + 60_000) });
		const overlapping: Promise<unknown>[] = [];
		const interleaved: TStalenessPorts = {
			...ports,
			declaredStatements: (outcome) => (outcomes.includes(outcome) ? [PAGES_READ] : []),
			evaluate: async (query) => {
				// The first evaluation starts a second tick and merges its query's registration again, and both run before it ends.
				if (overlapping.length === 0) {
					overlapping.push(stalenessTick(interleaved, tickAt()));
					overlapping.push(runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(query.name, PAGES_READ, Access.unrestricted, AT)])));
					await Promise.all(overlapping);
				}
				return { verdict: VERDICT.proved, readKeys: [PAGE], step: evaluationStep(1) };
			},
		};
		for (const outcome of outcomes) await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(outcome, PAGES_READ, Access.unrestricted, AT)]));
		const first = await stalenessTick(interleaved, tickAt());
		expect(first.standingQueries.unrestricted.superseded, "the registration's merge supersedes the outcome of the attempt it overlapped").toBe(1);
		await stalenessTick(interleaved, tickAt());
		const queries = (await store.readRecords({ label: STANDING_QUERY_LABEL, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices;
		expect(queries.map(({ name, verdict }) => ({ name, verdict }))).toEqual(expect.arrayContaining(outcomes.map((name) => ({ name, verdict: VERDICT.proved }))));
		const results = (await store.readRecords({ label: EARL_LABEL.testResult, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices;
		expect(
			results.map(({ outcome }) => outcome),
			"one passed result for each waypoint, each assertion's own",
		).toEqual(outcomes.map(() => EARL_OUTCOME.passed));
	});

	it("asserts one waypoint at two levels apart: an unrestricted reader reads the unrestricted assertion alone, and no record the confidential one read", async () => {
		const { store, ports } = engine();
		const [SECRET, OPEN] = [curieOf({ label: PAGE, id: "secret" }), curieOf({ label: PAGE, id: "open" })];
		const [PRIVATE, PUBLIC] = [waypointQueryIdOf(WAYPOINT_QUERY, Access.confidential), waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted)];
		const readOf = new Map([
			[PRIVATE, SECRET],
			[PUBLIC, OPEN],
		]);
		const levelled: TStalenessPorts = {
			...ports,
			atLevel: (level, work) => runInCall(readerAt(visibilityOf(level)), work),
			evaluate: (query) => Promise.resolve({ verdict: VERDICT.proved, readKeys: [PAGE, readOf.get(query.id) ?? ""], step: evaluationStep(query.id === PRIVATE ? 1 : 2) }),
		};
		const due = {
			name: WAYPOINT_QUERY,
			statement: PAGES_READ,
			actionStatus: ACTION_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			generatedAtTime: AT.toISOString(),
		};
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: PRIVATE, accessLevel: Access.confidential }));
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...due, id: PUBLIC, accessLevel: Access.unrestricted }));
		await stalenessTick(levelled, at);
		const publicly = await runInCall(readerAt(Access.unrestricted), async () => ({
			assertions: (await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices,
			testCases: (await store.readRecords({ label: EARL_LABEL.testCase, bound: pageBound(10), accessLevel: AccessQuery.all })).vertices,
		}));
		expect(
			publicly.assertions.map((assertion) => assertion[EARL_ASSERTION_EDGE.used]),
			"the unrestricted assertion alone, with what the unrestricted query read",
		).toEqual([[{ [NODE_KEY.id]: OPEN }]]);
		expect(JSON.stringify(publicly), "no record the confidential query read").not.toContain("secret");
		expect(
			publicly.testCases.map(({ id, name }) => ({ id, name })),
			"the test case states the waypoint's outcome alone",
		).toEqual([{ id: waypointTestCase(WAYPOINT_QUERY).id, name: WAYPOINT_QUERY }]);
		const privately = await runInCall(readerAt(Access.confidential), () => store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: AccessQuery.all }));
		expect(privately.total, "a confidential reader reads both assertions").toBe(2);
	});

	it("states no key of a record that a reader at the query's level doesn't read, and keeps the key of its type, which makes the query due on its write", async () => {
		const { store, ports } = engine();
		const keyOf = (id: string) => curieOf({ label: PAGE, id });
		const [OPEN, SECRET, UNHELD] = [keyOf("open"), keyOf("secret"), keyOf("unheld")];
		await store.merge(record(PAGE, "open", Access.unrestricted));
		await store.merge(record(PAGE, "secret", Access.confidential));
		const levelled: TStalenessPorts = {
			...ports,
			atLevel: (level, work) => runInCall(readerAt(visibilityOf(level)), work),
			asInstance: runReadingAsTheInstance,
			evaluate: () => Promise.resolve({ verdict: VERDICT.proved, readKeys: [PAGE, OPEN, SECRET, UNHELD], step: evaluationStep(1) }),
		};
		const levels = [Access.unrestricted, Access.confidential];
		await runEngineWrite(() =>
			mergeAll(
				store,
				levels.map((level) => registeredWaypointQuery(WAYPOINT_QUERY, PAGES_READ, level, AT)),
			),
		);
		await stalenessTick(levelled, at);
		const [publicly, privately] = await Promise.all(levels.map((level) => store.readRecord(StandingQueryRecord, waypointQueryIdOf(WAYPOINT_QUERY, level), AccessQuery.all)));
		expect(publicly?.readKeys).toEqual([PAGE, OPEN, UNHELD]);
		expect(privately?.readKeys, "a query at confidential").toEqual([PAGE, OPEN, SECRET, UNHELD]);
		const { vertices } = await store.readRecords({ label: EARL_LABEL.assertion, bound: pageBound(10), accessLevel: Access.unrestricted });
		expect(vertices.map((assertion) => referencedNames(assertion[EARL_ASSERTION_EDGE.used]).map(curieOf))).toEqual([[OPEN, UNHELD]]);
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
					accessLevel: Access.unrestricted,
					body,
					...(replyTo === undefined ? {} : { [LinkRelations.NARRATE.rel]: referenceTo(NOTE_LABEL, replyTo) }),
				}),
			);
		const root = await cell("0.1", "the question");
		const branch = await cell("0.2", "one answer", root);
		const sibling = await cell("0.3", "another answer", root);
		const later = await cell("0.4", "a step after the answer", branch);
		const read = await store.versionOf({ label: NOTE_LABEL, id: branch });
		await inTestStep("0.2", () => store.update({ accessLevel: Access.unrestricted, [NODE_KEY.type]: NOTE_LABEL, id: branch, body: "the answer, edited" }, read));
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
	function thread(levels?: TStoreLevels) {
		const held = engine(new Map(), [noteDomainDefinition, bodyDomainDefinition, seqPathDomainDefinition, ...INVALIDATION_DOMAINS], levels);
		let steps = 0;
		const note = (body: string, fields: Record<string, unknown> = {}, replyTo?: string) =>
			inTestStep(`0.${++steps}`, () =>
				held.store.create({
					[NODE_KEY.type]: NOTE_LABEL,
					author: "did:example:reader",
					generatedAtTime: AT.toISOString(),
					accessLevel: Access.unrestricted,
					body,
					...fields,
					...(replyTo === undefined ? {} : { [LinkRelations.NARRATE.rel]: referenceTo(NOTE_LABEL, replyTo) }),
				}),
			);
		/** Edits the cell `id`, as a person edits an earlier cell of a thread, and joins the write's invalidation to the queue. */
		const edit = async (id: string, body: string) => {
			const read = await held.store.versionOf({ label: NOTE_LABEL, id });
			await inTestStep(`0.${++steps}`, () => held.store.update({ accessLevel: Access.unrestricted, [NODE_KEY.type]: NOTE_LABEL, id, body }, read));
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
		expect(await store.readRecord(NoteRecord, cell, AccessQuery.all), "the cell states the record of the step that ran").toMatchObject({ seqPath: "1790000000000-1.0.1" });
		expect(await invalidationOf(cell)).toMatchObject({ actionStatus: ACTION_STATUS.completed });
		expect(await stale(answer), "a model's turn stays flagged for its control").toMatchObject({ depth: 1 });
		expect(await invalidationOf(answer)).toMatchObject({ actionStatus: ACTION_STATUS.completed });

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
		expect(await invalidationOf(refusedCell)).toMatchObject({ actionStatus: ACTION_STATUS.failed, refused, remedy, error: refusalSaid(refused, remedy) });
		expect(await stale(refusedCell), "the refused cell stays flagged").toMatchObject({ depth: 1 });
		const seqPaths = await Promise.all(cells.map(async (cell) => (await store.readRecord(NoteRecord, cell, AccessQuery.all))?.seqPath));
		expect(
			seqPaths.filter((seqPath) => seqPath !== undefined),
			"each dispatched cell is written again",
		).toHaveLength(REDISPATCH_BOUND);
	});

	/** The second at which the periods the tests' steps compared end. */
	const ENDS = new Date(AT.getTime() + 1_000).toISOString();

	it("flags a step cell stale once the period its step compared ends, with no write, and dispatches it again, and a cell that ran again since isn't flagged", async () => {
		const { store, ports, redispatched, later, note, stale } = thread();
		const [pending, passed] = ["1790000000000-1.0.7", "1790000000000-1.0.8"];
		await writeStepRecord(store, pending, AT.getTime(), { [SEQ_PATH_FIELD.validUntil]: ENDS });
		await writeStepRecord(store, passed, AT.getTime());
		const shown = await note(CELL_READ.line, { statement: CELL_READ, seqPath: pending });
		const again = await note(`${CELL_READ.line} again`, { statement: CELL_READ, seqPath: passed });
		const wrote = await note("a note the step wrote", { seqPath: pending });
		for (const cell of [shown, again, wrote]) expect(await written(ports, WRITE_VERB.create, NOTE_LABEL, cell, cell === again ? passed : pending)).toBe(cell === again ? 0 : 1);
		expect(await settled(ports), "the period hasn't ended").toEqual([]);
		later();
		expect(await settled(ports), "a verdict holds until the end, and not only before it").toEqual([]);
		later();
		await settled(ports);
		expect(redispatched).toEqual([shown]);
		expect(await stale(wrote)).toBeUndefined();
		expect(await stale(shown), "the cell's own write states it current, which this store's write doesn't queue").toMatchObject({
			depth: 1,
			atTime: new Date(Date.parse(ENDS) + 1).toISOString(),
		});
	});

	it("dispatches a step cell again once the period ends where its step's record leaves the end out, since a more confidential step it is judged by read the time", async () => {
		const { store, ports, redispatched, later, note } = thread();
		const [shown, judged, compared] = ["1790000000000-1.0.7", "1790000000000-1.0.7.1", "1790000000000-1.0.7.1.1"];
		const judgedBy = (id: string) => ({ accessLevel: Access.unrestricted, [SEQ_PATH_EDGE.premises]: [referenceTo(SEQ_PATH_LABEL, id)] });
		await writeStepRecord(store, shown, AT.getTime(), judgedBy(judged));
		await writeStepRecord(store, judged, AT.getTime(), judgedBy(compared));
		await writeStepRecord(store, compared, AT.getTime(), { accessLevel: Access.confidential, [SEQ_PATH_FIELD.validUntil]: ENDS });
		const cell = await note(CELL_READ.line, { statement: CELL_READ, seqPath: shown });
		expect(await written(ports, WRITE_VERB.create, NOTE_LABEL, cell, shown)).toBe(1);
		later();
		expect(await settled(ports), "the period hasn't ended").toEqual([]);
		later();
		await settled(ports);
		expect(redispatched).toEqual([cell]);
	});

	it.each([
		["a step the writer doesn't read", Access.confidential],
		["a step whose record leaves out an end that a step beneath it, which the writer doesn't read, states", Access.unrestricted],
	])("states no end to a writer whose cell names %s, as for a step that doesn't exist", async (_name, namedAt) => {
		const { store, ports: engines, note } = thread({ ...OPEN_TEST_LEVELS, bound: accessBound, writeBound });
		const ports = { ...engines, asInstance: runReadingAsTheInstance };
		const [named, beneath, absent] = ["1790000000000-1.0.7", "1790000000000-1.0.7.1", "1790000000000-1.0.9"];
		const ends = { accessLevel: Access.confidential, [SEQ_PATH_FIELD.validUntil]: ENDS };
		await writeStepRecord(store, named, AT.getTime(), namedAt === Access.confidential ? ends : { accessLevel: namedAt });
		await writeStepRecord(store, beneath, AT.getTime(), ends);
		const cell = await note(CELL_READ.line, { statement: CELL_READ, seqPath: named });
		const queued = (held: string[], step: string) =>
			runInCall(callerAt({ held, principal: "did:key:zWriter" }), () => invalidationOfWrite(ports, unitOf(WRITE_VERB.create, NOTE_LABEL, cell, step)));
		for (const step of [named, absent]) expect(await queued([readAction(Access.unrestricted)], step), step).toEqual([]);
		expect(await queued([writeAction(Access.unrestricted)], named), "a writer that reads no record").toEqual([]);
		expect(await queued([readAction(Access.confidential)], named), "a writer that reads the end").toHaveLength(1);
	});

	it("reads the earliest end beneath a step in one read of one record, however many steps its proof has, and nothing beneath a step whose record leaves nothing out", async () => {
		const { store, ports, note } = thread();
		const [shown, neighbour, own] = ["1790000000000-1.0.7", "1790000000000-1.0.70", "1790000000000-1.0.8"];
		const [earlier, later] = [500, 900].map((after) => new Date(AT.getTime() + after).toISOString());
		const parts = Array.from({ length: 40 }, (_, at) => `${shown}.${at}`);
		await writeStepRecord(store, shown, AT.getTime(), { accessLevel: Access.unrestricted, [SEQ_PATH_EDGE.premises]: parts.map((id) => referenceTo(SEQ_PATH_LABEL, id)) });
		for (const id of parts) await writeStepRecord(store, id, AT.getTime(), { accessLevel: Access.unrestricted });
		for (const [id, end] of [
			[`${shown}.3.1`, ENDS],
			[`${shown}.4.1`, later],
			[`${neighbour}.1`, earlier],
		])
			await writeStepRecord(store, String(id), AT.getTime(), { [SEQ_PATH_FIELD.validUntil]: end });
		await writeStepRecord(store, own, AT.getTime());
		const read = vi.spyOn(store, "readRecords");
		const stepsRead = async (step: string) => {
			const cell = await note(CELL_READ.line, { statement: CELL_READ, seqPath: step });
			read.mockClear();
			await written(ports, WRITE_VERB.create, NOTE_LABEL, cell, step);
			const pages = await Promise.all(read.mock.settledResults.map(({ value }) => value as Awaited<ReturnType<typeof store.readRecords>>));
			return read.mock.calls.flatMap(([query], at) => (query.label === SEQ_PATH_LABEL ? [itemAt(pages, at).vertices.map(({ id }) => id)] : []));
		};
		expect(await stepsRead(shown)).toEqual([[shown], [`${shown}.4.1`]]);
		expect(await stepsRead(own)).toEqual([[own]]);
	});

	it("evaluates a standing query again once the period its statement compared ends, with no write", async () => {
		const PAGES = waypointQueryIdOf(WAYPOINT_QUERY, Access.unrestricted);
		const verdicts = new Map<string, TVerdict>([[PAGES, VERDICT.unknown]]);
		const { store, ports, evaluated, later } = engine(verdicts);
		await writeStepRecord(store, evaluationStep(1), AT.getTime(), { [SEQ_PATH_FIELD.validUntil]: ENDS });
		await runEngineWrite(() => store.merge(registeredWaypointQuery(WAYPOINT_QUERY, PAGES_READ, Access.unrestricted, AT)));
		await settled(ports);
		expect(evaluated).toEqual([PAGES]);
		later();
		await settled(ports);
		expect(evaluated, "a verdict holds until the end, and not only before it").toEqual([PAGES]);
		verdicts.set(PAGES, VERDICT.proved);
		later();
		await settled(ports);
		expect(evaluated).toEqual([PAGES, PAGES]);
		expect(await store.readRecord(StandingQueryRecord, PAGES, AccessQuery.all)).toMatchObject({ verdict: VERDICT.proved, actionStatus: ACTION_STATUS.completed });
	});

	describe("of a record derived from a collection", () => {
		const TAGGER = "did:example:reader";
		const [COLLECTION, GROUP] = ["trip", "flights"];
		const taggingOf = (note: string, concept: string) => ({
			[NODE_KEY.type]: TAGGING_LABEL,
			motivatedBy: OA_TAGGING,
			generatedAtTime: AT.toISOString(),
			accessLevel: Access.unrestricted,
			[LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, note),
			[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, concept),
			[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo("Principal", TAGGER),
		});
		/** A collection with a group that holds one tagged note, a summary derived from both, and a note that used the collection's own record alone. */
		async function collected() {
			const { store, ports, later } = engine(new Map(), [noteDomainDefinition, bodyDomainDefinition, conceptDomainDefinition, taggingDomainDefinition, ...INVALIDATION_DOMAINS]);
			const note = (body: string, edges: Record<string, unknown> = {}) =>
				store.create({ [NODE_KEY.type]: NOTE_LABEL, author: TAGGER, generatedAtTime: AT.toISOString(), accessLevel: Access.unrestricted, body, ...edges });
			const concept = (id: string, broader: Record<string, unknown> = {}) =>
				store.create({ [NODE_KEY.type]: CONCEPT_LABEL, id, prefLabel: id, generatedAtTime: AT.toISOString(), accessLevel: Access.unrestricted, ...broader });
			return await inTestStep("0.1", async () => {
				await concept(COLLECTION);
				await concept(GROUP, { [LinkRelations.BROADER.rel]: referenceTo(CONCEPT_LABEL, COLLECTION) });
				const held = await note("a booked flight");
				const summary = await note("the summary", { [LinkRelations.WAS_DERIVED_FROM.rel]: [COLLECTION, GROUP].map((id) => referenceTo(CONCEPT_LABEL, id)) });
				await note("a question about the collection", { [LinkRelations.USED.rel]: referenceTo(CONCEPT_LABEL, COLLECTION) });
				const tagging = await runInCall(callerAt({ held: [EVERY_ACTION], principal: TAGGER }), () => store.create(taggingOf(held, GROUP)));
				return { store, ports, held, summary, tagging, later };
			});
		}
		const edge = (rel: string, label: string, id: string) => ({ rel, label, id, target: EDGE_TARGET.held, replaces: true });
		const unit = (verb: TWriteVerb, label: string, id: string, edges: ReturnType<typeof edge>[] = []) => ({
			verb,
			version: undefined,
			record: { label, id },
			parts: [{ label, id, fields: { accessLevel: Access.unrestricted }, edges }],
		});
		const named = (nodes: readonly TNode[]) => nodes.map(({ invalidatedType, invalidatedId, depth }) => [invalidatedType, invalidatedId, depth]);

		it("flags it for each way a record joins or leaves the collection, and no record that used the collection's own record alone", async () => {
			const { ports, summary, tagging } = await collected();
			const joins = unit(WRITE_VERB.create, TAGGING_LABEL, "t2", [edge(LinkRelations.HAS_BODY.rel, CONCEPT_LABEL, GROUP)]);
			const narrower = unit(WRITE_VERB.create, CONCEPT_LABEL, "hotels", [edge(LinkRelations.BROADER.rel, CONCEPT_LABEL, COLLECTION)]);
			const recalled = unit(WRITE_VERB.update, TAGGING_LABEL, tagging);
			const ways: [string, TRecordName, Promise<readonly TNode[]>][] = [
				["a tag", joins.record, invalidationOfWrite(ports, joins)],
				["a narrower concept", narrower.record, invalidationOfWrite(ports, narrower)],
				["a tag that a person recalls", recalled.record, invalidationOfWrite(ports, recalled)],
				["a tag that its maker removes", { label: TAGGING_LABEL, id: tagging }, invalidationOfRemoval(ports, { label: TAGGING_LABEL, id: tagging })],
			];
			for (const [way, { label, id }, nodes] of ways)
				expect(named(await nodes), way).toEqual([
					[label, id, 0],
					[NOTE_LABEL, summary, 1],
				]);
		});

		it("states each change since the record was written: what was added, changed and removed, with the record an annotation is about, until it is written again", async () => {
			const { store, ports, held, summary, tagging, later } = await collected();
			const wrote = async (nodes: readonly TNode[]) => {
				for (const node of nodes) await runEngineWrite(() => store.writeMany([{ verb: WRITE_VERB.create, node }]));
			};
			const read = async () => (await stalenessOfRecord(ports, { label: NOTE_LABEL, id: summary })) as Extract<TStaleness, { invalidation: unknown }>;
			expect(await read(), "before a change").toEqual({ invalidation: null });
			later();
			const added = await inTestStep("0.3", async () => {
				const note = await store.create({
					[NODE_KEY.type]: NOTE_LABEL,
					author: TAGGER,
					generatedAtTime: AT.toISOString(),
					accessLevel: Access.unrestricted,
					body: "a booked hotel",
				});
				const node = { ...taggingOf(note, COLLECTION), generatedAtTime: ports.now().toISOString() };
				return { note, tagging: await runInCall(callerAt({ held: [EVERY_ACTION], principal: TAGGER }), () => store.create(node)) };
			});
			await wrote(await invalidationOfWrite(ports, unit(WRITE_VERB.create, TAGGING_LABEL, added.tagging, [edge(LinkRelations.HAS_BODY.rel, CONCEPT_LABEL, COLLECTION)])));
			later();
			await wrote(await invalidationOfWrite(ports, unit(WRITE_VERB.merge, CONCEPT_LABEL, GROUP)));
			await settled(ports);
			later();
			await wrote(await invalidationOfRemoval(ports, { label: TAGGING_LABEL, id: tagging }));
			await runAsInstance(() => store.remove({ label: TAGGING_LABEL, id: tagging }));
			const at = (seconds: number) => new Date(AT.getTime() + seconds * 1_000).toISOString();
			const address = (persistedAs: string, id: string) => ({ persistedAs, id });
			expect((await read()).changes, `the collection holds ${held} no more`).toEqual([
				{ record: address(TAGGING_LABEL, tagging), change: RECORD_CHANGE.removed, atTime: at(3) },
				{ record: address(CONCEPT_LABEL, GROUP), change: RECORD_CHANGE.changed, atTime: at(2) },
				{ record: address(TAGGING_LABEL, added.tagging), about: address(NOTE_LABEL, added.note), change: RECORD_CHANGE.added, atTime: at(1) },
			]);
			later();
			await wrote(await invalidationOfWrite(ports, unit(WRITE_VERB.merge, NOTE_LABEL, summary)));
			expect(await read(), "once it is written again").toEqual({ invalidation: null });
		});

		it("flags what used a record that is removed, which no later read of the record would return", async () => {
			const { store, ports, held } = await collected();
			const reader = await inTestStep("0.2", () =>
				store.create({
					[NODE_KEY.type]: NOTE_LABEL,
					author: TAGGER,
					generatedAtTime: AT.toISOString(),
					accessLevel: Access.unrestricted,
					body: "it used the flight",
					[LinkRelations.USED.rel]: referenceTo(NOTE_LABEL, held),
				}),
			);
			expect(named(await invalidationOfRemoval(ports, { label: NOTE_LABEL, id: held }))).toEqual([
				[NOTE_LABEL, held, 0],
				[NOTE_LABEL, reader, 1],
			]);
			expect(await invalidationOfRemoval(ports, { label: NOTE_LABEL, id: reader }), "a record that nothing depends on").toEqual([]);
		});
	});

	it("flags a tagging stale when the concept it names as its body is edited", async () => {
		const { store, ports } = engine(new Map(), [noteDomainDefinition, bodyDomainDefinition, conceptDomainDefinition, taggingDomainDefinition, ...INVALIDATION_DOMAINS]);
		const TAGGER = "did:example:reader";
		const note = await inTestStep("0.1", async () => {
			await store.create({ [NODE_KEY.type]: CONCEPT_LABEL, id: "verified", prefLabel: "verified", generatedAtTime: AT.toISOString(), accessLevel: Access.unrestricted });
			return await store.create({ [NODE_KEY.type]: NOTE_LABEL, author: TAGGER, generatedAtTime: AT.toISOString(), accessLevel: Access.unrestricted, body: "the tagged note" });
		});
		const tagging = await runInCall(callerAt({ held: [EVERY_ACTION], principal: TAGGER }), () =>
			store.create({
				[NODE_KEY.type]: TAGGING_LABEL,
				motivatedBy: OA_TAGGING,
				generatedAtTime: AT.toISOString(),
				accessLevel: Access.unrestricted,
				[LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, note),
				[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, "verified"),
				[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo("Principal", TAGGER),
			}),
		);
		await store.merge({
			[NODE_KEY.type]: CONCEPT_LABEL,
			id: "verified",
			prefLabel: "verified by a second reader",
			generatedAtTime: AT.toISOString(),
			accessLevel: Access.unrestricted,
		});
		expect(await written(ports, WRITE_VERB.merge, CONCEPT_LABEL, "verified")).toBe(1);
		await settled(ports);
		expect(await store.readRecord(InvalidationRecord, invalidationIdOf({ label: TAGGING_LABEL, id: tagging }, AT.toISOString()), AccessQuery.all)).toMatchObject({
			depth: 1,
			accessLevel: Access.unrestricted,
		});
	});
});
