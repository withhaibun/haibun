/** A waypoint's head as a pattern: a placeholder that doesn't name a domain takes a waypoint argument. */
import { DOMAIN_WAYPOINT_ARGUMENT } from "../../domains/domains.js";

/** Returns the pattern of the waypoint head `head`, in which each placeholder that doesn't name a domain takes a waypoint argument. */
export const waypointPattern = (head: string): string => head.replace(/\{([^}:]+)\}/g, (_, name: string) => `{${name}: ${DOMAIN_WAYPOINT_ARGUMENT}}`);
