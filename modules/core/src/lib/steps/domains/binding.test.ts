import { describe, expect, it } from "vitest";
import { EXPR } from "./statement-ast.js";
import { literalTexts, nameRefusal, notNameRefusal, SetMembersSchema, typedTerm, unquotedTextRefusal, VALUE_FORM, valueForm, valueRefusal } from "./binding.js";
import { namesInBraces, templateOf, templateParts, unfilledText } from "./names.js";

const text = (template: string) => ({ form: VALUE_FORM.text, template });

describe("a value a line binds", () => {
	it.each([
		['"a and b"', text("a and b")],
		["-2.5", { form: VALUE_FORM.number, number: -2.5 }],
		['"a" and 2 and "c"', { form: VALUE_FORM.list, items: [text("a"), { form: VALUE_FORM.number, number: 2 }, text("c")] }],
		['Levels:"info"', { form: VALUE_FORM.typed, label: "Levels", template: "info" }],
		["20 random characters", { form: VALUE_FORM.random, length: 20 }],
		['{"id": "{id}", "of": {parent}}', { form: VALUE_FORM.json, template: '{"id": "{id}", "of": {parent}}' }],
		["[]", { form: VALUE_FORM.json, template: "[]" }],
		[
			"counter + 1",
			{ form: VALUE_FORM.computed, computes: { kind: EXPR.arithmetic, operator: "sum", left: { kind: EXPR.term, text: "counter" }, right: { kind: EXPR.literal, text: "1" } } },
		],
		["reply.author.name", { form: VALUE_FORM.named, name: "reply.author.name" }],
		["BrowserPage:0.uri", { form: VALUE_FORM.named, name: "BrowserPage:0.uri" }],
		["{who} greeted", { form: VALUE_FORM.named, name: "{who} greeted" }],
	])("reads %s by its form", (written, form) => expect(valueForm(written)).toEqual(form));

	it.each(["#alerts", '"a" and passes', '"a" "b"', "https://example.com", "x is y", "{open", "007", "1.10", "12345678901234567890", '"a" and 007'])(
		"doesn't read %s, and says to state a text in quotes",
		(written) => {
			expect(valueForm(written)).toBeUndefined();
			expect(valueRefusal(written, () => false)).toBe(unquotedTextRefusal(written));
			expect(
				valueRefusal(written, () => true),
				"a domain names the term as its own",
			).toBeUndefined();
		},
	);

	it("states a domain's text with each quote escaped, and gives each literal text of a value", () => {
		expect(valueForm(typedTerm("page-locator", '[id="a"]'))).toEqual({ form: VALUE_FORM.typed, label: "page-locator", template: '[id="a"]' });
		expect([literalTexts('"a" and 2'), literalTexts('Levels:"info"'), literalTexts("counter + 1")]).toEqual([["a", "2"], ["info"], []]);
		const json = '{"user": "ann", "keys": ["k-{at}", 27, 2, true, ""], "of": {parent}}';
		expect(literalTexts(json), "JSON, and each text and number of several characters that it holds").toEqual([json, "ann", "k-{at}", "27"]);
	});
});

describe("a name a line binds", () => {
	it("is one word or several, and holds neither a quote, a dot nor a word that ends a name", () => {
		for (const name of ["counter", "Nurse Rached's status", "a-b_2", "{who} greeted"]) expect(nameRefusal(name), name).toBeUndefined();
		for (const name of ['"counter"', "a.b", "as text", "salt and pepper", "5", "007", "10 random characters", "the time of verification", "P14D before the time of verification"])
			expect(nameRefusal(name), name).toBe(notNameRefusal(name));
	});
});

describe("a template", () => {
	it("holds the name in each brace, and as text a brace after a backslash and a JSON object", () => {
		expect(namesInBraces('{a} \\{b} {"c": {d}}')).toEqual(["a", "d"]);
		expect(
			templateParts("\\{b}")
				.map((part) => ("text" in part ? part.text : part.name))
				.join(""),
		).toBe("{b}");
	});
	it("holds as text what braces hold that isn't a name, with the backslash before it", () => {
		for (const text of ["\\d{3}", "a{2,5}", "\\{3}", "a { color: red; }", "f() { }"]) {
			expect(namesInBraces(text), text).toEqual([]);
			expect(unfilledText(text), text).toBe(text);
			expect(templateOf(text), text).toBe(text);
		}
	});
	it("states any text", () => {
		const stated = "{a} and {b}";
		expect(namesInBraces(templateOf(stated))).toEqual([]);
		expect(
			templateParts(templateOf(stated))
				.map((part) => ("text" in part ? part.text : ""))
				.join(""),
		).toBe(stated);
	});
});

describe("a set's members", () => {
	it("are texts and numbers, or the names of sets", () => {
		expect(SetMembersSchema.parse('"red wine" and 2')).toEqual({ values: ["red wine", "2"] });
		expect(SetMembersSchema.parse("berries and seasonal")).toEqual({ sets: ["berries", "seasonal"] });
		expect(SetMembersSchema.safeParse("007 and 010").success, "a number is written as it is read").toBe(false);
	});
});
