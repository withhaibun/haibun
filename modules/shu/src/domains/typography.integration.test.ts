/** Shu's CSS sets its fonts and its colours through the shared tokens (review U2, C3): a font family reads a type token or the
 *  font stacks the tokens state, and a colour is a palette token everywhere outside the palettes of `styles.ts`. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FONT_STACK } from "./typography.js";

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
/** The module that states the palettes, whose colours are the tokens' values. */
const PALETTES = path.join(SRC, "page", "components", "styles.ts");
/** A CSS font family's value, up to the end of its declaration. */
const FONT_FAMILY = /font-family\s*:\s*([^;"`}]+)/g;
/** A font family that reads a shu token, inherits, or interpolates a stack of `FONT_STACK`. */
const TOKEN_FONT = /^\s*(?:var\(--shu-|inherit\b|\$\{FONT_STACK\.)/;
/** A CSS colour declaration whose value states a colour literally. A property inside a quoted script object isn't CSS. */
const LITERAL_COLOUR =
	/(?:^|[\s;{])(?:color|background(?:-color)?|border(?:-[a-z]+)*|outline(?:-color)?|fill|stroke|(?:box|text)-shadow)\s*:\s*[^;"`}]*(?:#[\da-f]{3,8}\b|rgba?\(|hsla?\()/gi;

const sources = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const at = path.join(dir, entry.name);
		if (entry.isDirectory()) return sources(at);
		return entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts") && !entry.name.includes(".test") && !entry.name.includes("test-fake") ? [at] : [];
	});
const lineOf = (text: string, index: number): number => text.slice(0, index).split("\n").length;
const found = (pattern: RegExp, keep: (match: RegExpMatchArray) => boolean, skip: string[] = []): string[] =>
	sources(SRC)
		.filter((file) => !skip.includes(file))
		.flatMap((file) => {
			const text = readFileSync(file, "utf8");
			return [...text.matchAll(pattern)].filter(keep).map((match) => `${path.relative(SRC, file)}:${lineOf(text, match.index)}`);
		});

describe("shu's type and colour tokens", () => {
	it("sets each font family through a type token or the stacks the tokens state", () => {
		expect(
			found(FONT_FAMILY, (match) => !TOKEN_FONT.test(String(match[1]))),
			"read var(--shu-font-reading) or var(--shu-font-family)",
		).toEqual([]);
	});

	it("states each CSS colour through a palette token outside the palettes", () => {
		expect(
			found(LITERAL_COLOUR, () => true, [PALETTES]),
			"read a --shu- colour token, adding one to both palettes where a role lacks it",
		).toEqual([]);
	});

	it("states the reading stack and the identifier stack apart, each ending in its generic family", () => {
		expect(FONT_STACK.reading).toMatch(/sans-serif$/);
		expect(FONT_STACK.identifier).toMatch(/monospace$/);
	});
});
