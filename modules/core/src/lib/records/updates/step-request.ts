/** The update of the steps, from the shape they had before an activity's record could state the request it sent to another host. */
import { SEQ_PATH_FIELD } from "../../actuality/domains/seq-path.js";
import type { TRecordUpdate, TStoredDeclaration } from "../domains/record-updates.js";
import { TRACED_STEP } from "./feature-traces.js";

const { schema, topology } = TRACED_STEP;
const { [SEQ_PATH_FIELD.request]: _request, ...properties } = topology.properties;

/** The declaration of a step whose record states no request, from which an earlier update takes its own. */
export const STEP_WITHOUT_REQUEST = { topology: { ...topology, properties }, schema: schema.omit({ [SEQ_PATH_FIELD.request]: true }) } satisfies TStoredDeclaration;

export const updates: readonly TRecordUpdate[] = [
	{ outcome: "A step's record may state the request that its activity sent to another host", from: STEP_WITHOUT_REQUEST, next: (record) => record },
];
