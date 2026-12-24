/** The address of the record of the waypoints a feature uses and establishes, which the feature's path names. */
import { FEATURE_WAYPOINTS_LABEL } from "@haibun/core/lib/actuality/domains/feature-waypoints.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";

export const featureAddress = (path: string): TIndividualAddress => ({ persistedAs: FEATURE_WAYPOINTS_LABEL, id: path });
