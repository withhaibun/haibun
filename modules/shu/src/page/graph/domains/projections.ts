/** The projections a flat map is drawn in, which a reader chooses among. A projection of the whole world distorts areas, shapes or both. */
export const EQUIRECTANGULAR = "equirectangular" as const;
/** Every area in proportion (https://doi.org/10.1080/13658816.2018.1504949). */
export const EQUAL_EARTH = "equalEarth" as const;
/** Every angle as it is, with areas that grow toward the poles, as web maps draw the world. */
export const MERCATOR = "mercator" as const;
export const MAP_PROJECTIONS = [EQUIRECTANGULAR, EQUAL_EARTH, MERCATOR] as const;
export type TMapProjection = (typeof MAP_PROJECTIONS)[number];

/** What a reader reads of each projection. */
export const PROJECTION_LABELS: Readonly<Record<TMapProjection, string>> = { [EQUIRECTANGULAR]: "equirectangular", [EQUAL_EARTH]: "Equal Earth", [MERCATOR]: "Mercator" };
