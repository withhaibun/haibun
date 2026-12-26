/** The borders a map or a globe draws: those of ISO 3166, or none. The lines are in `world-borders.ts`, which only a view that draws them loads. */
export const ISO_BORDERS = "ISO" as const;
/** The choice that draws no border and keeps the coast. */
export const NO_BORDERS = "NONE" as const;
export const BORDER_CHOICES = [ISO_BORDERS, NO_BORDERS] as const;
export type TBorderChoice = (typeof BORDER_CHOICES)[number];

/** What a reader reads of each choice of borders. */
export const BORDER_LABELS: Readonly<Record<TBorderChoice, string>> = { [ISO_BORDERS]: "ISO", [NO_BORDERS]: "none" };
