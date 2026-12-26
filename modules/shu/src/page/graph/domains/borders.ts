/**
 * Whose borders a map or a globe draws. Countries state some borders differently, so a reader chooses the viewpoint, or draws no
 * border and keeps the coast. The lines are in `world-borders.ts`, which only a view that draws them loads.
 */

/** The choice that draws no border. */
export const NO_BORDERS = "NONE" as const;
/** Natural Earth's own viewpoint: who controls each side of a line. */
export const DEFAULT_BORDERS = "DEFAULT" as const;
/** The ISO 3166-1 codes of the regions whose viewpoint Natural Earth states. */
const REGIONS = [
	"AR",
	"BD",
	"BR",
	"CN",
	"DE",
	"EG",
	"ES",
	"FR",
	"GB",
	"GR",
	"ID",
	"IL",
	"IN",
	"IT",
	"JP",
	"KR",
	"MA",
	"NL",
	"NP",
	"PK",
	"PL",
	"PS",
	"PT",
	"RU",
	"SA",
	"SE",
	"TR",
	"TW",
	"UA",
	"US",
	"VN",
] as const;
const BORDER_VIEWPOINTS = [DEFAULT_BORDERS, "ISO", ...REGIONS] as const;
export type TBorderViewpoint = (typeof BORDER_VIEWPOINTS)[number];
export const BORDER_CHOICES = [NO_BORDERS, ...BORDER_VIEWPOINTS] as const;
export type TBorderChoice = (typeof BORDER_CHOICES)[number];

const NAMES: Partial<Record<TBorderChoice, string>> = { [NO_BORDERS]: "none", [DEFAULT_BORDERS]: "Natural Earth", ISO: "ISO 3166" };
const regionNames = new Intl.DisplayNames("en", { type: "region" });

/** Returns what a reader reads of a choice of borders, a region by its name. */
export const bordersLabel = (choice: TBorderChoice): string => NAMES[choice] ?? regionNames.of(choice) ?? choice;
