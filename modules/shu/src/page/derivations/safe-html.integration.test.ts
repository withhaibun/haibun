// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { asMarkup, customElementNameRefusal, customElementsHtml, jsonScriptHtml, markupName, markupNameRefusal, safeMarkup, styleHtml } from "./safe-html.js";
import { sanitizedHtml } from "./sanitized-html.js";

/** The page's sources, beside the module that holds each sink. */
const PAGE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SAFE_HTML_MODULE = path.join(PAGE, "derivations", "safe-html.ts");
const SANITIZER = path.join(PAGE, "derivations", "sanitized-html.ts");
/** A brand a module states outside the two that make safe HTML. */
const BRAND = /\bmarkSanitized\(|as TSafeHtml\b/;
/** The host of an address outside the page, and the address, which a text names. */
const ELSEWHERE = "elsewhere.example";
const ADDRESS = `https://${ELSEWHERE}/a`;
/** Markup by which a browser requests an address or sends it what a reader types: by an element, by an attribute, and by a style. */
const REQUESTING = [
	`<img src="${ADDRESS}">`,
	'<img src="/a-route-of-this-site">',
	`<img srcset="${ADDRESS} 2x">`,
	`<picture><source srcset="${ADDRESS}"></picture>`,
	`<video src="${ADDRESS}" poster="${ADDRESS}"><track src="${ADDRESS}"></video>`,
	`<audio src="${ADDRESS}" autoplay></audio>`,
	`<table background="${ADDRESS}"><tr><td background="${ADDRESS}">a</td></tr></table>`,
	`<p style="background:url(${ADDRESS})">a</p>`,
	`<p style="--a:u\\72l(${ADDRESS});background:var(--a)">a</p>`,
	`<p style="color:red/*;*/;list-style-image:image-set('${ADDRESS}' 1x)">a</p>`,
	`<style>@import url(${ADDRESS});</style>`,
	`<svg><image href="${ADDRESS}"/><image xlink:href="${ADDRESS}"/><rect fill="url(${ADDRESS}#a)"/></svg>`,
	`<form action="${ADDRESS}"><input name="a"><button formaction="${ADDRESS}">Send</button></form>`,
	`<input type="image" src="${ADDRESS}">`,
	`<a href="${ADDRESS}" ping="${ADDRESS}">a</a>`,
	`<iframe src="${ADDRESS}"></iframe><object data="${ADDRESS}"></object><embed src="${ADDRESS}">`,
	`<link rel="stylesheet" href="${ADDRESS}"><base href="${ADDRESS}"><meta http-equiv="refresh" content="0;url=${ADDRESS}">`,
];
/** A sink that renders a string as markup, which only the safe HTML module calls. */
const RAW_SINK = /\bunsafeHTML\(|\.(?:inner|outer)HTML\s*=|\.insertAdjacentHTML\(|document\.write\(/;

const sources = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const at = path.join(dir, entry.name);
		if (entry.isDirectory()) return sources(at);
		return entry.name.endsWith(".ts") && !entry.name.includes(".test") && !entry.name.includes("test-fake") ? [at] : [];
	});

describe("the page's HTML", () => {
	it("reaches a sink only through the safe HTML module (review G6)", () => {
		const raw = sources(PAGE).flatMap((file) =>
			file === SAFE_HTML_MODULE
				? []
				: readFileSync(file, "utf8")
						.split("\n")
						.flatMap((line, at) => (RAW_SINK.test(line) ? [`${path.relative(PAGE, file)}:${at + 1}`] : [])),
		);
		expect(raw, "render through safeHTML or setSafeHtml, with HTML a function of safe-html.ts made").toEqual([]);
	});

	it("is branded safe in the safe HTML module and by its sanitizer alone", () => {
		const branded = sources(PAGE).flatMap((file) =>
			file === SAFE_HTML_MODULE || file === SANITIZER
				? []
				: readFileSync(file, "utf8")
						.split("\n")
						.flatMap((line, at) => (BRAND.test(line) ? [`${path.relative(PAGE, file)}:${at + 1}`] : [])),
		);
		expect(branded, "make safe HTML with a function of safe-html.ts or sanitized-html.ts").toEqual([]);
	});

	it("escapes each value of safe markup, and inserts a marked part as it stands", () => {
		expect(safeMarkup`<b title="${'"><script>'}">${"<i>"}${asMarkup(markupName("em"))}</b>`).toBe('<b title="&quot;&gt;&lt;script&gt;">&lt;i&gt;em</b>');
	});

	it("sanitizes a script and an event handler out of a text", () => {
		expect(sanitizedHtml('<p onclick="x()">a</p><script>x()</script>')).toBe("<p>a</p>");
	});

	it.each(REQUESTING)("doesn't request an address a text names, or send it anything: %s", (text) => {
		const shown = sanitizedHtml(text);
		expect(shown).not.toContain(ELSEWHERE);
		expect(shown).not.toMatch(/\bsrc=|<form/);
	});

	it("keeps what a text carries itself: an image's bytes, an anchor of the text, and how its words look", () => {
		const carried = '<img src="data:image/png;base64,AA=="><a href="#here">b</a>';
		expect(sanitizedHtml(carried)).toBe(carried);
		const aligned = '<table><tbody><tr><td style="text-align:right">a</td></tr></tbody></table>';
		expect(sanitizedHtml(aligned), "markdown aligns a table's column by an inline style").toBe(aligned);
		expect(sanitizedHtml('<p style="color:red;position:fixed;inset:0;font-weight:bold">a</p>'), "a style places no box over the page").toBe(
			'<p style="color:red;font-weight:bold">a</p>',
		);
	});

	it("keeps a style sheet and a JSON script from ending their element", () => {
		expect(styleHtml("a{}</style><script>")).toBe("<style>a{}<\\/style><script></style>");
		expect(jsonScriptHtml("application/ld+json", { text: "</script>" })).toBe('<script type="application/ld+json">{"text":"\\u003c/script>"}</script>');
	});

	it("refuses a name that isn't a custom element's or an attribute's", () => {
		expect(customElementsHtml(["shu-panel"])).toBe("<shu-panel></shu-panel>");
		expect(() => customElementsHtml(["img src=x onerror=alert(1)"])).toThrow(customElementNameRefusal(["img src=x onerror=alert(1)"]));
		expect(() => markupName("on load")).toThrow(markupNameRefusal("on load"));
	});
});
