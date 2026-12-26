import { describe } from "vitest";
import { OPEN_TEST_LEVELS } from "../../test/declared-types.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import { readDeclarationsOf } from "../derivations/read-records.js";
import { runSpatialConformance } from "../../test/spatial-conformance.js";

describe("record-position", () => {
	runSpatialConformance("in-memory QuadStore", (domains) => Promise.resolve(new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(domains))));
});
