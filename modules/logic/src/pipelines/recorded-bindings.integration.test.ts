/** Who reads the values and the premises of a proof's records, over the store in memory. */
import { describeProofReaders, PROOF_READERS_STEPPERS } from "../test/proof-readers-conformance.js";

describeProofReaders("in memory", PROOF_READERS_STEPPERS);
