import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Access, HAIBUN_RECORD_NAMESPACE, declaredLevels } from "../../domains/resources.js";
import { mapDefinitionsToDomains, persistedDomainOf } from "../../domains/domains.js";
import { readDeclarationsOf } from "../derivations/read-records.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { CONFORMANCE_DOMAINS, CONFORMANCE_TYPES, describeQuadStore } from "../../test/quad-store-conformance.js";
import { TEST_LEVELS } from "../../test/declared-types.js";
import { SqliteQuadLayer } from "./sqlite-quad-layer.js";
import { resolveOrigin } from "../../adapters/source-files.js";

const domains = mapDefinitionsToDomains(Object.values(CONFORMANCE_DOMAINS), resolveOrigin);
const storeOf = (path: string, opts: { wal: boolean; readOnly: boolean }) =>
	new QuadStore(
		newStoreChain(),
		{ ...TEST_LEVELS, declared: (label) => declaredLevels(persistedDomainOf(domains, label)) },
		() => readDeclarationsOf(domains, HAIBUN_RECORD_NAMESPACE),
		undefined,
		new SqliteQuadLayer({ path, ...opts }),
	);

describeQuadStore("SqliteQuadLayer (:memory:)", () => storeOf(":memory:", { wal: false, readOnly: false }), { nature: { discards: true, searches: false } });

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
		const writer = storeOf(file, { wal: true, readOnly: false });
		await writer.create({ "@type": CONFORMANCE_TYPES.issue, id: "iss-1", status: "open", accessLevel: Access.public, generatedAtTime: "2026-01-01T00:00:00.000Z" });
		await writer.close?.();

		const reader = storeOf(file, { wal: false, readOnly: true });
		const page = await reader.readRecords({ label: CONFORMANCE_TYPES.issue, limit: 10 });
		expect(page.vertices.map((v) => v.id)).toEqual(["iss-1"]);
		await expect(
			reader.create({ "@type": CONFORMANCE_TYPES.issue, id: "iss-2", status: "open", accessLevel: Access.public, generatedAtTime: "2026-01-01T00:00:00.000Z" }),
		).rejects.toThrow(/read-only/);
		await reader.close?.();
	});
});
