/**
 * The layouts in which the index shows a type's records, and the layout of an address. A type shows as a table or as cards,
 * and as a thread where it has an edge that threads a record under another of its type (`threadEdgesOf`).
 */
import { DEFAULT_INDEX_LAYOUT, INDEX_LAYOUT, INDEX_LAYOUTS, type TIndexLayout } from "@haibun/core/lib/domains/resources.js";
import { threadEdgesOf, type THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";

/** The concern of the index's type, or undefined for a query of text across every type. */
type TIndexedType = Pick<THypermediaConcern, "label" | "edges" | "index"> | undefined;

/** Returns the layouts in which the index shows the records of `concern`'s type. */
export function availableLayouts(concern: TIndexedType): TIndexLayout[] {
	const threads = concern !== undefined && threadEdgesOf(concern).length > 0;
	return INDEX_LAYOUTS.filter((layout) => layout !== INDEX_LAYOUT.thread || threads);
}

/** The layout an address resolves to, or why the index doesn't show the type in the layout it names, with the layouts it shows. */
export type TResolvedLayout = { ok: true; layout: TIndexLayout } | { ok: false; reason: string; remedies: TIndexLayout[] };

/** Returns the layout the index shows `concern`'s type in: the one `requested` names, else the one the type opens in, where the index
 *  shows the type in it; else why it doesn't, with each layout it does. */
export function resolveLayout(requested: TIndexLayout | null, concern: TIndexedType): TResolvedLayout {
	const declared = concern?.index?.defaultLayout;
	const layout = requested !== null ? requested : declared === undefined ? DEFAULT_INDEX_LAYOUT : declared;
	const available = availableLayouts(concern);
	if (available.includes(layout)) return { ok: true, layout };
	const named = concern === undefined ? "these records" : `${concern.label} records`;
	return { ok: false, reason: `The index doesn't show ${named} as ${layout}. It shows them as ${available.join(" or ")}.`, remedies: available };
}
