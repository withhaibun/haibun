// @vitest-environment jsdom
// A deletion of an actuality leaves nothing of it on the device: the graph view caches every record a reader was served in the
// same database, so the browser's storage is read after the deletion rather than the list a view shows.
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { Access, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { actualityFeatureOf } from "@haibun/core/lib/seq-path.js";
import { declareRegistry, GRAPH_READ_STEPS } from "../../../test/catalog-fixture.js";
import { newPage, serveThePage, stepsShown } from "../../../test/setup.js";
import { databaseOf } from "../adapters/device-store.js";
import { ACTUALITY_DOMAIN_DEFINITIONS } from "../actuality-store.test-fake.js";
import { individualAsQuads } from "../derivations/quads.js";
import { followDeviceWrites, heldDatabases, servedDatabase } from "../root.js";
import { deviceGraph, graphSaturations, servedGraph } from "./device-controller.js";
import { actualitiesHeld, deleteActuality, type THeldActuality } from "./held-actualities-controller.js";

/** The quads of a note a reader was served, which states no actuality. */
const noteServed = (id: string) => [{ accessLevel: Access.private, subject: id, predicate: "content", object: "a private note", namedGraph: "Note", timestamp: 1 }];

/** The quads of the record of the feature an actuality ran. */
const featureOf = (actuality: string) => {
	const id = `${actualityFeatureOf({ key: actuality, featureNum: 1 })}.0`;
	const stated = {
		stepText: "a feature",
		actionStatus: "passed",
		accessLevel: Access.private,
		level: "info",
		actualityLevel: EVENT_TYPE.feature,
		generatedAtTime: new Date(1000).toISOString(),
	};
	return individualAsQuads(SEQ_PATH_LABEL, { id, ...stated }, 1000)[1];
};

/** The actuality the device lists under `actuality`. */
const listed = async (actuality: string): Promise<THeldActuality> => {
	const found = (await actualitiesHeld()).find((one) => one.actuality === actuality);
	if (found === undefined) throw new Error(`the device doesn't list ${actuality}`);
	return found;
};

describe("the deletion of an actuality a device holds", () => {
	beforeEach(async () => {
		newPage();
		await serveThePage();
		declareRegistry(stepsShown(GRAPH_READ_STEPS, {}, buildConcernCatalog(mapDefinitionsToDomains(ACTUALITY_DOMAIN_DEFINITIONS, resolveOrigin), [])));
	});

	it("deletes the database of an earlier actuality, with the notes a reader was served while the page was served by it", async () => {
		const earlier = "1600000000000";
		await deviceGraph(databaseOf(earlier)).setMany([...featureOf(earlier), ...noteServed("n-1")]);
		await servedGraph().setMany(noteServed("n-2"));
		let told = 0;
		const stop = followDeviceWrites(() => told++);
		expect(await deleteActuality(await listed(earlier)), "its feature's record and the note").toBe(2);
		stop();
		expect(told, "the views that read the device are told").toBe(1);
		await graphSaturations();
		expect((await indexedDB.databases()).map(({ name }) => name)).not.toContain(databaseOf(earlier));
		expect(
			(await servedGraph().query({ namedGraph: "Note" })).map(({ subject }) => subject),
			"the actuality the page is served by keeps its records",
		).toEqual(["n-2"]);
	});

	it("doesn't make a database again from a graph read before its deletion", async () => {
		const earlier = "1600000001000";
		const graph = deviceGraph(databaseOf(earlier));
		await graph.setMany(featureOf(earlier));
		await deleteActuality(await listed(earlier));
		expect(await graph.query({})).toEqual([]);
		expect(await heldDatabases()).not.toContain(databaseOf(earlier));
	});

	it("lists a database that holds no feature record by the actuality it is named by, after those that hold one, and deletes it", async () => {
		const [named, earlier] = ["1600000002000", "1600000003000"];
		await deviceGraph(databaseOf(named)).setMany(noteServed("n-3"));
		await deviceGraph(databaseOf(earlier)).setMany(featureOf(earlier));
		expect((await actualitiesHeld()).map(({ actuality, ran }) => ({ actuality, features: ran?.features }))).toEqual([
			{ actuality: earlier, features: ["a feature"] },
			{ actuality: named, features: undefined },
		]);
		expect(await deleteActuality(await listed(named))).toBe(1);
		expect(await heldDatabases()).not.toContain(databaseOf(named));
		await deleteActuality(await listed(earlier));
	});

	it("empties the graph of the actuality the page is served by, whose database the page keeps open", async () => {
		const served = "1600000004000";
		await servedGraph().setMany([...featureOf(served), ...noteServed("n-4")]);
		await deleteActuality(await listed(served));
		expect(await servedGraph().query({})).toEqual([]);
		expect(await heldDatabases()).toContain(servedDatabase());
	});
});
