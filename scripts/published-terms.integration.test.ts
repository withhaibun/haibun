/**
 * Each standard term that haibun states, in its vocabulary module and in the reasoner's rules, is one that its vocabulary defines. The names come from the published documents, which the
 * repository keeps: whole for the vocabularies whose axioms the reasoner reads (`VOCABULARY_ENTRIES`), and by name alone for the others (`published-terms.json`, which `npm run published-terms`
 * reads again).
 */
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { VOCABULARY_ENTRIES } from "@haibun/core/lib/domains/vocabulary-registry.js";
import { definedTerms, n3Iris, statedTerms, PublishedTermsSchema } from "@haibun/core/lib/test/published-terms.js";
import published from "./published-terms.json" with { type: "json" };

const REPOSITORY = join(import.meta.dirname, "..");
const textOf = (file: string): string => readFileSync(join(REPOSITORY, file), "utf-8");
const NOT_DEFINED = "Name a term that its vocabulary defines, or declare the type or field without one, so it is a term of haibun's own vocabulary.";

it("states no term that its vocabulary doesn't define", () => {
	const copies = VOCABULARY_ENTRIES.map(({ prefix, file, mediaType, source }) => ({
		prefix,
		source,
		terms: definedTerms(textOf(`modules/logic/vocabularies/${file}`), mediaType, prefix),
	}));
	const defined = new Set([...copies, ...PublishedTermsSchema.parse(published)].flatMap(({ prefix, terms }) => terms.map((name) => `${NAMESPACE[prefix]}${name}`)));
	const rules = globSync("modules/*/src/**/*.n3", { cwd: REPOSITORY });
	expect(rules.length).toBeGreaterThan(0);
	expect(
		statedTerms(rules.flatMap((file) => n3Iris(textOf(file)))).filter((iri) => !defined.has(iri)),
		NOT_DEFINED,
	).toEqual([]);
});
