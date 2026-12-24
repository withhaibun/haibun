/** What the page states of the settings it stores. */
import type { TWindowSize } from "../domains/settings.js";

/** The report of fields stored for `tag` that its schema refuses, for the reason `cause`, as an earlier version of the element stored them. */
export const storedFieldsDiscarded = (tag: string, cause: string): string =>
	`the fields stored for <${tag}> don't match its schema (${cause}), so the page removed them and uses its own settings.`;

/** Returns how many rows a windowed read returns. */
export const windowRows = ({ rows }: TWindowSize): number => Number.parseInt(rows, 10);
