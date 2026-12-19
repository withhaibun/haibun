import { describe, expect, it } from "vitest";
import { DOMAIN_PAGE_CONCERN, DOMAIN_PAGE_LABEL, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_ROLE, DOMAIN_PAGE_TEXT, locateRow } from "../domains/web-playwright.js";
import { keyNotTakenRefusal, MATCH_BY, pageTargetOf, type TPageTargets } from "./page-target.js";

/** The page targets a catalog declares: a control, and a node keyed by its id. */
const TARGETS: TPageTargets = {
	"shu:chat-submit": { concern: "shu:chat-submit", keyed: false, description: "The control that sends a question" },
	"shu:graph-node": { concern: "shu:graph-node", keyed: true, description: "A node of the graph's reading, by its id" },
};

const of = (domain: string, value: string) => {
	const row = locateRow(domain);
	return pageTargetOf(row, value, row.exact, TARGETS);
};

describe("a page target read from its value (item C12)", () => {
	it.each([
		["a page's text, whose words may read as a position", DOMAIN_PAGE_TEXT, "first of the month", { finds: { match: { text: "first of the month", by: MATCH_BY.whole } } }],
		[
			"a keyed page target by a glob of its key",
			DOMAIN_PAGE_CONCERN,
			'matching shu:graph-node "e:Email:*"',
			{ finds: { concern: "shu:graph-node", key: { text: "e:Email:*", by: MATCH_BY.glob } } },
		],
		["a label whole", DOMAIN_PAGE_LABEL, "exactly Notebook", { finds: { match: { text: "Notebook", by: MATCH_BY.whole } } }],
		["a label by its words", DOMAIN_PAGE_LABEL, "Notebook", { finds: { match: { text: "Notebook", by: MATCH_BY.words } } }],
		["a role by a whole name", DOMAIN_PAGE_ROLE, "checkbox named exactly Note", { finds: { role: "checkbox", name: { text: "Note", by: MATCH_BY.whole } } }],
		["a role without a name, at a position", DOMAIN_PAGE_ROLE, "2 of button", { finds: { role: "button" }, position: { at: "nth", index: 1 } }],
		["a selector at the last position", DOMAIN_PAGE_LOCATOR, "last of body > *", { finds: { match: { text: "body > *", by: MATCH_BY.words } }, position: { at: "last" } }],
		["a qualifier a way doesn't take, as text", DOMAIN_PAGE_LOCATOR, "exactly pane", { finds: { match: { text: "exactly pane", by: MATCH_BY.words } } }],
		["a declared page target", DOMAIN_PAGE_CONCERN, "shu:chat-submit", { finds: { concern: "shu:chat-submit" } }],
		["a custom element's concern", DOMAIN_PAGE_CONCERN, "shu:actions-bar", { finds: { concern: "shu:actions-bar" } }],
		[
			"a keyed page target by its key",
			DOMAIN_PAGE_CONCERN,
			'shu:graph-node "a@test.com"',
			{ finds: { concern: "shu:graph-node", key: { text: "a@test.com", by: MATCH_BY.whole } } },
		],
		["a keyed page target's elements at a position", DOMAIN_PAGE_CONCERN, "last of shu:graph-node", { finds: { concern: "shu:graph-node" }, position: { at: "last" } }],
	])("reads %s", (_what, domain, value, target) => {
		expect(of(domain, value)).toEqual(target);
	});
});

describe("a concern's target located by its attributes", () => {
	it("refuses a key on a concern the catalog doesn't declare keyed", () => {
		expect(() => of(DOMAIN_PAGE_CONCERN, 'shu:chat-submit "a"')).toThrow(keyNotTakenRefusal("shu:chat-submit", "a"));
		expect(() => of(DOMAIN_PAGE_CONCERN, 'shu:actions-bar "a"')).toThrow(keyNotTakenRefusal("shu:actions-bar", "a"));
	});
});
