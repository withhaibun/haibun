/**
 * The specification of a window of time, which every store of records runs: a page, its count, a count by group and a graph's sample each hold the records
 * written within the window, by the time each was generated or by the time it is about, and those its callers accessed or read within it, where the store
 * records its accesses. A window compares instants, so its ends are stated in any offset. A read may also leave out the records that were recalled, whenever
 * they were written.
 */
import { MADE_HERE } from "../domains/record-identity.js";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, ACCESS_BROADEST_FIRST, AccessQuery, LinkRelations, PersistedVertexSchema, type TRegisteredDomain } from "../domains/resources.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { declareDomain } from "../domains/declared-at.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { GraphQuerySchema, pageBound } from "../steps/domains/quad-types.js";
import type { IQuadStore } from "../steps/ports.js";
import { reachingStatedRefusal } from "../records/derivations/read-records.js";
import { UNACCESSED_WINDOW } from "../records/derivations/time-window.js";
import { TIME_BASIS, WINDOW_BACKWARD, WINDOW_BY, type TTimeBasis, type TTimeWindow } from "../records/domains/time-window.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { WRITER_DEFINITIONS } from "./declared-types.js";

export const VISIT = "Visit";
const STARTED_ON = "startedOn";
const IN_REPLY_TO = LinkRelations.IN_REPLY_TO.rel;
const RECALLED = LinkRelations.INVALIDATED_AT_TIME.rel;
const VisitSchema = PersistedVertexSchema.extend({
	id: z.string(),
	title: z.string(),
	status: z.string(),
	[STARTED_ON]: z.string().optional(),
	[IN_REPLY_TO]: z.array(z.string()).optional(),
	generatedAtTime: z.string(),
	[RECALLED]: z.string().optional(),
}).strict();
const TIME_COLUMN = "TIMESTAMPTZ";
/** A type whose records are about a time other than the one they were generated at, which orders them. */
export const WINDOW_DOMAINS: Record<string, TRegisteredDomain> = mapDefinitionsToDomains(
	[
		declareDomain({
			selectors: ["visit"],
			schema: VisitSchema,
			description: "A visit, which starts at a time of its own",
			topology: {
				persistedAs: VISIT,
				identity: MADE_HERE,
				id: "id",
				accessLevel: ACCESS_BROADEST_FIRST,
				defaultSort: STARTED_ON,
				properties: {
					id: LinkRelations.IDENTIFIER.rel,
					title: LinkRelations.NAME.rel,
					status: LinkRelations.TAG.rel,
					[STARTED_ON]: LinkRelations.STARTED_AT_TIME.rel,
					generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
					[RECALLED]: RECALLED,
				},
				edges: { [IN_REPLY_TO]: { rel: IN_REPLY_TO, range: VISIT, reference: true } },
				sortColumns: { [STARTED_ON]: TIME_COLUMN, generatedAtTime: TIME_COLUMN, status: "TEXT" },
			},
		}),
		...WRITER_DEFINITIONS,
	],
	resolveOrigin,
);

const [JANUARY, FEBRUARY, MARCH] = ["2026-01-10T00:00:00.000Z", "2026-02-10T00:00:00.000Z", "2026-03-10T00:00:00.000Z"];
/** Each visit by its id: two generated in one month and started in another, and one that states no start. Each replies to those before it. */
export const VISITS = {
	spring: { status: "met", generatedAtTime: JANUARY, [STARTED_ON]: MARCH },
	winter: { status: "met", generatedAtTime: FEBRUARY, [STARTED_ON]: JANUARY, [IN_REPLY_TO]: ["spring"] },
	unstarted: { status: "planned", generatedAtTime: MARCH, [IN_REPLY_TO]: ["spring", "winter"] },
};
const [SPRING, WINTER, UNSTARTED] = ["spring", "winter", "unstarted"] as const satisfies readonly (keyof typeof VISITS)[];
/** Writes each of `VISITS` to `store`, and returns it. */
export async function visitsHeldBy<S extends IQuadStore>(store: S): Promise<S> {
	for (const [id, visit] of Object.entries(VISITS)) await store.merge({ "@type": VISIT, id, title: `The visit ${id}`, accessLevel: Access.unrestricted, ...visit });
	return store;
}
const [LATE_JANUARY, LATE_FEBRUARY] = ["2026-01-20T00:00:00.000Z", "2026-02-20T00:00:00.000Z"];

/** Runs the specification against one store. `make` returns an empty store over `WINDOW_DOMAINS`, `accesses` states whether it records its accesses, and
 *  `close` closes what `make` opened. */
export function describeTimeWindow(
	name: string,
	make: (domains: Record<string, TRegisteredDomain>) => IQuadStore | Promise<IQuadStore>,
	{ accesses, close = () => undefined }: { accesses: boolean; close?: () => unknown },
): void {
	describe(`a window of time (${name})`, () => {
		afterEach(async () => {
			await close();
		});
		const holdingVisits = async (): Promise<IQuadStore> => visitsHeldBy(await make(WINDOW_DOMAINS));
		const written = (basis: TTimeBasis, ends: Pick<TTimeWindow, "from" | "to">): TTimeWindow => ({ by: WINDOW_BY.written, basis, ...ends });
		const queryIn = (window: TTimeWindow) => GraphQuerySchema.parse({ label: VISIT, accessLevel: AccessQuery.all, bound: pageBound(MAX_PAGE_ROWS), window });
		const read = async (store: IQuadStore, window: TTimeWindow) => {
			const { vertices, total } = await store.readRecords(queryIn(window));
			expect(total, "the count holds the records of the window alone").toBe(vertices.length);
			return vertices.map(({ id }) => String(id)).sort();
		};

		it("holds the records generated within it, each of its ends included, and is open at an end it doesn't state", async () => {
			const store = await holdingVisits();
			const generated = (ends: Pick<TTimeWindow, "from" | "to">) => read(store, written(TIME_BASIS.generated, ends));
			expect(await generated({ from: LATE_JANUARY, to: LATE_FEBRUARY })).toEqual([WINTER]);
			expect(await generated({ from: FEBRUARY })).toEqual([UNSTARTED, WINTER]);
			expect(await generated({ to: FEBRUARY })).toEqual([SPRING, WINTER]);
			expect(await generated({ from: "2026-02-10T02:00:00+02:00", to: "2026-02-09T22:00:00-02:00" }), "an instant stated in another offset is the same instant").toEqual([WINTER]);
		});

		it("holds the records about a time within it, and a record that states no such time by when it was generated", async () => {
			const store = await holdingVisits();
			expect(await read(store, written(TIME_BASIS.valid, { from: LATE_FEBRUARY }))).toEqual([SPRING, UNSTARTED]);
			expect(await read(store, written(TIME_BASIS.valid, { to: LATE_JANUARY }))).toEqual([WINTER]);
		});

		it("narrows the records a read names, those a record references or that reference it, and those whose id starts with a prefix", async () => {
			const store = await holdingVisits();
			const window = written(TIME_BASIS.generated, { from: LATE_JANUARY, to: LATE_FEBRUARY });
			const of = (id: string) => ({ label: VISIT, id });
			const selections: Record<string, [selection: object, every: number]> = {
				named: [{ label: VISIT, named: [UNSTARTED, WINTER, SPRING] }, 3],
				references: [{ references: of(SPRING) }, 2],
				referencedBy: [{ referencedBy: { ...of(UNSTARTED), via: [IN_REPLY_TO] } }, 2],
				idPrefix: [{ idPrefix: "w", types: [VISIT] }, 1],
			};
			for (const [selected, [selection, every]] of Object.entries(selections)) {
				const found = (stated: object) => store.readRecords(GraphQuerySchema.parse({ ...selection, accessLevel: AccessQuery.all, bound: pageBound(10), ...stated }));
				expect((await found({})).total, selected).toBe(every);
				const { vertices, total } = await found({ window });
				expect({ ids: vertices.map(({ id }) => id), total }, selected).toEqual({ ids: [WINTER], total: 1 });
				expect((await found({ window: written(TIME_BASIS.generated, { from: "2026-04-01T00:00:00Z" }) })).total, selected).toBe(0);
			}
		});

		it("narrows a count by group and a graph's sample, with the total the sample states of each type", async () => {
			const store = await holdingVisits();
			const window = written(TIME_BASIS.generated, { from: LATE_JANUARY });
			expect(await store.density({ label: VISIT, groupBy: "status", accessLevel: AccessQuery.all, window })).toEqual({ buckets: [{ met: 1, planned: 1 }] });
			const { clusters, quads } = await store.getClusteredQuads({ perTypeLimit: 1, types: [VISIT], accessLevel: AccessQuery.all, records: "whole", window });
			expect(clusters.filter(({ type }) => type === VISIT).map(({ totalCount, sampledCount }) => [totalCount, sampledCount])).toEqual([[2, 1]]);
			const whole = await store.getClusteredQuads({ perTypeLimit: MAX_PAGE_ROWS, types: [VISIT], accessLevel: AccessQuery.all, records: "whole", window });
			expect([...new Set(whole.quads.filter(({ namedGraph }) => namedGraph === VISIT).map(({ subject }) => subject))].sort()).toEqual([UNSTARTED, WINTER]);
			expect(
				quads.some(({ subject }) => subject === SPRING),
				"a record outside the window isn't sampled",
			).toBe(false);
		});

		it("leaves out the records that were recalled, and their count, where a read asks for those that hold, whichever way the read selects its records", async () => {
			const store = await holdingVisits();
			const RECALLED_VISIT = "recalled";
			await store.merge({ "@type": VISIT, id: RECALLED_VISIT, title: "A recalled visit", accessLevel: Access.unrestricted, ...VISITS.winter, [RECALLED]: MARCH });
			const selections = [
				{ label: VISIT },
				{ label: VISIT, references: { label: VISIT, id: SPRING, via: [IN_REPLY_TO] } },
				{ references: { label: VISIT, id: SPRING } },
				{ label: VISIT, named: [RECALLED_VISIT, WINTER] },
			];
			for (const selection of selections) {
				const found = async (stated: object) => {
					const { vertices, total } = await store.readRecords(GraphQuerySchema.parse({ ...selection, accessLevel: AccessQuery.all, bound: pageBound(MAX_PAGE_ROWS), ...stated }));
					expect(total, JSON.stringify(selection)).toBe(vertices.length);
					return vertices.map(({ id }) => String(id)).sort();
				};
				const every = await found({});
				expect(every, JSON.stringify(selection)).toContain(RECALLED_VISIT);
				expect(await found({ withoutRecalled: true }), JSON.stringify(selection)).toEqual(every.filter((id) => id !== RECALLED_VISIT));
			}
		});

		it("refuses a window that runs backward, and a window on a read that takes no narrowing", async () => {
			const store = await holdingVisits();
			expect(() => queryIn(written(TIME_BASIS.generated, { from: MARCH, to: JANUARY }))).toThrow(WINDOW_BACKWARD);
			const window = written(TIME_BASIS.generated, { from: JANUARY });
			const reaching = GraphQuerySchema.parse({ reachedFrom: { records: [{ label: VISIT, id: SPRING }] }, accessLevel: AccessQuery.all, bound: pageBound(1), window });
			await expect(store.readRecords(reaching)).rejects.toThrow(reachingStatedRefusal(["window"]));
		});

		const from = new Date(Date.now() - 60 * 60 * 1000).toISOString();
		it.runIf(accesses)("holds the records its callers read within it, and those they read or wrote, and a read of the window isn't an access of what it holds", async () => {
			const store = await holdingVisits();
			expect(await read(store, { by: WINDOW_BY.read, from })).toEqual([]);
			await store.readRecord({ label: VISIT, schema: VisitSchema }, WINTER, AccessQuery.all);
			expect(await read(store, { by: WINDOW_BY.read, from })).toEqual([WINTER]);
			expect(await read(store, { by: WINDOW_BY.accessed, from })).toEqual([SPRING, UNSTARTED, WINTER]);
			expect(await read(store, { by: WINDOW_BY.accessed, to: from }), "an access after the window's end isn't in it").toEqual([]);
			expect(await read(store, { by: WINDOW_BY.read, from }), "the reads of the windows accessed no record").toEqual([WINTER]);
		});
		it.runIf(!accesses)("refuses a window of accesses, which it doesn't record", async () => {
			await expect(read(await holdingVisits(), { by: WINDOW_BY.read, from })).rejects.toThrow(UNACCESSED_WINDOW);
		});
	});
}
