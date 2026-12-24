import { describe, it, expect, beforeEach } from "vitest";
import { registerContext, registerKeyDocument, clearKeyDocuments, documentLoader, jsonld, registeredDocument, unregisteredDocumentRefusal } from "./jsonld-loader.js";
import { MEDIA_TYPE } from "./media-types.js";

describe("jsonld-loader, a registry without a network", () => {
	beforeEach(() => {
		clearKeyDocuments();
	});

	it("resolves a key document ahead of a same-URL context, and clears keys without dropping contexts", async () => {
		registerContext("urn:doc", { from: "context" });
		registerKeyDocument("urn:doc", { from: "key" });
		expect((await documentLoader("urn:doc")).document).toEqual({ from: "key" });
		clearKeyDocuments();
		expect((await documentLoader("urn:doc")).document).toEqual({ from: "context" });
	});

	it("throws for a URL it doesn't hold, rather than reaching the network", async () => {
		const unregistered = "https://example.com/unregistered";
		await expect(documentLoader(unregistered)).rejects.toThrow(unregisteredDocumentRefusal(unregistered));
	});

	it("states that it doesn't hold a URL as undefined, so a loader that falls back to a fetch reads it without catching an error", () => {
		registerContext("urn:held", { held: true });
		expect(registeredDocument("urn:held")?.document).toEqual({ held: true });
		expect(registeredDocument("https://example.com/unregistered")).toBeUndefined();
	});
});

describe("the jsonld processor", () => {
	const NAME = "https://vocabulary.example/name";
	const stated = { "@context": { name: NAME }, "@id": "urn:example:a", name: "bread" };

	it("states each form of a document by the type of its call", async () => {
		const [node] = await jsonld.expand(stated, { documentLoader });
		expect(node?.[NAME]).toEqual([{ "@value": "bread" }]);
		const [quad] = await jsonld.toRDF(stated, { documentLoader });
		expect(quad?.predicate.value).toBe(NAME);
		expect((await jsonld.toRDF(stated, { documentLoader, format: MEDIA_TYPE.nQuads })).trim()).toBe(`<urn:example:a> <${NAME}> "bread" .`);
		expect((await jsonld.compact(stated, { called: NAME }, { documentLoader })).called).toBe("bread");
	});

	it("doesn't type-check a call that it doesn't have", () => {
		// @ts-expect-error the processor states its calls, so a value of an unresolved type isn't read in its place
		expect(jsonld.unstated).toBeUndefined();
	});
});
