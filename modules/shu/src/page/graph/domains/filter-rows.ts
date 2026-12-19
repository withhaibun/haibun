/**
 * The graph filter's rows and its chips' options, declared as data: the order a reader reads the rows in, the term each row's name column
 * states, which type a type chip states as selected, and which count each chip states. The filter renders each row through one chip row, so
 * reordering the rows or changing an option is an edit here.
 */
import { FILTER_TERM } from "../../../domains/filter-terms.js";
import { CHIP_COUNT, type TChipCount } from "../../../domains/chip-states.js";

/** The filter's rows: the search and the tools, the classes, the groups of types a view hides, the properties, and the settings of the sample. */
export const FILTER_ROW = { tools: "tools", types: "types", groups: "groups", properties: "properties", settings: "settings" } as const;
export type TFilterRow = (typeof FILTER_ROW)[keyof typeof FILTER_ROW];

/** The controls of a row that holds controls rather than chips, in the order a reader reads them: those that lead the row, and those that stand
 *  at its right end. Each key names a control the filter builds; the row's declaration alone states which trail. */
export const FILTER_ROW_CONTROLS: Partial<Record<TFilterRow, { leading: readonly string[]; trailing: readonly string[] }>> = {
	[FILTER_ROW.tools]: { leading: ["words"], trailing: ["showOnly", "clearQueries"] },
	[FILTER_ROW.settings]: { leading: ["schema", "perTypeLimit", "activity"], trailing: ["quads"] },
};

/** The row of the view's own settings, which the host fills through the filter's `view-settings` slot. It is not one of `FILTER_ROWS`, since the
 *  page above determines what it holds; it takes the same layout as every chip row, and the filter hides it while the slot is empty. */
export const FILTER_VIEW_ROW: { label: string; about: string } = {
	label: "view",
	about: "Settings of the view itself, not of the records: what it keeps in place, and what else it shows.",
};

/** The rows in the order a reader reads them, each with the name its name column states, the IRI of the standard term it is named by where
 *  one names it, and what it holds and what its chips' count counts, which its name shows on hover and focus. */
export const FILTER_ROWS: readonly { row: TFilterRow; label: string; iri?: string; about: string }[] = [
	{ row: FILTER_ROW.tools, label: "search", about: "Find records by their words, show one type alone, or clear every field that narrows a type." },
	{
		...FILTER_TERM.types,
		row: FILTER_ROW.types,
		about: "The classes of the records in the graph. shown/total: how many records of each class the graph shows, out of those it loaded.",
	},
	{
		...FILTER_TERM.groups,
		row: FILTER_ROW.groups,
		about:
			"Groups of types that a view hides until a reader shows them. Each type's topology declares its group. shown/total: how many types of each group the graph shows, out of those it loaded.",
	},
	{
		...FILTER_TERM.properties,
		row: FILTER_ROW.properties,
		about: "The predicates of the statements in the graph. shown/total: how many statements of each predicate the graph shows, out of those it loaded.",
	},
	{ row: FILTER_ROW.settings, label: "sample", about: "How many records of each class the graph loads, and from what period." },
];

/** Returns what a row's name shows on hover: what the row holds, and the IRI of the standard term it is named by. */
export const aboutRow = ({ about, iri }: { about: string; iri?: string }): string => (iri === undefined ? about : `${about} ${iri}`);

/** What a type chip states as selected: the type of the record the page's shared selection is on, or the type the index states as its subject. */
export const SELECTED_FOLLOWS = { selection: "selection", subject: "subject" } as const;
export type TSelectedFollows = (typeof SELECTED_FOLLOWS)[keyof typeof SELECTED_FOLLOWS];

/** The filter's chip options: a type chip is selected where the page's selection is on a record of its type, and each chip states how many
 *  of its records the graph draws of how many it stands for. */
export const FILTER_CHIPS: { selectedFollows: TSelectedFollows; countShows: TChipCount } = { selectedFollows: SELECTED_FOLLOWS.selection, countShows: CHIP_COUNT.drawnOfTotal };
