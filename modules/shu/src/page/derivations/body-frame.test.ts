import { describe, it, expect } from "vitest";
import { buildBodyIframeDoc, bodyFrameSource } from "./body-frame.js";

describe("the frame of an HTML body", () => {
	// An HTML body's `#` links (a view: `#?col=...`; a record: `#Type:id`) must reach the app, not the sandboxed data: document that renders
	// them. The base re-roots them against the app's address and targets the top frame.
	it("with a page URL, links re-root against the app and open in the top frame", () => {
		expect(buildBodyIframeDoc("<p>hi</p>", "http://localhost:8235/records?x=1")).toContain('<base href="http://localhost:8235/records?x=1" target="_top">');
	});
	it("without a page URL the document doesn't have a base", () => {
		expect(buildBodyIframeDoc("<p>hi</p>", undefined)).not.toContain("<base");
	});
	it("escapes the page URL it embeds, so a crafted address cannot break out of the base attribute", () => {
		expect(buildBodyIframeDoc("<p>hi</p>", 'http://localhost:8235/a?q="><script>1</script>')).not.toContain('"><script>');
	});
	it("is loaded from a data: address that holds the document's UTF-8 text", () => {
		const source = bodyFrameSource("<p>é</p>", undefined);
		expect(new TextDecoder().decode(Uint8Array.from(atob(source.replace("data:text/html;base64,", "")), (c) => c.charCodeAt(0)))).toContain("<p>é</p>");
	});
});
