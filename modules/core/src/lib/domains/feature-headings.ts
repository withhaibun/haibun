/** Structural headings recognized in feature and background files. */
export const FEATURE_HEADING = {
	feature: "Feature",
	scenario: "Scenario",
	pendingScenario: "Pending scenario",
	background: "Background",
	/** Opens a reusable block of steps that defines one or more waypoints. */
	wayfare: "Wayfare",
} as const;

/** Opens the line that names the backgrounds a feature includes. It is a step a waypoint's proof may state too, so it doesn't end a wayfare's block as a structural heading does. */
export const BACKGROUNDS_HEADING = "Backgrounds";

export const WAYPOINT_KEYWORD = "waypoint" as const;

/** Formats the heading line that opens a wayfare block, e.g. `Wayfare: Log in`. */
export const wayfareHeading = (title: string): string => `${FEATURE_HEADING.wayfare}: ${title}`;

/** Matches the heading line that opens a wayfare block (case-insensitive), capturing its title. */
export const WAYFARE_HEADING_LINE = new RegExp(`^${FEATURE_HEADING.wayfare}:\\s*(.*)$`, "i");

/** Matches the line that names the backgrounds a feature includes (case-insensitive, as its step's pattern is), capturing the names. */
export const BACKGROUNDS_HEADING_LINE = new RegExp(`^${BACKGROUNDS_HEADING}:\\s*(.*)$`, "i");

/** Matches any structural feature-file heading line (case-insensitive). */
export const FEATURE_HEADING_LINE = new RegExp(`^(${Object.values(FEATURE_HEADING).join("|")}):`, "i");

/** Matches structural headings in prose-rule checks. */
export const PROSE_FEATURE_HEADING = new RegExp(
	`^(?:${[FEATURE_HEADING.feature, FEATURE_HEADING.scenario, FEATURE_HEADING.wayfare, FEATURE_HEADING.background, BACKGROUNDS_HEADING].join("|")}):`,
);
