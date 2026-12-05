/** The page's state that its views share: the strip's panes and the docked pane; and the details of the events its views send
 *  the page. */
import * as z from "zod";

/** A pane in the column strip: its key in the active pane, the label a breadcrumb names, whether it is the query pane, and
 *  whether it is docked along the bottom of the page or laid out as a column. */
export type TStripPane = { key: string; label: string; query: boolean; docked: boolean };

/** The pane docked along the bottom of the page: its key, and whether it is open. */
export type TDockedPane = { key: string; open: boolean };

/** A search a view sets for the page's query: whether a reader asked for it, and the level it reads at where the view states it.
 *  The Index settings write the type and its filters to the view query. */
export const FilterChangeSchema = z.object({ asked: z.boolean(), readLevel: z.string().optional() }).strict();

/** A breadcrumb a reader followed: the index of the pane it names. */
export const BreadcrumbNavSchema = z.object({ index: z.number().int().nonnegative() });
