import { describe, it, expect } from "vitest";
import { LINE_COMMENT_MARK } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_PAGE_LABEL, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_PLACEHOLDER } from "@haibun/web-playwright/domains.js";
import { isSecretName } from "@haibun/core/lib/steps/domains/secrets.js";
import { interactionLines, secretNotRecorded, UNLOCATED_ELEMENT, UNSTATED_TEXT } from "./interaction-step.js";
import { VALUE_FORM, valueForm } from "@haibun/core/lib/steps/domains/binding.js";
import { templateParts } from "@haibun/core/lib/steps/domains/names.js";
import type { TInteraction } from "../domains/interaction.js";

/**
 * A recorded interaction becomes the lines of web-playwright's steps that reproduce it. An element is located by the first way it
 * offers, and any element a click doesn't locate by its shown text is named in place, as a value of its locator domain.
 */
describe("interactionLines", () => {
	it.each<[string, TInteraction, string[]]>([
		["a click by aria-label", { type: "click", tagName: "BUTTON", ariaLabel: "Submit form", text: "Go" }, [`click ${DOMAIN_PAGE_LABEL}:"Submit form"`]],
		["a click by shown text", { type: "click", tagName: "A", text: " Learn more ", href: "/about" }, ['click "Learn more"']],
		["a click by id", { type: "click", tagName: "INPUT", text: "", id: "submit" }, [`click ${DOMAIN_PAGE_LOCATOR}:"#submit"`]],
		["a click by name", { type: "click", tagName: "INPUT", name: "go" }, [`click ${DOMAIN_PAGE_LOCATOR}:"[name=\\"go\\"]"`]],
		["an entry by label", { type: "input", value: "a@example.com", label: "Email address" }, [`enter "a@example.com" into ${DOMAIN_PAGE_LABEL}:"Email address"`]],
		["an entry by placeholder", { type: "input", value: "query", placeholder: "Search..." }, [`enter "query" into ${DOMAIN_PAGE_PLACEHOLDER}:"Search..."`]],
		["an entry by id", { type: "input", value: 'say "hi"', id: "user.name" }, [`enter "say \\"hi\\"" into ${DOMAIN_PAGE_LOCATOR}:"#user\\.name"`]],
		["a navigation by its address", { type: "navigation", url: "https://example.com/dashboard" }, ['go to the "https://example.com/dashboard" webpage']],
		["a keypress by its key", { type: "keypress", key: "Enter" }, ['press "Enter"']],
	])("writes %s", (_, interaction, lines) => {
		expect(interactionLines(interaction)).toEqual(lines);
	});

	it("enters a password from a variable whose name marks its value secret, and says to set it", () => {
		const secret = "SECRET_PASS_PHRASE";
		expect(isSecretName(secret)).toBe(true);
		expect(interactionLines({ type: "secret input", label: "Pass phrase" })).toEqual([
			`${LINE_COMMENT_MARK} ${secretNotRecorded(secret)}`,
			`enter ${secret} into ${DOMAIN_PAGE_LABEL}:"Pass phrase"`,
		]);
	});

	it("writes a comment for a text that no line states, such as the name of a secret a page would have entered, and locates an element by the first text a line states", () => {
		const comment = [`${LINE_COMMENT_MARK} ${UNSTATED_TEXT}`];
		for (const value of ["{SECRET_KEY}", "one\ntwo", `one ${LINE_COMMENT_MARK} two`]) expect(interactionLines({ type: "input", value, label: "Name" }), value).toEqual(comment);
		expect(interactionLines({ type: "navigation", url: `https://example.com/?a=1${LINE_COMMENT_MARK}b=2` })).toEqual(comment);
		expect(interactionLines({ type: "click", tagName: "A", text: " {SECRET_KEY} ", id: "go" })).toEqual([`click ${DOMAIN_PAGE_LOCATOR}:"#go"`]);
	});

	it.each([
		["a label", { ariaLabel: "Fill {SECRET_KEY}" }, "Fill {SECRET_KEY}"],
		["an id", { id: "row{4}" }, "#row\\{4\\}"],
	])("locates an element by %s that holds braces, which a run reads as text", (_, offered, locator) => {
		const [line = ""] = interactionLines({ type: "click", tagName: "BUTTON", ...offered });
		const named = valueForm(line.slice("click ".length));
		const parts = named?.form === VALUE_FORM.typed ? templateParts(named.template) : [];
		expect(parts.map((part) => ("text" in part ? part.text : `the value of ${part.name}`)).join("")).toBe(locator);
	});

	it("writes a comment where an element offers no way to locate it", () => {
		expect(interactionLines({ type: "click", tagName: "DIV", text: " " })).toEqual([`${LINE_COMMENT_MARK} ${UNLOCATED_ELEMENT}`]);
	});
});
