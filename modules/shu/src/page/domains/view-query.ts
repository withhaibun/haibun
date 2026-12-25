/**
 * The page's query: the type, the text search, the order, the page of records, the access level and the class expression that the index and
 * the actions bar share. The route holds these parameters among its own (`domains/route.ts`), so this schema is their one contract: a
 * malformed value is refused, never replaced by a default.
 */
import * as z from "zod";
import { AccessQuery, AccessQueryLevelSchema, IndexLayoutSchema } from "@haibun/core/lib/domains/resources.js";
import { SortOrderSchema } from "@haibun/core/lib/quad-types.js";

export type TAccessQueryLevel = z.infer<typeof AccessQueryLevelSchema>;

/** The query's parameters, each validated; `null` is the value of one an address leaves out. */
export const ViewQuerySchema = z.object({
	label: z.string().min(1).nullable().default(null).describe("Type"),
	q: z.string().min(1).nullable().default(null).describe("Search"),
	sort: z.string().min(1).nullable().default(null).describe("Order by"),
	/** The sortable field the index groups its records by: the read orders by it, and the table heads each run of one value. */
	group: z.string().min(1).nullable().default(null).describe("Group by"),
	order: SortOrderSchema.default("desc").describe("Direction"),
	offset: z.coerce.number().int().nonnegative().default(0),
	access: AccessQueryLevelSchema.default(AccessQuery.all),
	/** The class expression the records are members of, in Manchester syntax, which the instance reads. */
	x: z.string().min(1).nullable().default(null).describe("Class expression"),
	/** The layout the reader chose for the index. Null shows the type's declared layout. */
	layout: IndexLayoutSchema.nullable().default(null).describe("Layout"),
});
export type TViewQuery = z.infer<typeof ViewQuerySchema>;

/** The query's parameters, in the order an address states them. */
export const QUERY_PARAMS = Object.keys(ViewQuerySchema.shape) as (keyof TViewQuery)[];
