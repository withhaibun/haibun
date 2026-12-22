import { describe, expect, it } from "vitest";
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";
import { notServedBundleRefusal, servedUnder, setPageBundleUrl, viewScriptAt, viewScriptOriginRefusal } from "./view-script.js";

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

describe("the prefix the site's routes are served under", () => {
	it("is what precedes the page bundle's path, whichever address the page is served at, and a bundle served elsewhere is refused", () => {
		for (const prefix of ["", "/behind/a-proxy"]) {
			setPageBundleUrl(`https://site.example${prefix}${PAGE_BUNDLE_JS}`);
			expect(servedUnder()).toBe(prefix);
		}
		setPageBundleUrl("https://site.example/copied/bundle.js");
		expect(() => servedUnder()).toThrow(notServedBundleRefusal("/copied/bundle.js"));
	});
});
