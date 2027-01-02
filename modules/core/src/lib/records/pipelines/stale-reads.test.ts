/**
 * The read of the staleness of the records a view shows: each record's latest invalidation that states it stale to the reader, where the
 * reader's level reads that invalidation, in the same count of store reads for one record and for a page of records.
 */
import { MADE_HERE } from "../../domains/record-identity.js";
import { describe, expect, it } from "vitest";
import { runEngineWrite } from "../domains/engine-writes.js";
import * as z from "zod";
import { declareDomain } from "../../domains/declared-at.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { directStaleRecordsPorts } from "../../test/stale-records-ports.js";
import { Access, PersistedVertexSchema, type AccessLevel } from "../../domains/resources.js";
import { readerAt, runInCall } from "../../domains/capability-context.js";
import { INVALIDATION_DOMAINS, INVALIDATION_LABEL, InvalidationSchema } from "../domains/invalidation.js";
import { QUEUE_ORDER, QUEUE_STATUS_FIELD } from "../domains/queue.js";
import { NODE_KEY } from "../domains/unit.js";
import { STALE_FIELD, stalenessRead } from "../domains/individual-with-edges.js";
import { rowsWithStale } from "./stale-reads.js";
import { withReadStates } from "./read-states.js";
import type { TDomainDefinition } from "../../domains/domain-definition.js";
import type { TRecordReader } from "./record-reads.js";
import { ACTION_STATUS } from "../../domains/action-status.js";
import { recordIri } from "../derivations/record-iri.js";

const AT = "2026-12-05T00:00:00.000Z";
const PAGE = "Page";
const PAGE_DOMAIN = declareDomain({
	selectors: ["page"],
	schema: PersistedVertexSchema.extend({ id: z.string() }),
	description: "A page.",
	topology: { persistedAs: PAGE, identity: MADE_HERE, id: "id", accessLevel: [Access.confidential, Access.unrestricted], properties: { id: "identifier" } },
});
const DOMAINS: TDomainDefinition[] = [PAGE_DOMAIN, ...INVALIDATION_DOMAINS];

/** A row of a page of the page `id`, as a read of the store returns it. */
const rowOf = (id: string) => ({ "@id": recordIri(PAGE, id), [NODE_KEY.type]: PAGE, id });

/** The completed invalidation at `accessLevel` that a write of a record the page `id` depends on started, which states the page stale. */
const invalidationOf = (id: string, accessLevel: AccessLevel) =>
	InvalidationSchema.parse({
		id: `inv-${id}-${accessLevel}`,
		[QUEUE_STATUS_FIELD]: ACTION_STATUS.completed,
		attempts: 1,
		[QUEUE_ORDER]: AT,
		invalidatedType: PAGE,
		invalidatedId: id,
		atTime: AT,
		depth: 1,
		generatedAtTime: AT,
		accessLevel,
	});

/** A store of the pages `ids`, each that an invalidation at `accessLevel` states stale, the ports of a read of their staleness over it,
 *  and the count of the reads the store took. */
async function pagesStale(ids: readonly string[], accessLevel: AccessLevel) {
	const store = storeOfDomains(DOMAINS, OPEN_TEST_LEVELS);
	for (const id of ids) {
		await store.merge({ [NODE_KEY.type]: PAGE, id, accessLevel: Access.unrestricted });
		await runEngineWrite(() => store.merge({ [NODE_KEY.type]: INVALIDATION_LABEL, ...invalidationOf(id, accessLevel) }));
	}
	const reads = { count: 0 };
	const counted: TRecordReader = {
		readRecords: (query) => {
			reads.count++;
			return store.readRecords(query);
		},
	};
	const ports = directStaleRecordsPorts(counted, mapDefinitionsToDomains(DOMAINS, resolveOrigin));
	return { ports, reads };
}

describe("the staleness of the records a view shows", () => {
	it("states a record stale to a reader whose level reads its invalidation, and current to an unrestricted reader where the invalidation is confidential", async () => {
		const { ports } = await pagesStale(["p1"], Access.confidential);
		const privately = await runInCall(readerAt(Access.confidential), () => withReadStates(ports, { label: PAGE, id: "p1" }, {}));
		expect(privately.stale, "no invalidation informed it, so the read states no change").toEqual(stalenessRead(invalidationOf("p1", Access.confidential), []));
		const publicly = await runInCall(readerAt(Access.unrestricted), () => withReadStates(ports, { label: PAGE, id: "p1" }, {}));
		expect(publicly.stale, "a confidential invalidation doesn't reach an unrestricted reader").toEqual({ invalidation: null });
	});

	it("states no task of a record whose type states no actionStatus, so its read carries no task states", async () => {
		const { ports } = await pagesStale(["p1"], Access.unrestricted);
		const read = await runInCall(readerAt(Access.unrestricted), () => withReadStates(ports, { label: PAGE, id: "p1" }, {}));
		expect(read.taskStates).toEqual({ tasks: [] });
	});

	it("states each row's staleness, current where no invalidation names it", async () => {
		const { ports } = await pagesStale(["p1"], Access.unrestricted);
		const rows = await rowsWithStale(ports, [rowOf("p1"), rowOf("p2")]);
		expect(rows.map((row) => row[STALE_FIELD])).toEqual([stalenessRead(invalidationOf("p1", Access.unrestricted)), { invalidation: null }]);
	});

	it.each([1, 100])("reads the staleness of %i stale records in two store reads", async (count) => {
		const ids = Array.from({ length: count }, (_, n) => `p${n}`);
		const { ports, reads } = await pagesStale(ids, Access.unrestricted);
		const rows = await rowsWithStale(ports, ids.map(rowOf));
		expect(rows.map((row) => row[STALE_FIELD])).toEqual(ids.map((id) => stalenessRead(invalidationOf(id, Access.unrestricted))));
		expect(reads.count, "the invalidations the reader reads, then whether each flagged record was written again, read as the instance").toBe(2);
	});

	it("doesn't read a store whose domains don't declare invalidations, and states its records current", async () => {
		const { ports, reads } = await pagesStale([], Access.unrestricted);
		const rows = await rowsWithStale({ ...ports, domains: mapDefinitionsToDomains([PAGE_DOMAIN], resolveOrigin) }, [rowOf("p1")]);
		expect([rows[0]?.[STALE_FIELD], reads.count]).toEqual([{ invalidation: null }, 0]);
	});
});
