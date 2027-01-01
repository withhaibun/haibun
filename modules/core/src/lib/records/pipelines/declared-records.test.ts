/** The records the declarations derive state no time they were generated at, since nothing records one, and a read of them has one order by any field. */
import { beforeEach, describe, expect, it } from "vitest";
import { AccessQuery, CLASS_LABEL, isPersisted, LinkRelations, PROPERTY_LABEL } from "../../domains/resources.js";
import { buildConcernCatalog, sortableFields } from "../../domains/hypermedia.js";
import { getCoreDomains } from "../../pipelines/core-domains.js";
import { GraphQuerySchema, pageBound, type TGraphQueryInput } from "../../steps/domains/quad-types.js";
import { getDefaultWorld } from "../../test/lib.js";
import { DOMAIN_LABEL } from "../domains/domain-record.js";
import { declaredRecordsReader } from "./declared-records.js";

const GENERATED = LinkRelations.GENERATED_AT_TIME.rel;

describe.each([CLASS_LABEL, PROPERTY_LABEL, DOMAIN_LABEL])("a record of %s, which the declarations derive", (label) => {
	const domains = getCoreDomains(getDefaultWorld());
	let read: (query: Partial<TGraphQueryInput>) => Promise<Record<string, unknown>[]>;
	beforeEach(() => {
		const reader = declaredRecordsReader(
			() => domains,
			() => undefined,
		);
		read = async (query) => (await reader.readRecords(GraphQuerySchema.parse({ label, accessLevel: AccessQuery.unrestricted, bound: pageBound(20), ...query }))).vertices;
	});
	const ids = (records: Record<string, unknown>[]): string[] => records.map(({ name }) => String(name));

	it("states no time it was generated at", async () => {
		const records = await read({});
		expect(records.length).toBeGreaterThan(1);
		expect(records.filter((record) => GENERATED in record)).toEqual([]);
	});

	it("is ordered by its name, also where a read sorts by the time it doesn't state", async () => {
		const ascending = ids(await read({ sortBy: GENERATED, sortOrder: "asc" }));
		expect(ascending).toEqual([...ascending].sort());
		const descending = ids(await read({ sortBy: GENERATED, sortOrder: "desc" }));
		expect(descending).toEqual([...descending].sort().reverse());
		expect(ids(await read({ sortOrder: "desc" })), "a read that states no field").toEqual(descending);
	});

	it("names its own name as the field its type is ordered by, and none as its time", () => {
		const concern = buildConcernCatalog(domains, []).persisted[label];
		expect([concern?.defaultOrder.field, concern?.validTimeField, concern?.properties[GENERATED]]).toEqual(["name", undefined, undefined]);
		const declared = Object.values(domains).find(({ topology }) => isPersisted(topology) && topology.persistedAs === label);
		expect(declared === undefined || !isPersisted(declared.topology) ? [] : sortableFields({ schema: declared.schema, topology: declared.topology })).toContain(GENERATED);
	});
});
