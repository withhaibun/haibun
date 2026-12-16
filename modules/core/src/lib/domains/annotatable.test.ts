import { describe, expect, it } from "vitest";
import { CORE_PERSISTED_DOMAINS } from "./core-domains.js";
import { annotatableTypes } from "./annotatable.js";

describe("the types a reader annotates", () => {
	const annotatable = annotatableTypes(CORE_PERSISTED_DOMAINS);

	it("are the types a person reads: a note, a concept, and an assertion of a test", () => {
		expect(annotatable).toEqual(expect.arrayContaining(["Note", "Concept", "Assertion", "TestCase"]));
	});

	it("hold an artifact of a run, which is telemetry that holds an image or a recording a person reads", () => {
		expect(annotatable).toContain("Artifact");
	});

	it("leave out a part another record keeps, as a Body or an assertion's result is, a reaction, a tagging, a selector, and telemetry", () => {
		for (const plumbing of ["Body", "Like", "EmojiReact", "Tagging", "SpecificResource", "TextQuoteSelector", "FragmentSelector", "LogMessage", "TestResult"])
			expect(annotatable, plumbing).not.toContain(plumbing);
	});

	it("name each type once, where two lists declare it", () => {
		expect(annotatableTypes([...CORE_PERSISTED_DOMAINS, ...CORE_PERSISTED_DOMAINS])).toEqual(annotatable);
	});
});
