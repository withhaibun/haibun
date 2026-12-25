import { describe, it, expect } from "vitest";
import { refusal } from "./policy-refusal.js";

describe("what the page's policies refused", () => {
	it("is stated by what was refused, the directive that refused it, and where", () => {
		expect(refusal({ blockedURI: "inline", effectiveDirective: "script-src-elem", sourceFile: "https://example.com/shu", lineNumber: 3 })).toBe(
			"the page's Content-Security-Policy (script-src-elem) refused an inline script or event handler attribute in https://example.com/shu:3",
		);
		expect(refusal({ blockedURI: "https://cdn.example.com/x.js", effectiveDirective: "script-src-elem", sourceFile: "", lineNumber: 0 })).toBe(
			"the page's Content-Security-Policy (script-src-elem) refused the script at https://cdn.example.com/x.js",
		);
		expect(refusal({ blockedURI: "https://example.com/picture.png", effectiveDirective: "img-src", sourceFile: "", lineNumber: 0 })).toBe(
			"the page's Content-Security-Policy (img-src) refused the request to https://example.com/picture.png",
		);
	});
});
