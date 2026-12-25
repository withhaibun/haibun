/** Where a reader is on the page, which each entry of the browser's history keeps beside its address, so Back, Forward and a reload return the reader there. */
import * as z from "zod";

const EntryNumberSchema = z.number().int().nonnegative();

/** Where a reader is in a pane: what they set of it, such as its width, how far each part of it is scrolled, as a pixel or a row by the concern of the element
 *  that scrolls it, and whether the pane holds the focus. */
const PanePlaceSchema = z.object({ set: z.record(z.string(), z.unknown()), scrolled: z.record(z.string(), z.number().int().nonnegative()), focused: z.boolean() });
export type TPanePlace = z.infer<typeof PanePlaceSchema>;

/** Where a reader is in each pane, by the pane's id. */
const PlacesSchema = z.record(z.string(), PanePlaceSchema);
export type TPlaces = Readonly<z.infer<typeof PlacesSchema>>;

/** The places of a page that no entry returns a reader to. */
export const NO_PLACES: TPlaces = {};

/** What an entry of the browser's history holds: its number among the page's entries, and, as the page leaves for another document or a reload, where the reader
 *  was at each entry they left. */
export const HistoryEntrySchema = z.object({ entry: EntryNumberSchema, left: z.map(EntryNumberSchema, PlacesSchema) });
export type THistoryEntry = z.infer<typeof HistoryEntrySchema>;

/** A part of a pane that scrolls. */
export type TScrolledPart = {
	/** Returns how far the part is scrolled, or undefined where it follows its end, which a page returns to by itself. */
	at(): number | undefined;
	/** Scrolls the part to `place`, once it holds enough to scroll that far, unless the reader moves in it first. */
	put(place: number): void;
};
