/** A waypoint's outcome as a pattern: a placeholder that doesn't name a domain takes a waypoint argument. */
import { DOMAIN_STATEMENT, DOMAIN_TITLE, DOMAIN_UNIVERSAL, DOMAIN_WAYPOINT_ARGUMENT } from "../../domains/domains.js";
import { WAYPOINT_OUTCOME_PARAM } from "./waypoint-call.js";
/** The part of a waypoint line that states its proof. */
export const WAYPOINT_PROOF_PART = "proof";
/** The pattern of a waypoint line that states its outcome and its proof. */
export const WAYPOINT_WITH_PROOF_PATTERN = `waypoint {${WAYPOINT_OUTCOME_PARAM}: ${DOMAIN_TITLE}} with {${WAYPOINT_PROOF_PART}: ${DOMAIN_STATEMENT}}`;
/** The part of a universal rule's line that states the rule. */
export const UNIVERSAL_PART = "universal";
/** The pattern of a universal rule's line, `for every {x: D} where B, H`. */
export const UNIVERSAL_PATTERN = `for every {${UNIVERSAL_PART}: ${DOMAIN_UNIVERSAL}}`;
/** A waypoint's outcome, and its proof where its line states one. */
export type TWaypointDeclared = { outcome: string; proof?: string };
/** The pattern of a waypoint line that states its outcome alone. */
export const WAYPOINT_LABEL_PATTERN = `waypoint {${WAYPOINT_OUTCOME_PARAM}: ${DOMAIN_TITLE}}`;

/** Returns the pattern of the waypoint outcome `outcome`, in which each placeholder that doesn't name a domain takes a waypoint argument. */
export const waypointPattern = (outcome: string): string => outcome.replace(/\{([^}:]+)\}/g, (_, name: string) => `{${name}: ${DOMAIN_WAYPOINT_ARGUMENT}}`);
