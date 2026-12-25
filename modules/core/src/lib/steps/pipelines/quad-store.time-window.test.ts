/** Core's store of quads holds the records of a window of time by the specification every store runs. */
import { ACCESS_BROADEST_FIRST } from "../../domains/resources.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { TEST_LEVELS } from "../../test/declared-types.js";
import { describeTimeWindow } from "../../test/time-window-conformance.js";
import { newStoreChain, QuadStore } from "./quad-store.js";

const declared = (type: string) => ({ type, levels: ACCESS_BROADEST_FIRST });

describeTimeWindow("in memory", (domains) => new QuadStore(newStoreChain(), { ...TEST_LEVELS, declared }, () => readDeclarationsOf(domains)), { accesses: true });
