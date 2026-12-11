// @vitest-environment jsdom
import { render } from "lit";
import { describe, expect, it } from "vitest";
import { setSelectValues } from "../controllers/catalog-controller.js";
import { anyOf, INDEX_SUB_SEARCH, subSearchSelects } from "./sub-search-selects.js";

describe("the empty option of a sub-search", () => {
	it("reads any and the field the sub-search restricts, as the Index offers it, with no plural made by appending s", () => {
		setSelectValues("Actuality", { actuality: [{ value: "a", label: "a" }], ranVia: [{ value: "x", label: "x" }], showed: [{ value: "y", label: "y" }] });
		const host = document.createElement("div");
		render(
			subSearchSelects("Actuality", null, INDEX_SUB_SEARCH, () => undefined),
			host,
		);
		const empties = Array.from(host.querySelectorAll("select option[value='']")).map((option) => option.textContent?.trim());
		expect(empties).toEqual(["any actuality", "any ranVia", "any showed"]);
		expect(anyOf("actuality")).toBe("any actuality");
	});
});
