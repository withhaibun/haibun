import { QUOTED_SPAN } from "../steps/domains/quoted-term.js";

/** A CURIE whose identifier is a quoted term, as `Domain:"report.txt"`, and the path after it. */
const QUOTED_CURIE = new RegExp(String.raw`^([A-Za-z][\w-]*:${QUOTED_SPAN})(?:\.(.+))?$`);

/** Returns the base a term such as `result.total` names, and the segments of the path after it. */
export function parseDotPath(term: string): { baseName: string; pathSegments: string[] } {
	// A CURIE's quoted identifier holds dots, so its path starts at the first dot after the closing quote.
	const quoted = QUOTED_CURIE.exec(term);
	if (quoted?.[1] !== undefined) return { baseName: quoted[1], pathSegments: quoted[2] === undefined ? [] : quoted[2].split(".") };
	const idx = term.indexOf(".");
	if (idx === -1) return { baseName: term, pathSegments: [] };
	return { baseName: term.slice(0, idx), pathSegments: term.slice(idx + 1).split(".") };
}

/** Where a dot path stopped: the segments it read, the one the value there doesn't have, and the fields that value has. */
type TDotPathMiss = { at: string[]; missing: string; has: string[] };

/** What navigating a value by its path segments returned: the value at the path, or where the path stopped. */
export type TNavigateResult = { value: unknown; found: true } | { value: undefined; found: false; miss: TDotPathMiss };

/** Navigate into a runtime value using path segments. A path that names a field the value doesn't have states where it
 *  stopped. */
export function navigateValue(value: unknown, segments: string[]): TNavigateResult {
	let current = value;
	for (const [i, seg] of segments.entries()) {
		const fields = current !== null && typeof current === "object" ? current : undefined;
		if (!fields || !(seg in fields)) return { value: undefined, found: false, miss: { at: segments.slice(0, i), missing: seg, has: fields ? Object.keys(fields) : [] } };
		current = Reflect.get(fields, seg);
	}
	return { value: current, found: true };
}
