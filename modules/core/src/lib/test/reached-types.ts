import type { TReachedTypes } from "../actuality/domains/feature-trace.js";

/** The types of a feature that read and wrote no record of a persisted type. */
export const NO_TYPES: TReachedTypes = { used: [], generated: [] };
