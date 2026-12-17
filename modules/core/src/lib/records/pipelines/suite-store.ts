/**
 * Opens the store of the records a suite's file names as a store of an actuality, read-only, beside the actuality's own, so the one read
 * of a suite's runs (`readSuiteRuns`) reads either store.
 */
import * as z from "zod";
import path from "node:path";
import type { TWorld } from "../../actuality/domains/world.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal.js";
import { SUITE_STORE, SuiteSchema } from "../domains/suite.js";
import type { TSuiteFiles } from "../ports.js";

/** A refusal that the suite named in `field` can't be read, whose remedy edits the field. */
const unread = (field: string, issue: string): CausedRefusal => new CausedRefusal({ cause: REFUSAL_CAUSE.invalid, field, issue }, { do: REMEDY.edit, field });

/** Returns the JSON `text` states, or undefined where it doesn't parse, which the suite's schema then refuses. */
function suiteJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

/** Opens the store the suite file `named` names, read-only, as the store `SUITE_STORE` of `world`, and returns what closes it. Throws a
 *  refusal that edits `field`, the setting that names the suite, where the suite's file or its store isn't there, or the file isn't a suite. */
export function openedSuiteStore(world: TWorld, named: string, field: string, files: TSuiteFiles): () => void {
	const file = files.located(named);
	const text = files.text(file);
	if (text === undefined) throw unread(field, `the suite ${file} isn't there. Name a suite file`);
	const parsed = z.string().transform(suiteJson).pipe(SuiteSchema).safeParse(text);
	if (!parsed.success) throw unread(field, `${file} isn't a suite: ${z.prettifyError(parsed.error)}`);
	const { store, quads } = parsed.data.records;
	const stored = path.join(path.dirname(file), store);
	const layer = files.store(stored, quads);
	if (layer === undefined) throw unread(field, `the suite's store ${stored} isn't there. Run the suite, so its supervisor writes it`);
	world.shared.openNamedStore(SUITE_STORE, layer);
	return () => {
		world.shared.unregisterNamedStore(SUITE_STORE);
		layer.close?.();
	};
}
