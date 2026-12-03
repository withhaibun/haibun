/**
 * The ShuElement contract's findings in a repository's page modules: each accessible attribute a module writes by hand, which the
 * contract derives from an element's state schema and its summary, and each pane a module finds by the pane's tag, which the
 * contract reads through the pane's context. A baseline records today's counts, which shrink as each view takes the contract.
 */
import { readFileSync, readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";
import type { TFound } from "@haibun/core/lib/test/baseline.js";

/** An `aria-*` or `role` attribute written in a template or set on an element. */
const HAND_WRITTEN_ACCESSIBILITY = /(?:\s|\.)(?:aria-[a-z]+|role)=|setAttribute\(\s*["'](?:aria-[a-z]+|role)["']/g;
/** A pane found by its tag: a walk to the closest pane, a comparison of an element's name with it, or a query of every pane. */
const PANE_BY_TAG = /closest\(\s*SHU_TAG\.COLUMN_PANE\s*\)|(?:localName|tagName\.toLowerCase\(\))\s*===\s*SHU_TAG\.COLUMN_PANE|querySelectorAll\(\s*SHU_TAG\.COLUMN_PANE/g;

/** The modules that derive the accessible attributes for every view, from a field's schema or a label a view passes: the
 *  contract's own sources, where those attributes are written once: the segmented group, a control's bound attributes, and the
 *  icon toggle and the disclosure marker's styles. */
const ATTRIBUTE_SOURCES = new Set(["segmented-group.ts", "accessible-attributes.ts", "styles.ts"]);
/** The modules whose keys move among items apart from a view's: the column strip's, which move among every view's items, and the
 *  combobox's, which move among its own listbox's options inside one control, as ARIA's combobox pattern states. */
const KEY_SOURCES = new Set(["shu-column-strip.ts", "item-steps.ts", "shu-combobox.ts"]);

/** A vertical arrow key named in a module: a view moving among its items by its own keys, where the column strip's roving focus moves
 *  among the items the view declares. */
const OWN_ITEM_KEYS = /["']Arrow(?:Up|Down)["']|\bArrow(?:Up|Down):/g;

export const CONTRACT_FINDING = {
	accessibility: "writes an accessible attribute by hand",
	pane: "finds its pane by its tag",
	keys: "moves among its items by its own keys",
} as const;

/** Whether the module named `name` is a view's source: not a test, a fake, a declaration or one of the contract's own sources. */
const isViewSource = (name: string): boolean => name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.includes(".test-") && !name.endsWith(".d.ts");

/** Returns the source files under `root`, without tests, fakes and declarations. */
const sourcesUnder = (root: string): string[] =>
	readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isFile() && isViewSource(entry.name))
		.map((entry) => join(entry.parentPath, entry.name));

/** Returns each finding of the contract in the sources under `root`, by its file's path from `repository` and its line. */
export function contractFindings(repository: string, root: string): TFound[] {
	return sourcesUnder(root).flatMap((path) => {
		const file = relative(repository, path);
		const name = basename(path);
		return readFileSync(path, "utf8")
			.split("\n")
			.flatMap((text, at) => [
				...(ATTRIBUTE_SOURCES.has(name) ? [] : [...text.matchAll(HAND_WRITTEN_ACCESSIBILITY)].map(() => ({ file, finding: CONTRACT_FINDING.accessibility, line: at + 1 }))),
				...[...text.matchAll(PANE_BY_TAG)].map(() => ({ file, finding: CONTRACT_FINDING.pane, line: at + 1 })),
				...(KEY_SOURCES.has(name) ? [] : [...text.matchAll(OWN_ITEM_KEYS)].map(() => ({ file, finding: CONTRACT_FINDING.keys, line: at + 1 }))),
			]);
	});
}
