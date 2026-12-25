import { describe, expect, it } from "vitest";
import { isFragmentNavigation } from "./navigation.js";

const PAGE = "http://localhost:8223/app#?col=index";

describe("isFragmentNavigation", () => {
	it("holds for a change of the fragment alone", () => {
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/app#?col=graph"))).toBe(true);
		expect(isFragmentNavigation("http://localhost:8223/app", new URL("http://localhost:8223/app#?col=graph"))).toBe(true);
	});
	it("fails for an address that leaves the document or drops the fragment", () => {
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/app"))).toBe(false);
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/app?q=1#?col=graph"))).toBe(false);
		expect(isFragmentNavigation(PAGE, new URL("http://localhost:8223/other#?col=graph"))).toBe(false);
		expect(isFragmentNavigation("about:blank", new URL("http://localhost:8223/app#?col=graph"))).toBe(false);
	});
});
