/**
 * The quads a batch of events announces, and the types it states a written record of, which a live view compares with the types it shows.
 */
import * as z from "zod";
import { isStepEnd } from "../../domains/protocol.js";
import { SEQ_PATH_LABEL } from "../../domains/resources.js";
import { QuadSchema, RemovalObservationFieldsSchema, type TQuad, type TRemoved } from "../domains/quad-types.js";

/** A quad observation event: a json artifact whose json holds the quads of the fields and edges one unit a store committed changed. */
const QuadObservationSchema = z.object({
	kind: z.literal("artifact"),
	artifactType: z.literal("json"),
	json: z.object({
		quadObservation: z.object({
			timestamp: z.number(),
			quads: z.array(z.object({ ...QuadSchema.shape, subject: z.string().min(1), predicate: z.string().min(1), namedGraph: z.string().min(1) })),
		}),
	}),
});

/** The quads a batch of events announces, in the order of the events and of each unit's changes. An event that isn't a quad
 *  observation doesn't announce a quad. */
export function extractQuadsFromEvents(events: Record<string, unknown>[]): TQuad[] {
	return events.flatMap((event) => {
		const observed = QuadObservationSchema.safeParse(event);
		return observed.success ? observed.data.json.quadObservation.quads : [];
	});
}

/** A removal event: a json artifact whose json names what one removal took from a store. */
const RemovalObservationSchema = z.object({ kind: z.literal("artifact"), artifactType: z.literal("json"), json: z.object({ removalObservation: RemovalObservationFieldsSchema }) });

/** The records and edges a batch of events states as removed, in the order of the events. */
export function extractRemovalsFromEvents(events: Record<string, unknown>[]): TRemoved[] {
	return events.flatMap((event) => {
		const observed = RemovalObservationSchema.safeParse(event);
		return observed.success ? observed.data.json.removalObservation.removed : [];
	});
}

/** The types a batch of events states a written record of: the type of each quad it announces, and a step's record for a step that ends,
 *  whose end states the write of its record where the store doesn't announce its writes. */
export const typesWritten = (events: Record<string, unknown>[]): ReadonlySet<string> =>
	new Set([...extractQuadsFromEvents(events).map(({ namedGraph }) => namedGraph), ...(events.some(isStepEnd) ? [SEQ_PATH_LABEL] : [])]);
