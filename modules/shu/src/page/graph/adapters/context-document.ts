/**
 * The context document: what a view reads of the JSON-LD context the site serves. A record states this document's address as its
 * `@context`, so a view reads the document once at that address and scopes it to the type it shows. The usual way a JSON-LD context
 * is fetched is by URL, and this reads the document the page serves at that URL and returns its `@context`. A report opened from
 * its file holds the document in the file itself (see `page/adapters/held-documents.ts`), since it has no site to fetch from. The
 * read ends at an RPC call's time limit (review C15).
 */
import * as z from "zod";
import { getFromSite } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import type { THeldDocuments } from "../../ports.js";
import type { TGraphContextDocument } from "../ports.js";

/** A served JSON-LD document whose context is a map. */
const ContextDocumentSchema = z.object({ "@context": z.record(z.string(), z.unknown()) });

/** Returns the context document, which reads the served JSON-LD context by address, preferring the copy `held` holds of it. */
export function contextDocument(held: () => THeldDocuments): TGraphContextDocument {
	// One read per address for the page: every view that scopes the context to the type it shows reads the same document, and
	// the site serves it under an ETag of its content, so a page that reads it again revalidates that tag at most.
	const reading = new Map<string, Promise<Record<string, unknown> | undefined>>();
	const open = async (address: string): Promise<Record<string, unknown> | undefined> => {
		const carried = held().holds(address);
		const parsed = ContextDocumentSchema.safeParse(carried ?? (await (await getFromSite(address, {})).json()));
		return parsed.success ? parsed.data["@context"] : undefined;
	};
	return {
		read(address: string) {
			const underway = reading.get(address);
			if (underway !== undefined) return underway;
			const opened = open(address);
			reading.set(address, opened);
			// A read that failed leaves nothing held, so the next view reads the address again.
			opened.catch(() => reading.delete(address));
			return opened;
		},
	};
}
