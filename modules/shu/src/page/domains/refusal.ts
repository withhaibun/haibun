/**
 * A refusal as the page shows it (CA4D5): its cause in words, its remedy as data, and the id of the refused step's record
 * where actuality recorded it. A remedy is the site's, which includes a reference to open, a read again where the page
 * didn't reach the site, or the page's own addresses where the page refuses a query before it reads.
 */
import * as z from "zod";
import { FailedCallSchema, RemedySchema, StructuredRefusalSchema } from "@haibun/core/lib/rpc-wire.js";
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

const PageRemedySchema = z.union([
	RemedySchema,
	z.object({ do: z.literal("read-again") }),
	z.object({ do: z.literal(OPEN_ADDRESS), addresses: z.array(RemedyAddressSchema).min(1) }),
	z.object({ do: z.literal(FORGET_CACHED) }),
]);
export type TPageRemedy = z.infer<typeof PageRemedySchema>;

/** A refusal the site states, whose cause the page renders beside its remedy, or a failure, whose remedy may be the page's own. The page
 *  shows the refusal of a step and doesn't read the verdict that the site's response states. */
const WITHOUT_VERDICT = { verdict: true } as const;
export const PageRefusalSchema = z.union([StructuredRefusalSchema.omit(WITHOUT_VERDICT), FailedCallSchema.omit(WITHOUT_VERDICT).extend({ remedy: PageRemedySchema.optional() })]);
export type TPageRefusal = z.infer<typeof PageRefusalSchema>;

/** The remedy of a read that didn't reach the site. */
export const READ_AGAIN = { do: "read-again" } as const satisfies TPageRemedy;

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
