import { describeConfinedReads } from "@haibun/logic/test/confined-reads-conformance.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import { GRAPH_SOURCE_READS } from "./test/graph-source-reads.js";

describeConfinedReads("over the graph this instance holds", { steppers: [GraphSourceStepper], calls: GRAPH_SOURCE_READS, ofOtherTypes: [] });
