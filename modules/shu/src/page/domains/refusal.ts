/**
 * A refusal as the page shows it (CA4D5): its cause in words, its remedy as data, and the id of the refused step's record
 * where actuality recorded it. A remedy is the site's, which includes a reference to open, a read again where the page
 * didn't reach the site, or the page's own addresses where the page refuses a query before it reads.
 */
import * as z from "zod";
import { FailedCallSchema, RemedySchema, StructuredRefusalSchema } from "@haibun/core/lib/rpc-wire.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { PageConcernSchema } from "../../domains/concern-targets.js";

/** An address of the page a refused query offers in its place: what it opens, the address, and the page target
 *  that names it. */
export const RemedyAddressSchema = z.object({ label: z.string().min(1), href: z.string().min(1), concern: PageConcernSchema });
export type TRemedyAddress = z.infer<typeof RemedyAddressSchema>;

/** The remedy of a query the page refuses before it reads: one of the page's own addresses, each the page's state with the refused
 *  part replaced, such as the index of each type actuality holds, or the definition of each term the refusal names. */
export const OPEN_ADDRESS = "open-address";

/** The remedy of a record the device cached that doesn't state what every row of actuality states: the page deletes what the
 *  device caches of the actuality it reads, and reads actuality from the site again. */
export const FORGET_CACHED = "forget-cached";

/** A read that failed states the read it re-calls, so its reader presses a control that names what it performs. */
export const READ_AGAIN_DO = "read-again";

/** The failed call a read again names: the step's method and the parameters the read called it with. */
export const FailedReadCallSchema = z.object({ method: StepMethodSchema, params: z.record(z.string(), z.unknown()) });
export type TReadAgainCall = z.infer<typeof FailedReadCallSchema>;

/** The read a read again re-calls: the site call that failed, as the step reference that links it, and where the read is the page's own
 *  of what it holds, which no site call names, the words that state what it reads. */
export const FailedReadSchema = z.union([z.object({ ref: z.object({ kind: z.literal("step"), target: FailedReadCallSchema }) }), z.object({ said: z.string().min(1) })]);
export type TFailedRead = z.infer<typeof FailedReadSchema>;

/** The remedy that reads `reads` again; its schema rejects a read again that names no read. */
export const ReadAgainSchema = z.object({ do: z.literal(READ_AGAIN_DO), reads: FailedReadSchema });
export type TReadAgainRemedy = z.infer<typeof ReadAgainSchema>;

export const PageRemedySchema = z.union([
	RemedySchema,
	ReadAgainSchema,
	z.object({ do: z.literal(OPEN_ADDRESS), addresses: z.array(RemedyAddressSchema).min(1) }),
	z.object({ do: z.literal(FORGET_CACHED) }),
]);
export type TPageRemedy = z.infer<typeof PageRemedySchema>;

/** A refusal the site states, whose cause the page renders beside its remedy, or a failure, whose remedy may be the page's own. The page
 *  shows the refusal of a step and doesn't read the verdict that the site's response states. */
const WITHOUT_VERDICT = { verdict: true } as const;
export const PageRefusalSchema = z.union([StructuredRefusalSchema.omit(WITHOUT_VERDICT), FailedCallSchema.omit(WITHOUT_VERDICT).extend({ remedy: PageRemedySchema.optional() })]);
export type TPageRefusal = z.infer<typeof PageRefusalSchema>;

const remedyReads = new WeakMap<TReadAgainRemedy, () => void>();

/** Builds the remedy that calls the failed site call `call` again, binding `again` so `<shu-refusal>` performs it. */
export const readAgain = (call: TReadAgainCall, again: () => void): TReadAgainRemedy => {
	const remedy = ReadAgainSchema.parse({ do: READ_AGAIN_DO, reads: { ref: { kind: "step", target: call } } });
	remedyReads.set(remedy, again);
	return remedy;
};

/** Builds the remedy for a call-site error that doesn't hold its view's retry handler; callers rendering `<shu-refusal>` must attach
 *  the retry via `noteReadAgain`, or `<shu-refusal>` throws. */
export const unnotedReadAgain = (call: TReadAgainCall): TReadAgainRemedy => ReadAgainSchema.parse({ do: READ_AGAIN_DO, reads: { ref: { kind: "step", target: call } } });

/** Builds the remedy that reads the page's own read of what `said` states again, where no site call names the read, binding `again`. */
export const readPageAgain = (said: string, again: () => void): TReadAgainRemedy => {
	const remedy = ReadAgainSchema.parse({ do: READ_AGAIN_DO, reads: { said } });
	remedyReads.set(remedy, again);
	return remedy;
};

/** The words a read again names the read it re-calls by: the failed call's method, or the page's own read. */
export const failedReadSaid = ({ reads }: TReadAgainRemedy): string => ("ref" in reads ? reads.ref.target.method : reads.said);

const readAgains = new WeakMap<TPageRefusal, () => void>();

// U-DECISION: a read again performs the read it names, and only the read itself can be made again, so the load path notes the refusal
// it fails with rather than every view wiring its control to its own read. A refusal rebuilt from another loses that note, so the view
// that gives a refusal a read-again remedy of its own notes the rebuilt one as it builds it.
/** Notes that `again` reads what `refusal` refused to read again, so the refusal's read-again control performs that read. Returns
 *  `refusal`, so a read notes its refusal as it builds one. */
export function noteReadAgain<R extends TPageRefusal>(refusal: R, again: () => void): R {
	readAgains.set(refusal, again);
	return refusal;
}

/** The read that reads `refusal`'s refused read again, where the load or remedy that failed noted one. */
export const readAgainFor = (refusal: TPageRefusal): (() => void) | undefined =>
	readAgains.get(refusal) ?? (refusal.remedy?.do === READ_AGAIN_DO ? remedyReads.get(refusal.remedy) : undefined);

const failedReads = new WeakMap<Error, TReadAgainCall>();

/** Marks `err` with the call a read made that failed, so its refusal names it. Returns `err`. */
export function noteFailedRead<E extends Error>(err: E, call: { method: string; params: Record<string, unknown> | undefined }): E {
	const parsed = FailedReadCallSchema.safeParse({ method: call.method, params: call.params ?? {} });
	if (parsed.success) failedReads.set(err, parsed.data);
	return err;
}

/** The call `err` (or a cause of it) names a failed read, where it names one. */
export function failedReadOf(err: unknown): TReadAgainCall | undefined {
	for (let at: unknown = err; at instanceof Error; at = at.cause) {
		const call = failedReads.get(at);
		if (call !== undefined) return call;
	}
	return undefined;
}

/** A record the device cached that a row of actuality doesn't read, refused with the remedy that deletes the device's cache of
 *  the actuality, since the record stays cached until the cache is deleted. */
export class CachedRecordRefused extends Error {
	readonly refusal: TPageRefusal;
	constructor(error: string) {
		super(error);
		this.name = "CachedRecordRefused";
		this.refusal = { error, remedy: { do: FORGET_CACHED } };
	}
}
