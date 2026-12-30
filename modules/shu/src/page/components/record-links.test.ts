// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "lit";
import { recordsLinkTpl } from "./record-links.js";
import { deepLinkOf } from "../controllers/pane-controller.js";
import { pageConcern } from "../../domains/concern-targets.js";

const action = (id: string) => ({ label: "muskeg-action", id });
const FIGURE = pageConcern("polymorphic-axis-figure", "effort");

/** Each link of the rendered figure, by its text and the pane its address names. */
const linksOf = (rendered: ReturnType<typeof recordsLinkTpl>) => {
	const host = document.createElement("div");
	render(rendered, host);
	return { text: host.textContent, links: [...host.querySelectorAll("a")].map((a) => ({ text: a.textContent, pane: deepLinkOf(a.getAttribute("href") ?? "")?.pane })) };
};

describe("a figure a view states of records", () => {
	it("is a link to the pane of the query that selects those records and no other", () => {
		expect(linksOf(recordsLinkTpl("3 h", [action("a"), action("b")], FIGURE))).toEqual({
			text: "3 h",
			links: [{ text: "3 h", pane: { paneType: "filter-query", persistedAs: "muskeg-action", expression: "{muskeg-action:a, muskeg-action:b}" } }],
		});
	});

	it("links each type's records where the records are of more than one type", () => {
		const { text, links } = linksOf(recordsLinkTpl("3 records", [action("a"), { label: "Email", id: "m" }, action("b")], FIGURE));
		expect(text).toBe("3 records (muskeg-action 2, Email 1)");
		expect(links.map(({ text, pane }) => [text, pane && "expression" in pane ? pane.expression : undefined])).toEqual([
			["muskeg-action 2", "{muskeg-action:a, muskeg-action:b}"],
			["Email 1", "{Email:m}"],
		]);
	});

	it("is its text alone where no record gives it", () => {
		expect(linksOf(recordsLinkTpl("none", [], FIGURE))).toEqual({ text: "none", links: [] });
	});
});
