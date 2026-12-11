/**
 * The graph filter's rows and its chips' options, declared as data: the order a reader reads the rows in, the term each row's name column
 * states, which type a type chip states as selected, and which count each chip states. The filter renders each row through one chip row, so
 * reordering the rows or changing an option is an edit here.
 */
import { FILTER_TERM, type TTerm } from "../../../domains/filter-terms.js";
import { CHIP_COUNT, type TChipCount } from "../../../domains/chip-states.js";

/** The filter's rows: the search and the tools, the classes, the groups of types a view hides, the properties, and the settings of the sample. */
export const FILTER_ROW = { tools: "tools", types: "types", groups: "groups", properties: "properties", settings: "settings" } as const;
export type TFilterRow = (typeof FILTER_ROW)[keyof typeof FILTER_ROW];

/** The rows in the order a reader reads them, each with the term its name column states. A row of controls that each name themselves states
 *  no term, and its name column stays empty, so its controls start at the column every row's content starts at. */
export const FILTER_ROWS: readonly { row: TFilterRow; term?: TTerm }[] = [
	{ row: FILTER_ROW.tools },
	{ row: FILTER_ROW.types, term: FILTER_TERM.types },
	{ row: FILTER_ROW.groups, term: FILTER_TERM.groups },
	{ row: FILTER_ROW.properties, term: FILTER_TERM.properties },
	{ row: FILTER_ROW.settings },
];

/** What a type chip states as selected: the type of the record the page's shared selection is on, or the type the index states as its subject. */
export const SELECTED_FOLLOWS = { selection: "selection", subject: "subject" } as const;
export type TSelectedFollows = (typeof SELECTED_FOLLOWS)[keyof typeof SELECTED_FOLLOWS];

/** The filter's chip options: a type chip is selected where the page's selection is on a record of its type, and each chip states how many
 *  of its records the graph draws of how many it stands for. */
export const FILTER_CHIPS: { selectedFollows: TSelectedFollows; countShows: TChipCount } = { selectedFollows: SELECTED_FOLLOWS.selection, countShows: CHIP_COUNT.drawnOfTotal };
