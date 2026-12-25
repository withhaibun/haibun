/**
 * An in-memory store that reads the records of an actuality's types, for a test that writes an actuality and reads it through a view.
 */
import { type AccessLevel, type TDomainDefinition } from "@haibun/core/lib/domains/resources.js";
import { runReadingAt } from "@haibun/core/lib/domains/capability-context.js";
import type { TRecordReader } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { filterableOf, readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { indexCompiled, type TFilterable } from "@haibun/core/lib/records/derivations/compiled-expression.js";
import type { TClassExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import { DensityQuerySchema, GraphQuerySchema, subjectKey } from "@haibun/core/lib/quad-types.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TActualityGraph, TCachedGraph } from "./ports.js";
import type { TCatalogSpec } from "../../test/catalog-fixture.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { runEngineCopy } from "@haibun/core/lib/records/domains/engine-writes.js";
import { WRITE_VERB, isWritten, referenceTo, type TNode } from "@haibun/core/lib/records/domains/unit.js";
import type { QuadStore } from "@haibun/core/lib/quad-store.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { seqPathDomainDefinition } from "@haibun/core/lib/seq-path.js";
import { logMessageDomainDefinition } from "@haibun/core/lib/domains/log-message.js";
import { runArtifactDomainDefinition } from "@haibun/core/lib/domains/run-artifact.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";

/** The declarations of the types actuality writes as it runs: its steps, what it logged and what it produced. */
export const ACTUALITY_DOMAIN_DEFINITIONS: TDomainDefinition[] = [seqPathDomainDefinition, logMessageDomainDefinition, runArtifactDomainDefinition];

/** Returns an in-memory store that reads the records of an actuality's types. */
export const actualityStore = () => storeOfDomains(ACTUALITY_DOMAIN_DEFINITIONS, OPEN_TEST_LEVELS);

/** The types actuality writes and the fields a filter of each names, against which a page-built expression compiles. */
export const actualityFilterable = (): TFilterable => filterableOf(readDeclarationsOf(mapDefinitionsToDomains(ACTUALITY_DOMAIN_DEFINITIONS, resolveOrigin)));

const { persisted } = buildConcernCatalog(mapDefinitionsToDomains(ACTUALITY_DOMAIN_DEFINITIONS, resolveOrigin), []);
/** The types actuality writes, each with its fields by relation and the fields a filter compares, as a test's catalog states them. */
export const ACTUALITY_SPEC = {
	types: Object.keys(persisted),
	rels: Object.fromEntries(
		Object.entries(persisted).map(([label, { properties }]) => [label, Object.fromEntries(Object.entries(properties).map(([field, { rel }]) => [field, rel]))]),
	),
	queryable: Object.fromEntries(Object.entries(persisted).map(([label, { queryable }]) => [label, queryable])),
} satisfies TCatalogSpec;

/** An actuality read over a store a test made: each page-built expression compiles to the store's filters by the fields of the
 *  types actuality writes. A store without the reasoner runs its index alone. */
export function actualityGraphOver(store: IQuadStore): TActualityGraph {
	const filterable = actualityFilterable();
	const filtersOf = (expression: TClassExpression | string | undefined, label: string | undefined) => {
		if (expression === undefined) return {};
		if (typeof expression === "string") throw new Error(`a test's store doesn't read a written expression: \`${expression}\` is read by the instance`);
		return { filters: indexCompiled(expression, label, filterable, "a test's store").filters };
	};
	return {
		query: ({ expression, ...stated }) => store.readRecords(GraphQuerySchema.parse({ ...stated, ...filtersOf(expression, stated.label) })),
		density: ({ expression, ...stated }) => store.density(DensityQuerySchema.parse({ ...stated, ...filtersOf(expression, stated.label) })),
		declares: (label) => filterable.types.includes(label),
	};
}

/** A graph the page caches over a store a test wrote: what the page holds in one write is written to the store through its one write path, a
 *  merge of each record at the level its quads state, and every other call is the store's. A page's graph copies the records of the store that serves it. */
export function cachedGraphOver(store: QuadStore): TCachedGraph {
	const setMany = async (quads: TQuad[]): Promise<void> => {
		const nodes = new Map<string, TNode>();
		for (const { namedGraph, subject, predicate, object, objectType, accessLevel } of quads) {
			const node: Record<string, unknown> = nodes.get(subjectKey({ namedGraph, subject })) ?? { "@type": namedGraph, id: subject, accessLevel };
			node[predicate] = objectType === undefined ? object : referenceTo(objectType, String(object));
			nodes.set(subjectKey({ namedGraph, subject }), node as TNode);
		}
		const written = await runEngineCopy(() => store.writeMany([...nodes.values()].map((node) => ({ verb: WRITE_VERB.merge, node }))));
		const refused = written.find((outcome) => !isWritten(outcome));
		if (refused !== undefined) throw new Error(`a test's store refused a record the page held: ${JSON.stringify(refused)}`);
	};
	const held = (target: QuadStore, key: string | symbol): unknown => {
		const value = Reflect.get(target, key);
		return typeof value === "function" ? (...args: unknown[]) => runEngineCopy(() => value.apply(target, args)) : value;
	};
	const within = (limit: AccessLevel | undefined): TRecordReader => ({ readRecords: (query) => runReadingAt(limit, () => store.readRecords(query)) });
	const own: Record<string | symbol, unknown> = { setMany, within };
	return new Proxy(own, { get: (target, key) => (key in target ? target[key] : held(store, key)) }) as unknown as TCachedGraph;
}
