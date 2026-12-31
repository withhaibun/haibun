import { beforeEach, describe, expect, it, vi } from "vitest";
import { PAGE_BUNDLE_JS } from "../../domains/serving.js";

const PAGE = "https://site.example/app/spa";
type TViewScript = typeof import("./view-script.js");
/** The module as a page that starts holds it, since a page records its bundle's address once. */
const starting = async (): Promise<TViewScript> => {
	vi.resetModules();
	return await import("./view-script.js");
};
let page: TViewScript;
beforeEach(async () => {
	page = await starting();
});

describe("the address of a view's script", () => {
	it("resolves a bare name beside the page's bundle, and a path on the page's origin, as it stands", () => {
		const { setPageBundleUrl, viewScriptAt } = page;
		setPageBundleUrl("https://site.example/app/shu/page.js");
		expect(viewScriptAt("view.js", PAGE)).toBe("https://site.example/app/shu/view.js");
		expect(viewScriptAt("/ext/view.js", PAGE)).toBe("https://site.example/ext/view.js");
	});

	it("refuses a script on another origin, or one a data address holds, naming the page's origin", () => {
		const { viewScriptAt, viewScriptOriginRefusal } = page;
		const origin = new URL(PAGE).origin;
		const elsewhere = "https://elsewhere.example/view.js";
		expect(() => viewScriptAt(elsewhere, PAGE)).toThrow(viewScriptOriginRefusal(elsewhere, new URL(elsewhere).origin, origin));
		const data = "data:text/javascript,alert(1)";
		expect(() => viewScriptAt(data, PAGE)).toThrow(viewScriptOriginRefusal(data, new URL(data).origin, origin));
	});
});

describe("the prefix the site's routes are served under", () => {
	it("is what precedes the page bundle's path, whichever address the page is served at, and a bundle served elsewhere is refused", async () => {
		for (const prefix of ["", "/behind/a-proxy"]) {
			const { servedUnder, setPageBundleUrl } = await starting();
			setPageBundleUrl(`https://site.example${prefix}${PAGE_BUNDLE_JS}`);
			expect(servedUnder()).toBe(prefix);
		}
		page.setPageBundleUrl("https://site.example/copied/bundle.js");
		expect(() => page.servedUnder()).toThrow(page.notServedBundleRefusal("/copied/bundle.js"));
	});

	it("stays what the page recorded, where a bundle it loads beside its own records another address", () => {
		page.setPageBundleUrl(`https://site.example${PAGE_BUNDLE_JS}`);
		const beside = "https://site.example/assets/page/view.js";
		expect(() => page.setPageBundleUrl(beside)).toThrow(page.secondPageBundleRefusal(beside));
		expect(page.servedUnder()).toBe("");
	});
});
