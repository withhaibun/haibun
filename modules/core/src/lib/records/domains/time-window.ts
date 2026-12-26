/**
 * The window of time a read narrows its records to: the records written within it, by the time they were generated or by their valid time, or the records
 * that the store's callers accessed or read within it. A page of records, a count over them and a graph's sample each take one.
 */
import * as z from "zod";

/** What places a record in a window: when it was written, when a caller read or wrote it, or when a caller read it. */
export const WINDOW_BY = { written: "written", accessed: "accessed", read: "read" } as const;
/** The time by which a record is written within a window: when it was generated, or its valid time, when what it records happened (`validTimeFieldOf`). */
export const TIME_BASIS = { generated: "generated", valid: "valid" } as const;

/** An instant in any offset, held in UTC with its milliseconds, as a record's times are, so the two compare as text. */
const InstantSchema = z.iso.datetime({ offset: true }).overwrite((at) => new Date(at).toISOString());
/** The instants a window lies between, each of them within it. A window without one of them is open at that end. */
const EndsSchema = z.strictObject({ from: InstantSchema.optional(), to: InstantSchema.optional() });
export const WINDOW_BACKWARD = "a window of time runs forward: state a from that is no later than its to";
export const WINDOW_ENDLESS = "a window of when records were written states from, to or both: leave the window out of a read of every record";

export const TimeWindowSchema = z
	.discriminatedUnion("by", [
		EndsSchema.extend({ by: z.literal(WINDOW_BY.written), basis: z.enum(TIME_BASIS) }),
		EndsSchema.extend({ by: z.enum([WINDOW_BY.accessed, WINDOW_BY.read]) }),
	])
	.refine(({ from, to }) => from === undefined || to === undefined || from <= to, { error: WINDOW_BACKWARD })
	.refine(({ by, from, to }) => by !== WINDOW_BY.written || from !== undefined || to !== undefined, { error: WINDOW_ENDLESS });
export type TTimeWindow = z.infer<typeof TimeWindowSchema>;
/** The domain of a window a step's line states. */
export const DOMAIN_TIME_WINDOW = "time-window";
declare module "../../domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_TIME_WINDOW]: TTimeWindow;
	}
}
export type TTimeBasis = (typeof TIME_BASIS)[keyof typeof TIME_BASIS];
