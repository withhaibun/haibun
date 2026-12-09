import { describe, it, expect, beforeEach } from "vitest";
import { registerContext, registerKeyDocument, clearKeyDocuments, documentLoader, registeredDocument } from "./jsonld-loader.js";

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
		await expect(documentLoader("https://example.com/unregistered")).rejects.toThrow(/isn't registered/);
	});

	it("states that it doesn't hold a URL as undefined, so a loader that falls back to a fetch reads it without catching an error", () => {
		registerContext("urn:held", { held: true });
		expect(registeredDocument("urn:held")?.document).toEqual({ held: true });
		expect(registeredDocument("https://example.com/unregistered")).toBeUndefined();
	});
});
