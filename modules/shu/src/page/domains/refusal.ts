/**
 * A refusal as the page shows it (CA4D5): its cause in words, its remedy as data, and the id of the refused step's record
 * where actuality recorded it. A remedy is the site's, which includes a reference to open, a read again where the page
 * didn't reach the site, or the page's own addresses where the page refuses a query before it reads.
 */
import * as z from "zod";
import { FailedCallSchema, OPEN_DECLARATION, REMEDY, RemedySchema, StructuredRefusalSchema } from "@haibun/core/lib/rpc-wire.js";
import { OPEN_REF } from "@haibun/core/lib/domains/references.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { PageConcernSchema } from "../../domains/concern-targets.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { recordOf, type TRecord } from "./current-subject.js";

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

/** The remedy of a failure that states none of its own, as an error of the page's code does: the page starts again, and reads again what it shows. A view that
 *  failed to read what it shows offers that read in its place (`refusedRead`). */
export const READ_PAGE = "read-page";
/** The remedy `READ_PAGE`, as a refusal holds it. */
export const PAGE_AGAIN = { do: READ_PAGE } as const;

/** The failed call a read again names: the step's method and the parameters the read called it with. */
export const FailedReadCallSchema = z.object({ method: StepMethodSchema, params: z.record(z.string(), z.unknown()) });
export type TReadAgainCall = z.infer<typeof FailedReadCallSchema>;

/** The read a read again re-calls: the site call that failed, as the step reference that links it, and where the read is the page's own
 *  of what it holds, which no site call names, the words that state what it reads. Work of the page's own that isn't a read states the words of the control that does it again. */
export const FailedReadSchema = z.union([
	z.object({ ref: z.object({ kind: z.literal("step"), target: FailedReadCallSchema }) }),
	z.object({ said: z.string().min(1) }),
	z.object({ does: z.string().min(1) }),
]);

/** The remedy that reads `reads` again; its schema rejects a read again that names no read. */
export const ReadAgainSchema = z.object({ do: z.literal(READ_AGAIN_DO), reads: FailedReadSchema });
export type TReadAgainRemedy = z.infer<typeof ReadAgainSchema>;

export const PageRemedySchema = z.union([
	RemedySchema,
	ReadAgainSchema,
	z.object({ do: z.literal(OPEN_ADDRESS), addresses: z.array(RemedyAddressSchema).min(1) }),
	z.object({ do: z.literal(FORGET_CACHED) }),
	z.object({ do: z.literal(READ_PAGE) }),
]);
export type TPageRemedy = z.infer<typeof PageRemedySchema>;

/** A refusal the site states, whose cause the page renders beside its remedy, or a failure, whose remedy may be the page's own. It states a verdict where a step
 *  judged a statement, and none where nothing was judged, as where the gate refuses a call, a form is invalid, or a read doesn't reach the site. */
const VERDICT_WHERE_STATED = { verdict: true } as const;
/** The actions the call of an act requires, where it was refused before its step ran, so the act changed nothing. */
const UNRUN = { unrun: z.array(ActionSchema).optional() };
export const PageRefusalSchema = z.union([
	StructuredRefusalSchema.partial(VERDICT_WHERE_STATED).extend(UNRUN),
	FailedCallSchema.partial(VERDICT_WHERE_STATED).extend({ remedy: PageRemedySchema, ...UNRUN }),
]);
export type TPageRefusal = z.infer<typeof PageRefusalSchema>;

/** The remedies a page performs without a site: it opens an address or a reference of its own, or a declaration's source, names a field, or names a time. */
const NEEDS_NO_SITE: ReadonlySet<TPageRemedy["do"]> = new Set([OPEN_ADDRESS, OPEN_DECLARATION, REMEDY.edit, REMEDY.wait, REMEDY.instruct, OPEN_REF]);

/** Whether `remedy` calls a site, or signs in at it or loads from it, which a page that carries a record of actuality has none of. The page's own read, which
 *  names no call, reads what the page holds. */
export const needsSite = (remedy: TPageRemedy): boolean => (remedy.do === READ_AGAIN_DO ? "ref" in remedy.reads : !NEEDS_NO_SITE.has(remedy.do));

/** The read each read-again remedy performs, by the remedy, which a refusal rebuilt from another keeps. */
const readsAgain = new WeakMap<TReadAgainRemedy, () => void>();

const performedBy = (remedy: TReadAgainRemedy, again: (() => void) | undefined): TReadAgainRemedy => {
	if (again !== undefined) readsAgain.set(remedy, again);
	return remedy;
};

/** The remedy that makes the failed site call `call` again, performed by `again` where the caller holds the function that makes it. */
export const readAgain = (call: TReadAgainCall, again?: () => void): TReadAgainRemedy =>
	performedBy(ReadAgainSchema.parse({ do: READ_AGAIN_DO, reads: { ref: { kind: "step", target: call } } }), again);

/** The remedy that reads the page's own read of what `said` states again, where no site call names the read, performed by `again`. */
export const readPageAgain = (said: string, again: () => void): TReadAgainRemedy => performedBy(ReadAgainSchema.parse({ do: READ_AGAIN_DO, reads: { said } }), again);

/** The remedy that does the page's own work again, by a control that reads `does`, performed by `again`. */
export const doPageAgain = (does: string, again: () => void): TReadAgainRemedy => performedBy(ReadAgainSchema.parse({ do: READ_AGAIN_DO, reads: { does } }), again);

// U-DECISION: a read again performs the read it names, and only the read itself can be made again, so the load path notes the refusal
// it fails with rather than every view wiring its control to its own read.
/** Notes that `again` performs the read-again remedy of `refusal`, where it has one. Returns `refusal`, so a read notes its refusal as it builds one. */
export function noteReadAgain<R extends TPageRefusal>(refusal: R, again: () => void): R {
	if (refusal.remedy.do === READ_AGAIN_DO) performedBy(refusal.remedy, again);
	return refusal;
}

/** What the read again of a failed read reads, where the failure names no call and no read of its own. */
export const WHAT_A_VIEW_SHOWS = "what this view shows";

/** Whether `refusal` states no remedy of its own: its remedy starts the page again, or calls the step that failed again. */
export const isUnexplained = ({ remedy }: TPageRefusal): boolean => remedy.do === READ_PAGE || remedy.do === REMEDY.again;

/** Returns the refusal of a view's read with the remedy it states, or with the read again where the failure states none of its own or another call of its step. `again`
 *  makes the read, so a failed write, which its control would repeat under the name of a read, isn't passed here. */
export const refusedRead = (refusal: TPageRefusal, again: () => void): TPageRefusal =>
	isUnexplained(refusal) ? { ...refusal, remedy: readPageAgain(WHAT_A_VIEW_SHOWS, again) } : noteReadAgain(refusal, again);

/** Returns the refusal of the first of `reads` that was refused, whose remedy `again` performs, or undefined where none was, for a view that shows what
 *  several reads returned and the refusal of one of them beside it. */
export function refusalAmong(reads: Iterable<{ ok: true } | { ok: false; refusal: TPageRefusal }>, again: () => void): TPageRefusal | undefined {
	for (const read of reads) if (!read.ok) return refusedRead(read.refusal, again);
	return undefined;
}

/** The function that performs `remedy`, where one is noted. */
export const readAgainOf = (remedy: TReadAgainRemedy): (() => void) | undefined => readsAgain.get(remedy);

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

/** Returns the record `refusal` states that the instance doesn't hold, or undefined for any other refusal. */
export function unheldRecordOf(refusal: TPageRefusal | undefined): TRecord | undefined {
	const refused = refusal !== undefined && "refused" in refusal ? refusal.refused : undefined;
	return refused?.cause === REFUSAL_CAUSE.unheld ? recordOf(refused.ref) : undefined;
}

/** A refusal thrown to the reader's view, which draws the refusal with its remedy. */
export class PageRefused extends Error {
	constructor(readonly refusal: TPageRefusal) {
		super(refusal.error);
		this.name = "PageRefused";
	}
}

/** A record the device cached that a row of actuality doesn't read, refused with the remedy that deletes the device's cache of
 *  the actuality, since the record stays cached until the cache is deleted. */
export class CachedRecordRefused extends PageRefused {
	constructor(error: string) {
		super({ error, remedy: { do: FORGET_CACHED } });
	}
}
