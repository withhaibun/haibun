import { describe, expect, it } from "vitest";
import { DOMAIN_PAGE_LABEL, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_ROLE, DOMAIN_PAGE_TEST_ID, DOMAIN_PAGE_TEXT, locateRow } from "../domains/web-playwright.js";
import { MATCH_BY, pageTargetOf } from "./page-target.js";

const of = (domain: string, value: string) => {
	const row = locateRow(domain);
	return pageTargetOf(row, value, row.exact);
};

describe("a page target read from its value (item C12)", () => {
	it.each([
		["a page's text, whose words may read as a position", DOMAIN_PAGE_TEXT, "first of the month", { finds: { match: { text: "first of the month", by: MATCH_BY.whole } } }],
		["a test id by a glob", DOMAIN_PAGE_TEST_ID, "matching pane-e:Email:*", { finds: { match: { text: "pane-e:Email:*", by: MATCH_BY.glob } } }],
		["a label whole", DOMAIN_PAGE_LABEL, "exactly Notebook", { finds: { match: { text: "Notebook", by: MATCH_BY.whole } } }],
		["a label by its words", DOMAIN_PAGE_LABEL, "Notebook", { finds: { match: { text: "Notebook", by: MATCH_BY.words } } }],
		["a role by a whole name", DOMAIN_PAGE_ROLE, "checkbox named exactly Note", { finds: { role: "checkbox", name: { text: "Note", by: MATCH_BY.whole } } }],
		["a role without a name, at a position", DOMAIN_PAGE_ROLE, "2 of button", { finds: { role: "button" }, position: { at: "nth", index: 1 } }],
		["a selector at the last position", DOMAIN_PAGE_LOCATOR, "last of body > *", { finds: { match: { text: "body > *", by: MATCH_BY.words } }, position: { at: "last" } }],
		["a qualifier a way doesn't take, as text", DOMAIN_PAGE_TEST_ID, "exactly pane", { finds: { match: { text: "exactly pane", by: MATCH_BY.words } } }],
	])("reads %s", (_what, domain, value, target) => {
		expect(of(domain, value)).toEqual(target);
	});
});
