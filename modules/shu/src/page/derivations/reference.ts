/**
 * What the page states of a record the instance holds only as a reference: the cause a read returns names the records that refer to it, the
 * document that declares it, and whether the feature that read the link still runs. A view draws it with `referenceTpl`, as a state of the
 * record, since no call failed.
 */
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { individualRemedy, typeCollectionRemedy } from "@haibun/core/lib/domains/references.js";
import { REFUSAL_CAUSE, type TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import { parseRecordName, SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import { isProjectionKey, type TQuad, type TQuadEdge } from "@haibun/core/lib/quad-types.js";
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";
import type { TOpenRef } from "@haibun/core/lib/rpc-wire.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { referenceOf } from "./record-fields.js";

/** The property of a graph's reference node that holds the cause its read states. */
export const REFERENCE_CAUSE_FIELD = "_referenceCause";

/** Returns the cause of `refusal` where it states a record that others name or a document declares, or undefined for any other refusal. A record nothing names is
 *  absent, not a reference, so its read is a refusal. */
export function referenceCauseOf(refusal: TPageRefusal | undefined): TUnheldCause | undefined {
	const refused = refusal !== undefined && "refused" in refusal ? refusal.refused : undefined;
	return refused?.cause === REFUSAL_CAUSE.unheld && (refused.namedBy !== undefined || refused.definedBy !== undefined) ? refused : undefined;
}

/** Returns the records that `edges` reach and the store holds only as references, by `recordKey`. A read states such a target by its `@id` and its `@type`
 *  alone, and a record with its fields. A read leaves out an edge to a record its caller may not read, so none of these is a confidential record. */
export const unheldTargets = (edges: readonly Pick<TQuadEdge, "target">[]): ReadonlySet<string> =>
	new Set(
		edges.flatMap(({ target }) => {
			const named = Object.keys(target).every(isProjectionKey) ? referenceOf(target)?.name : undefined;
			return named === undefined ? [] : [recordKey(named)];
		}),
	);

/** The remedy of a reference: it opens the File of the document that declares the record, whose links offer the step that reads it, or, where
 *  no link names a document, the type's records, where the record is created. */
export const referenceRemedy = ({ ref, definedBy }: TUnheldCause): TOpenRef =>
	definedBy === undefined ? typeCollectionRemedy(ref.persistedAs) : individualRemedy(definedBy.record);

/** The document whose declaration the link that names the record names, and whether the instance holds it, or undefined where no link names
 *  one. A view reads it here, since the cause's `definedBy` isn't a record's field of that name. */
export const declaringDocument = ({ definedBy }: TUnheldCause): TUnheldCause["definedBy"] => definedBy;

/** Whether a later step of the feature that read the link may still write the record. */
export const mayArrive = ({ definedBy }: TUnheldCause): boolean => definedBy?.featureRuns === true;

/** Whether `subject` is the record of a feature's level, whose path names its scenario 0 and no step. */
const isFeatureRecord = (subject: string): boolean => {
	const path = parseRecordName(subject)?.path;
	return path?.length === 3 && path[2] === 0;
};

/** Whether `quads` state the end of a feature, after which a cause whose record may still arrive is read again. */
export const endsFeature = (quads: readonly TQuad[]): boolean =>
	quads.some(({ namedGraph, predicate, subject }) => namedGraph === SEQ_PATH_LABEL && predicate === SEQ_PATH_FIELD.endedAtTime && isFeatureRecord(subject));
