/** Opens the file a test of its updates keeps, under the types and updates of one version, and as a process of its own does so, which its updates kill. */
import { resolveOrigin } from "../../adapters/source-files.js";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import type { TOpensForUpdate } from "../../test/store-update-conformance.js";
import { OPEN_TEST_LEVELS } from "../../test/declared-types.js";
import { DECLARED, killedAt, updateContext, withSuiteTypes } from "../../test/updated-parcels.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { readDeclarationsOf } from "../derivations/read-records.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { SqliteQuadLayer } from "../adapters/sqlite-quad-layer.js";
import { updatedLayer } from "./updated-layer.js";

export const opensFile =
	(path: string): TOpensForUpdate =>
	async (definitions, context, stated = definitions) => {
		const domains = mapDefinitionsToDomains(definitions, resolveOrigin);
		const declared = Object.values(mapDefinitionsToDomains(stated, resolveOrigin));
		const opts = { path, wal: true, disposable: false, bound: 100_000, shapes: storedShapes(declared) };
		const layer = await updatedLayer(SqliteQuadLayer.forUpdate(opts), domains, { ...context, definitions: declared });
		return { store: new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(domains), undefined, layer), close: () => Promise.resolve(layer.close()) };
	};

const [, entry, path, parcel] = process.argv;
if (entry?.endsWith("killed.mjs") && path !== undefined)
	await opensFile(path)(
		withSuiteTypes([DECLARED]),
		updateContext(killedAt(Number(parcel)), () => undefined),
	);
