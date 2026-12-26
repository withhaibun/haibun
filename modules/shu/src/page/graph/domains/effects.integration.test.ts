/**
 * The graph's effects read their time and their easing from `effects.ts` alone. An effect is found by what it does: it divides the time that has passed by
 * how long it lasts, raises a share of time to a power, or gives a style's transition its length. A wait, such as a repaint's, does none of these.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { sourceFiles } from "@haibun/core/lib/test/repository-files.js";

const REPOSITORY = join(import.meta.dirname, "..", "..", "..", "..", "..", "..");
const GRAPH = "modules/shu/src/page/graph";
const EFFECTS = `${GRAPH}/domains/effects.ts`;
/** A length of time a file states in figures. */
const STATED_MS = /const ([A-Z_]+_MS) = [\d_]+/g;
const EASES = /\b(share|elapsed) \*\* \d|\((t|share|elapsed) - 1\) \*\* \d/;
const TRANSITION = /transition: [^;]*\b\d+(\.\d+)?m?s\b/;

/** Returns what `text` states of an effect of its own. */
const ownEffects = (text: string): string[] => [
	...[...text.matchAll(STATED_MS)].flatMap(([, name = ""]) => (new RegExp(`/ ${name}\\b`).test(text) ? [`divides a time by its own ${name}`] : [])),
	...(EASES.test(text) ? ["eases by a curve of its own"] : []),
	...(TRANSITION.test(text) ? ["states how long a transition lasts"] : []),
];

it("reads the time and the easing of every effect of the graph from effects.ts", () => {
	const files = sourceFiles(REPOSITORY, [GRAPH]).filter((file) => file !== EFFECTS);
	expect(files.length).toBeGreaterThan(0);
	const found = files.flatMap((file) => ownEffects(readFileSync(join(REPOSITORY, file), "utf-8")).map((effect) => `${file} ${effect}`));
	expect(found, `read it from ${EFFECTS}`).toEqual([]);
});

it("finds an effect that states its own time or curve, and leaves a wait alone", () => {
	expect(ownEffects("const FADE_MS = 200;\nconst share = (now - at) / FADE_MS;")).toHaveLength(1);
	expect(ownEffects("const eased = 1 - (t - 1) ** 2;")).toHaveLength(1);
	expect(ownEffects("a { transition: opacity 0.2s; }")).toHaveLength(1);
	expect(ownEffects("const WAIT_MS = 500;\nclock.after(WAIT_MS, repaint);")).toEqual([]);
});
