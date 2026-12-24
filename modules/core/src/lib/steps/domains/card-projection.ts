/**
 * The card a page of records carries for each record where the index presents the page as cards (`present: "card"`): an excerpt of
 * the record's body, the records its card edges reach with their titles, the records it threads under, and the counts of the
 * records that reach it. A card page holds at most `MAX_CARD_PAGE_ROWS` records, so the joins its cards take stay bounded.
 */
import * as z from "zod";
import { webOriginOf } from "../../domains/web-address.js";

/** How a read presents its page: as rows of fields, or as a card for each record. */
export const READ_PRESENTATION = { row: "row", card: "card" } as const;
export const ReadPresentationSchema = /* @__PURE__ */ z.enum([READ_PRESENTATION.row, READ_PRESENTATION.card]);

/** The most records a card page holds, since each record's card joins its body, its reached records and its tallies. */
export const MAX_CARD_PAGE_ROWS = 100;
/** The most records a card states that its record threads under. A card that reaches more states that it holds the first ones. */
export const MAX_CARD_PARENTS = 10;
/** The most groups of one grouped tally. A tally whose records hold more values states that it holds the largest groups. */
export const MAX_TALLY_BUCKETS = 20;

/** The key under which a record of a card page carries its card. */
export const CARD_KEY = "_card";

/** The start of a record's body: its text up to the type's preview length, its media type, whether the text runs on, and the
 *  characters the whole text holds. */
export const CardBodyExcerptSchema = /* @__PURE__ */ z
	.object({ text: z.string(), mediaType: z.string(), truncated: z.boolean(), totalChars: z.number().int().nonnegative() })
	.strict();

/** A record a card edge reaches, which the caller reads or the store holds only a reference to: its id, its type, its title, and the origin of
 *  its address where it has one. A reference is titled by its id. */
export const CardRefTargetSchema = /* @__PURE__ */ z
	.object({
		id: z.string(),
		persistedAs: z.string(),
		displayLabel: z.string(),
		// The page links the origin, so it is the origin of a web address, and a server can't state a link of another scheme.
		origin: z
			.string()
			.refine((origin) => webOriginOf(origin) === origin, "a card's origin is the origin of a web address")
			.optional(),
	})
	.strict();

/** A record the card's record threads under: its id, its type, the edge that reaches it, and its title. */
export const CardThreadParentSchema = /* @__PURE__ */ z
	.object({ id: z.string(), persistedAs: z.string(), rel: z.string(), edgeLabel: z.string(), displayLabel: z.string() })
	.strict();

/** One group of a grouped tally: the value its records hold, how many hold it, and the caller's own record of the group. */
export const CardTallyBucketSchema = /* @__PURE__ */ z.object({ key: z.string(), count: z.number().int().nonnegative(), mineId: z.string().optional() }).strict();

/** The records of one tally that reach the card's record: how many, whether its groups stop at `MAX_TALLY_BUCKETS`, the caller's
 *  own record, and the groups where the tally groups its records. */
export const CardTallySchema = /* @__PURE__ */ z
	.object({
		total: z.number().int().nonnegative(),
		saturated: z.boolean().optional(),
		mineId: z.string().optional(),
		buckets: z.array(CardTallyBucketSchema).max(MAX_TALLY_BUCKETS).optional(),
	})
	.strict();

/** A record's card. */
export const CardProjectionSchema = /* @__PURE__ */ z
	.object({
		body: CardBodyExcerptSchema.optional(),
		refs: z.record(z.string(), z.array(CardRefTargetSchema)),
		threadParents: z.array(CardThreadParentSchema).max(MAX_CARD_PARENTS).optional(),
		threadParentsTruncated: z.boolean().optional(),
		tallies: z.record(z.string(), CardTallySchema).optional(),
	})
	.strict();
export type TCardProjection = z.infer<typeof CardProjectionSchema>;
