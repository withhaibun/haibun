import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Access, HAIBUN_RECORD_NAMESPACE, declaredLevels, AccessQuery } from "../../domains/resources.js";
import { mapDefinitionsToDomains, persistedDomainOf } from "../../domains/domains.js";
import { readDeclarationsOf } from "../derivations/read-records.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { CONFORMANCE_DOMAINS, CONFORMANCE_TYPES, describeQuadStore } from "../../test/quad-store-conformance.js";
import { TEST_LEVELS } from "../../test/declared-types.js";
import { SqliteQuadLayer } from "./sqlite-quad-layer.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { pageBound } from "../../steps/domains/quad-types.js";

const domains = mapDefinitionsToDomains(Object.values(CONFORMANCE_DOMAINS), resolveOrigin);
/** The bound of each store these tests open, above what any test writes, apart from the test of the bound. */
const BOUND = 100_000;
const storeOf = (path: string, opts: { wal: boolean; readOnly: boolean; bound: number }) =>
	new QuadStore(
		newStoreChain(),
		{ ...TEST_LEVELS, declared: (label) => declaredLevels(persistedDomainOf(domains, label)) },
		() => readDeclarationsOf(domains, HAIBUN_RECORD_NAMESPACE),
		undefined,
		new SqliteQuadLayer({ path, ...opts }),
	);

describeQuadStore("SqliteQuadLayer (:memory:)", () => storeOf(":memory:", { wal: false, readOnly: false, bound: BOUND }), { nature: { discards: true, searches: false } });

describe("SqliteQuadLayer file persistence, WAL, and readOnly", () => {
	const tempDirs: string[] = [];
	const tempFile = (name: string): string => {
		const dir = mkdtempSync(join(tmpdir(), "haibun-sqlite-"));
		tempDirs.push(dir);
		return join(dir, name);
	};

	afterEach(() => {
		for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
	});

	it("persists records across close and reopen with WAL, and refuses writes in readOnly mode", async () => {
		const file = tempFile("archive.sqlite");
		const writer = storeOf(file, { wal: true, readOnly: false, bound: BOUND });
		await writer.create({ "@type": CONFORMANCE_TYPES.issue, id: "iss-1", status: "open", accessLevel: Access.public, generatedAtTime: "2026-01-01T00:00:00.000Z" });
		await writer.close?.();

		const reader = storeOf(file, { wal: false, readOnly: true, bound: BOUND });
		const page = await reader.readRecords({ accessLevel: AccessQuery.all, label: CONFORMANCE_TYPES.issue, bound: pageBound(10) });
		expect(page.vertices.map((v) => v.id)).toEqual(["iss-1"]);
		await expect(
			reader.create({ "@type": CONFORMANCE_TYPES.issue, id: "iss-2", status: "open", accessLevel: Access.public, generatedAtTime: "2026-01-01T00:00:00.000Z" }),
		).rejects.toThrow(/read-only/);
		await reader.close?.();
	});

	it("refuses a new quad once it holds its bound, counting the quads a reopened file holds, and replaces a quad it holds", () => {
		const file = tempFile("bounded.sqlite");
		const quad = (subject: string) => ({ accessLevel: Access.private, namedGraph: "g", subject, predicate: "p", object: "o", timestamp: 1 });
		const first = new SqliteQuadLayer({ path: file, wal: true, readOnly: false, bound: 2 });
		first.add(quad("a"));
		first.close();
		const reopened = new SqliteQuadLayer({ path: file, wal: true, readOnly: false, bound: 2 });
		reopened.add(quad("b"));
		expect(() => reopened.add(quad("c")), "the third quad is over the bound of the file that holds two").toThrow(/holds 2 quads, its stated bound/);
		reopened.add(quad("b"));
		reopened.delete(quad("a"));
		reopened.add(quad("c"));
		expect([...reopened].map(({ subject }) => subject).sort()).toEqual(["b", "c"]);
		reopened.close();
		expect(() => new SqliteQuadLayer({ path: file, wal: false, readOnly: false, bound: 0 })).toThrow(/state a whole number above 0/);
	});
});
