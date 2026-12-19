import { describe, expect, it } from "vitest";
import { setPageBundleUrl, viewScriptAt, viewScriptOriginRefusal } from "./view-script.js";

const PAGE = "https://site.example/app/spa";

describe("the address of a view's script", () => {
	it("resolves a bare name beside the page's bundle, and a path on the page's origin, as it stands", () => {
		setPageBundleUrl("https://site.example/app/shu/page.js");
		expect(viewScriptAt("view.js", PAGE)).toBe("https://site.example/app/shu/view.js");
		expect(viewScriptAt("/ext/view.js", PAGE)).toBe("https://site.example/ext/view.js");
	});

	it("refuses a script on another origin, or one a data address holds, naming the page's origin", () => {
		const origin = new URL(PAGE).origin;
		const elsewhere = "https://elsewhere.example/view.js";
		expect(() => viewScriptAt(elsewhere, PAGE)).toThrow(viewScriptOriginRefusal(elsewhere, new URL(elsewhere).origin, origin));
		const data = "data:text/javascript,alert(1)";
		expect(() => viewScriptAt(data, PAGE)).toThrow(viewScriptOriginRefusal(data, new URL(data).origin, origin));
	});
});
