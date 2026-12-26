// The store another instance serves, held to the same specification as the store it serves from: a satellite keeps its
// records in the main instance's store, so what a reader is given must not depend on which side holds them.
import { describeQuadStore } from "../../test/quad-store-conformance.js";
import { servedElsewhere } from "../../test/served-elsewhere.js";
import { describeTimeWindow } from "../../test/time-window-conformance.js";

const SERVED_ELSEWHERE = "served by another instance";
describeQuadStore(SERVED_ELSEWHERE, (domains) => servedElsewhere(domains), { nature: { apart: true } });
describeTimeWindow(SERVED_ELSEWHERE, (domains) => servedElsewhere(domains), { accesses: true });
