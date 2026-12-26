import { describeConfinedReads } from "@haibun/logic/test/confined-reads-conformance.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import { GRAPH_SOURCE_READS } from "./test/graph-source-reads.js";

// The unification's goals start from the record only where a step of the host takes one of its type, and none here does.
describeConfinedReads("over the graph this instance holds", { steppers: [GraphSourceStepper], calls: GRAPH_SOURCE_READS, ofOtherTypes: ["LogicStepper-showUnification"] });
