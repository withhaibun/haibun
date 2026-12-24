/**
 * The registry's vocabularies as the reasoner reads them: each copy matches the digest its entry pins, its subsumptions and
 * disjointness of named classes and its inverse functional properties are applied and its other axioms are stated, not reasoned over, and a copy whose digest
 * differs is refused, naming where the published file is.
 */
import { describe, expect, it } from "vitest";
import { VOCABULARY_ENTRIES, vocabularyEntry } from "@haibun/core/lib/domains/vocabulary-registry.js";
import { NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";
import { copyDigestRefusal, vocabularyAxioms } from "./vocabulary-library.js";

const PROV = NAMESPACE.prov;

describe("the vocabulary library", () => {
	it("reads each registered vocabulary from a copy whose digest its entry pins", () => {
		for (const entry of VOCABULARY_ENTRIES) expect(vocabularyAxioms(entry).stated, entry.title).toBeGreaterThan(0);
	});

	it("applies PROV-O's disjointness of activities and entities, and states the rest", () => {
		const prov = vocabularyAxioms(vocabularyEntry("prov"));
		expect(prov.disjointWith).toContainEqual([`${PROV}Activity`, `${PROV}Entity`]);
		expect(prov.subClassOf).toContainEqual([`${PROV}Plan`, `${PROV}Entity`]);
		expect(prov.stated).toBe(1146 - prov.subClassOf.length - prov.disjointWith.length);
	});

	it("applies FOAF's inverse functional properties, such as a mailbox", () => {
		expect(vocabularyAxioms(vocabularyEntry("foaf")).inverseFunctional).toContain(`${NAMESPACE.foaf}mbox`);
	});

	it("applies EARL's subsumptions: what is tested is a criterion, and each kind of outcome an outcome", () => {
		const { subClassOf } = vocabularyAxioms(vocabularyEntry("earl"));
		const [criterion, outcome] = [`${NAMESPACE.earl}TestCriterion`, `${NAMESPACE.earl}OutcomeValue`];
		for (const tested of ["TestCase", "TestRequirement"]) expect(subClassOf).toContainEqual([`${NAMESPACE.earl}${tested}`, criterion]);
		for (const kind of ["Pass", "Fail", "CannotTell", "NotApplicable", "NotTested"]) expect(subClassOf).toContainEqual([`${NAMESPACE.earl}${kind}`, outcome]);
	});

	it("refuses a copy whose digest isn't the one its entry pins", () => {
		const pinned = vocabularyEntry("foaf");
		const entry = { ...pinned, digest: "0".repeat(64) };
		expect(() => vocabularyAxioms(entry)).toThrow(copyDigestRefusal(entry, pinned.digest));
	});
});
