/**
 * A write of a record that others depend on joins the queue as an invalidation, a tick flags each dependent stale, transitively and once
 * for one write, and a write makes due and evaluates each standing query that read it at a level that reads it.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { QUEUED_STATUS } from "../domains/queue.js";
import { NODE_KEY, WRITE_VERB, referenceTo, type TWriteVerb } from "../domains/unit.js";
import {
	INVALIDATION_DOMAINS,
	INVALIDATION_FANOUT,
	INVALIDATION_LABEL,
	InvalidationRecord,
	StandingQueryRecord,
	STANDING_QUERY_LABEL,
	invalidationIdOf,
} from "../domains/invalidation.js";
import { invalidationOfWrite, staleInvalidation, stalenessTick, type TStalenessPorts } from "./staleness.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/typed-links.js";
import { refusalSaid } from "../../transport/domains/rpc-wire.js";
import type { TQueueAt } from "./queue.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import { Access, CONCEPT_LABEL, LinkRelations, NOTE_LABEL, PersistedVertexSchema, TAGGING_LABEL, noteDomainDefinition, type AccessLevel } from "../../domains/resources.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "../../domains/taxonomy-domains.js";
import { OA_TAGGING } from "../../domains/vocabularies.js";
import { callerAt, runInCall } from "../../domains/capability-context.js";
import { EVERY_ACTION } from "../../domains/actions.js";
import { EXPR } from "../../steps/domains/statement-ast.js";
import { pageBound } from "../../steps/domains/quad-types.js";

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
];

/** A store of `domains`, and the engine's ports over it, whose evaluation of a standing query returns `verdicts`' entry. */
function engine(verdicts: Map<string, TVerdict> = new Map(), domains: TDomainDefinition[] = DOMAINS) {
	const store = storeOfDomains(domains, OPEN_TEST_LEVELS);
	const evaluated: string[] = [];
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
			return Promise.resolve({ verdict, readKeys: [PAGE] });
		},
	};
	/** Moves the engine's clock a second later, as a later write's time is. */
	const later = () => {
		clock.now = new Date(clock.now.getTime() + 1_000);
	};
	return { store, ports, evaluated, later };
}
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
		const of = async (label: string, id: string) => store.readRecord(InvalidationRecord, invalidationIdOf({ label, id }, AT.toISOString()));
		expect(await of(PAGE, "p1")).toMatchObject({ depth: 0, accessLevel: Access.private, actionStatus: QUEUED_STATUS.completed });
		expect(await of(SUMMARY, "s1")).toMatchObject({ depth: 1, accessLevel: Access.public, actionStatus: QUEUED_STATUS.completed });
		expect(await of(DIGEST, "d1")).toMatchObject({ depth: 2, accessLevel: Access.private });
		expect(await of(DIGEST, "d2")).toMatchObject({ depth: 3, accessLevel: Access.private });
		const { total } = await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10) });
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

	it("fails an invalidation whose dependents pass the fan-out bound with the bound as its cause and the remedy that opens the written record, and flags none", async () => {
		const { store, ports } = engine();
		await store.merge(record(PAGE, "p1", Access.public));
		for (let at = 0; at <= INVALIDATION_FANOUT; at++)
			await store.merge(record(SUMMARY, `s${at}`, Access.public, { [LinkRelations.WAS_DERIVED_FROM.rel]: referenceTo(PAGE, "p1") }));
		expect(await written(ports, WRITE_VERB.merge, PAGE, "p1")).toBe(1);
		await stalenessTick(ports, at);
		const refused = { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.dependents, stated: String(INVALIDATION_FANOUT + 1), held: String(INVALIDATION_FANOUT) };
		const remedy = individualRemedy({ persistedAs: PAGE, id: "p1" });
		expect(await store.readRecord(InvalidationRecord, invalidationIdOf({ label: PAGE, id: "p1" }, AT.toISOString()))).toMatchObject({
			actionStatus: QUEUED_STATUS.failed,
			refused,
			remedy,
			error: refusalSaid(refused, remedy),
		});
		expect((await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10) })).total).toBe(1);
	});

	it("evaluates a new standing query, and again after a write it read at a level that reads the write, and not after a private write", async () => {
		const verdicts = new Map<string, TVerdict>([["pages", VERDICT.refuted]]);
		const { store, ports, evaluated } = engine(verdicts);
		const query = {
			id: "pages",
			name: "a page is held",
			statement: PAGES_READ,
			actionStatus: QUEUED_STATUS.potential,
			attempts: 0,
			scheduledTime: AT.toISOString(),
			generatedAtTime: AT.toISOString(),
		};
		await store.merge({ [NODE_KEY.type]: STANDING_QUERY_LABEL, ...query, accessLevel: Access.public });
		await stalenessTick(ports, at);
		expect(await store.readRecord(StandingQueryRecord, "pages")).toMatchObject({ verdict: VERDICT.refuted, readKeys: [PAGE], actionStatus: QUEUED_STATUS.completed });

		await store.merge(record(PAGE, "hidden", Access.private));
		expect(await written(ports, WRITE_VERB.create, PAGE, "hidden")).toBe(1);
		await stalenessTick(ports, at);
		expect(evaluated).toEqual(["pages"]);

		verdicts.set("pages", VERDICT.proved);
		await store.merge(record(PAGE, "shown", Access.public));
		expect(await written(ports, WRITE_VERB.create, PAGE, "shown")).toBe(1);
		await stalenessTick(ports, at);
		expect(evaluated).toEqual(["pages", "pages"]);
		expect(await store.readRecord(StandingQueryRecord, "pages")).toMatchObject({ verdict: VERDICT.proved });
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
		const { vertices } = await store.readRecords({ label: INVALIDATION_LABEL, bound: pageBound(10) });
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
		expect(await store.readRecord(InvalidationRecord, invalidationIdOf({ label: TAGGING_LABEL, id: tagging }, AT.toISOString()))).toMatchObject({
			depth: 1,
			accessLevel: Access.public,
		});
	});
});
