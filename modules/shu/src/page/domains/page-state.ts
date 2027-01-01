/** The page's state that its views share: the strip's panes and the docked pane; and the details of the events its views send
 *  the page. */
import type { AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import * as z from "zod";

/** A pane in the column strip: its key in the active pane, the label a breadcrumb names, whether it is the query pane, and
 *  whether it is docked along the bottom of the page or laid out as a column. */
export type TStripPane = { key: string; label: string; query: boolean; docked: boolean };

/** The pane docked along the bottom of the page: its key, and whether it is open. */
export type TDockedPane = { key: string; open: boolean };

/** The title a record states, and the level it is recorded at. */
export type TTitleHeld = { readonly stated: string; readonly level: AccessLevel };

/** A breadcrumb a reader followed: the index of the pane it names. */
export const BreadcrumbNavSchema = z.object({ index: z.number().int().nonnegative() });
