#!/usr/bin/env node
/**
 * Reads the names that each published vocabulary defines into `published-terms.json`, which a test compares haibun's terms with: `npm run published-terms`. With `-- --pages`, it opens the page
 * at which each term is read instead, and exits with a failure that names each page whose host doesn't serve it.
 */
import { join } from "node:path";
import { publishedDocument, rewriteJson, unservedPages } from "@haibun/core/lib/adapters/published-documents.js";
import { NAMESPACE, termPage } from "@haibun/core/lib/domains/vocabularies.js";
import { definedTerms, statedTerms, PublishedTermsSchema } from "@haibun/core/lib/test/published-terms.js";

const TERMS_FILE = join(import.meta.dirname, "published-terms.json");
const PAGES = "--pages";

if (process.argv[2] === PAGES) {
	const pages = [...new Set(statedTerms().map((iri) => termPage(iri).replace(/#.*$/, "")))];
	const unserved = await unservedPages(pages);
	if (unserved.length > 0) throw new Error(unserved.join("\n"));
	console.log(`Each of the ${pages.length} pages is served.`);
} else {
	await rewriteJson(TERMS_FILE, (held) =>
		Promise.all(
			PublishedTermsSchema.parse(held).map(async ({ prefix, source }) => {
				const { text, mediaType } = await publishedDocument(source);
				const terms = definedTerms(text, mediaType, prefix);
				if (terms.length === 0) throw new Error(`${source} defines no term of ${NAMESPACE[prefix]}. State the address of the document that defines them.`);
				return { prefix, source, terms };
			}),
		),
	);
	console.log(`Read the published documents into ${TERMS_FILE}.`);
}
