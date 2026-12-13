/**
 * The shared documents a page holds beside its own code. A payload refers to each document it shares by that document's address
 * (`docs/hypermedia-design.md`, "What a response carries"); a page a site serves reads the address from the site, and a report
 * opened from its file holds the document in the file, keyed by the address, so a field's term resolves without a site to read
 * it from. The report's loader (`derivations/page-html.ts`) writes the hold into an element of the document.
 */

import * as z from "zod";
import type { THeldDocuments } from "../ports.js";

/** What a payload holds of its shared documents: a document under each address it refers to. */
const HeldDocumentsSchema = z.record(z.string(), z.unknown());

/** The path an address names: its document, without the host that served it. */
function pathOf(address: string): string {
	try {
		return new URL(address).pathname;
	} catch {
		return address;
	}
}

/** Returns the documents `doc` holds under `id`, read from it once and keyed by address. */
export function documentHeldDocuments(doc: Document, id: string): THeldDocuments {
	let held: Map<string, unknown> | undefined;
	const documents = (): Map<string, unknown> => {
		if (held === undefined) {
			const text = doc.getElementById(id)?.textContent ?? "";
			const parsed = text === "" ? undefined : HeldDocumentsSchema.safeParse(JSON.parse(text));
			held = parsed === undefined || !parsed.success ? new Map() : new Map(Object.entries(parsed.data));
		}
		return held;
	};
	return {
		holds(address: string): unknown | undefined {
			const carried = documents();
			const exact = carried.get(address);
			if (exact !== undefined) return exact;
			return [...carried].find(([at]) => pathOf(at) === pathOf(address))?.[1];
		},
	};
}
