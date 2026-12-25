/** Runs the specification of a claim that a model took part in a record against core's in-memory store. */
import { newStoreChain, QuadStore } from "@haibun/core/lib/quad-store.js";
import { readDeclarationsOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { OPEN_TEST_LEVELS } from "@haibun/core/lib/test/declared-types.js";
import { EDITS_DOMAINS } from "@haibun/core/lib/test/store-edits-conformance.js";
import { describeModelDerivedClaims } from "../test/model-derived-conformance.js";

describeModelDerivedClaims("in memory", () =>
	Promise.resolve({ store: new QuadStore(newStoreChain(), OPEN_TEST_LEVELS, () => readDeclarationsOf(EDITS_DOMAINS)), domains: EDITS_DOMAINS }),
);
