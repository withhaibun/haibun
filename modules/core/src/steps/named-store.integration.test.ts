import { SOFTWARE_AGENT_KIND } from "../lib/domains/principal-record.js";
import { describe, expect, it } from "vitest";
import { callStoreName } from "../lib/domains/capability-context.js";
import { mapDefinitionsToDomains } from "../lib/domains/domains.js";
import { principalDomainDefinition } from "../lib/domains/resource-domains.js";
import { Access, HAIBUN_RECORD_NAMESPACE, PRINCIPAL_LABEL } from "../lib/domains/resources.js";
import { actionNotOK, actionOK } from "../lib/domains/util.js";
import { SqliteQuadLayer } from "../lib/records/adapters/sqlite-quad-layer.js";
import { readDeclarationsOf } from "../lib/records/derivations/read-records.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { QuadStore, newStoreChain } from "../lib/steps/pipelines/quad-store.js";
import { TEST_LEVELS } from "../lib/test/declared-types.js";
import { getTestWorldWithOptions, testWithWorld } from "../lib/test/lib.js";
import Haibun from "./haibun-stepper.js";
import { resolveOrigin } from "../lib/adapters/source-files.js";
import { unregisteredStoreRefusal } from "../lib/actuality/pipelines/feature-variables.js";

class ReadsNamedStore extends AStepper {
	description = "Reads from the currently scoped named store.";
	steps = declareSteps({
		readArchived: {
			gwta: "read archived principal",
			readsQualifiers: ["atStore"],
			description: "Read the archived principal from the active store.",
			action: async () => {
				if (callStoreName() !== "archive") return actionNotOK(`expected store archive, got ${callStoreName()}`);
				const got = await this.getWorld().shared.getStore().get("did:example:arch-1", "id", PRINCIPAL_LABEL);
				return got ? actionOK() : actionNotOK("archived principal not found");
			},
		},
	});
}

describe("named stores and at store combinator", () => {
	it("registers, resolves, and isolates named stores with at store", async () => {
		const world = getTestWorldWithOptions();
		const domains = mapDefinitionsToDomains([principalDomainDefinition], resolveOrigin);
		const archive = new QuadStore(
			newStoreChain(),
			TEST_LEVELS,
			() => readDeclarationsOf(domains, HAIBUN_RECORD_NAMESPACE),
			undefined,
			new SqliteQuadLayer({ path: ":memory:", wal: false, readOnly: false, bound: 1_000 }),
		);
		await archive.create({
			"@type": PRINCIPAL_LABEL,
			id: "did:example:arch-1",
			kind: SOFTWARE_AGENT_KIND,
			generatedAtTime: "2026-07-01T00:00:00.000Z",
			accessLevel: Access.private,
		});

		world.shared.registerNamedStore("archive", archive);
		expect(world.shared.storeNames()).toEqual(["archive"]);
		expect(world.shared.getStore("archive")).toBe(archive);
		expect(() => world.shared.getStore("missing")).toThrow(unregisteredStoreRefusal("missing", ["archive"]));
		expect(world.shared.getStore()).not.toBe(archive);

		const ran = await testWithWorld(world, `at store "archive", read archived principal`, [Haibun, ReadsNamedStore]);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);

		const wrongStore = await testWithWorld(world, `at store "other", read archived principal`, [Haibun, ReadsNamedStore]);
		expect(wrongStore.ok).toBe(false);

		const outside = await testWithWorld(world, `read archived principal`, [Haibun, ReadsNamedStore]);
		expect(outside.ok).toBe(false);

		world.shared.unregisterNamedStore("archive");
		expect(world.shared.storeNames()).toEqual([]);
		await archive.close();
	});
});
