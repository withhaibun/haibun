/**
 * viewQuery: the single, schema-validated source of truth for the URL-hash view/query state: the
 * type, text search, sort, pagination, access level, and the class expression that shu-graph-query and
 * the actions bar share. One signal per param, held by the page (so every importer on the page
 * shares one instance); reading `.get()` inside a lit render() auto-subscribes the view via the
 * SignalWatcher base. The URL hash is the durable store: `hydrate()` reads it at boot and on
 * back/forward, `set()` writes it back, so a reload restores the view.
 *
 * FAIL-FAST: every param is validated by {@link ViewQuerySchema}. A malformed enum / non-integer
 * offset throws rather than silently resetting (without `|| default` or
 * `parseInt || 0`). The schema is the contract.
 *
 * SCOPE: this owns the QUERY params (label, q, sort, group, order, offset, access, x, layout). The pane params
 * (col, active) and the Unification view's deep-links (u-goal, u-waypoint) are still the pane machine's and
 * the Unification view; `set()` merges its params over the live hash so those survive untouched,
 * letting them be migrated into this store incrementally.
 */
import * as z from "zod";
import { AccessQuery, AccessQueryLevelSchema, IndexLayoutSchema } from "@haibun/core/lib/domains/resources.js";
import { SortOrderSchema } from "@haibun/core/lib/quad-types.js";

export type TAccessQueryLevel = z.infer<typeof AccessQueryLevelSchema>;

/** The query-owned hash params, each validated; `null` means absent. */
export const ViewQuerySchema = z.object({
	label: z.string().min(1).nullable().default(null).describe("Type"),
	q: z.string().min(1).nullable().default(null).describe("Search"),
	sort: z.string().min(1).nullable().default(null).describe("Order by"),
	/** The sortable field the index groups its records by: the read orders by it, and the table heads each run of one value. */
	group: z.string().min(1).nullable().default(null).describe("Group by"),
	order: SortOrderSchema.default("desc").describe("Direction"),
	offset: z.number().int().nonnegative().default(0),
	access: AccessQueryLevelSchema.default(AccessQuery.all),
	/** The class expression the records are members of, in Manchester syntax, which the instance reads. */
	x: z.string().min(1).nullable().default(null).describe("Class expression"),
	/** The layout the reader chose for the index. Null shows the type's declared layout. */
	layout: IndexLayoutSchema.nullable().default(null).describe("Layout"),
});
export type TViewQuery = z.infer<typeof ViewQuerySchema>;

export const QUERY_PARAMS = ["label", "q", "sort", "group", "order", "offset", "access", "x", "layout"] as const;
