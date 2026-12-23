/**
 * The variables a step set, read from the variables' records.
 */
import { EDGE } from "@haibun/core/lib/domains/resources.js";
import { SHARED_GRAPH, type TGraphQueryInput } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { VARIABLE_FIELD } from "@haibun/core/lib/records/domains/variables.js";

/** One variable a step set: its name, the value its record holds, and the type of its record. */
export type TVariableSet = { name: string; value: unknown; graph: string };

/** Returns the variables whose records are `vertices`. */
export const variablesOf = (vertices: readonly Readonly<Record<string, unknown>>[]): TVariableSet[] =>
	vertices.map((vertex) => ({ name: String(vertex[VARIABLE_FIELD.name]), value: vertex[VARIABLE_FIELD.value], graph: SHARED_GRAPH }));

/** The query of the variables the step record `step` set, by the edge each variable's record holds to the steps that set it. */
export const variablesSetBy = (step: TRecordName): Pick<TGraphQueryInput, "label" | "references"> => ({ label: SHARED_GRAPH, references: { ...step, via: [EDGE.wasGeneratedBy] } });
