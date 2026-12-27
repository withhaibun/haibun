/**
 * The scan behind the data-access rule: the view files that import a data-access primitive from a module that sends
 * requests, where a view reads data through a controller it holds. A consumer's test imports the scan with its own
 * directories and its own list of views that may only shrink, so each repository holds its views to one rule. A narrower part of the rule holds for
 * every view, shu's own among them: a view doesn't import what calls a step by its name, or resolves one, since a control takes its step from
 * `OfferedSteps`, which states the step to the pane, and draws the control through `stepControl`, which locks it where the page lacks its action.
 *
 * The scan matches imports. A view reaches a primitive only by importing it, and an import match finds an alias or a
 * wrapped reference without matching a note or a string that names one. The request modules also export helpers a
 * view may read, so the scan matches only the primitives' names, and a namespace import of a request module.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

/** The name of a directory that holds views. */
export const VIEWS = "components";
/** The name of a directory that holds controllers. */
export const CONTROLLERS = "controllers";

/** The modules that send requests. An import of one by its package path matches the same suffix. */
const PLUMBING_MODULES = [
	"/conduit-controller.js",
	"/registry-controller.js",
	"/hydration-controller.js",
	"/authority-controller.js",
	"/page-authority-controller.js",
	"/read-controller.js",
];

/** The names a view doesn't import. A controller holds the read each one performs. */
const DATA_ACCESS_PRIMITIVES = new Set(["conduit", "requireStep", "findStep", "callStep", "followCall", "pageAuthority", "signedHeaders"]);

/** What calls a step by its name, or resolves the name to its method. */
const CALLS_BY_NAME = new Set(["requireStep", "callStep"]);

/** The name an entry of an import's list takes from its module: `type x as y` takes `x`. */
function importedName(entry: string): string {
	const unqualified = entry.trim().replace(/^type\s+/, "");
	return itemAt(unqualified.split(/\s+as\s+/), 0);
}

/** Whether `source` imports one of `named` from a request module. */
function importsOneOf(source: string, named: ReadonlySet<string>): boolean {
	for (const match of source.matchAll(/import\s+(type\s+)?(\{([^}]*)\}|\*\s+as\s+\w+)\s+from\s+"([^"]+)"/g)) {
		const [, typeOnly, , names] = match;
		const spec = itemAt(match, 4);
		if (typeOnly || !PLUMBING_MODULES.some((m) => spec.endsWith(m))) continue;
		// The namespace form (`* as name`) doesn't list names: it imports every one.
		if (names === undefined) return true;
		if (names.split(",").some((entry) => named.has(importedName(entry)))) return true;
	}
	return false;
}

/** Whether the view `source` calls a step by its name, or resolves one, apart from the steps `OfferedSteps` offers it. */
export const callsByName = (source: string): boolean => importsOneOf(source, CALLS_BY_NAME);

/** Whether the view `source` draws a control for a step in a way of its own: it presses an offered step or writes the title of a locked one, or it takes steps from
 *  `OfferedSteps` and hands none to `stepControl` or to a part that draws its control through it, as `offered`. */
export const drawsItsOwnControl = (source: string): boolean =>
	/\.press\(|\blockedStepTitle\b/.test(source) || (/\bnew OfferedSteps\(/.test(source) && !/\bstepControl\(|\boffered\b[:,]/.test(source));

/** Returns each directory under `root` that one of `names` names. */
export function viewDirectories(root: string, names: readonly string[]): string[] {
	return readdirSync(root, { recursive: true, withFileTypes: true })
		.filter((entry) => entry.isDirectory() && names.includes(entry.name))
		.map((entry) => join(entry.parentPath, entry.name))
		.sort();
}

/** The view files in `dirs`, without their tests, by their names, and which of them import a data-access primitive. */
export function scanComponents(dirs: readonly string[]): { files: string[]; reachesRpc: (file: string) => boolean } {
	const paths = new Map(
		dirs.flatMap((dir) =>
			readdirSync(dir)
				.filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.endsWith(".d.ts"))
				.map((file) => [file, join(dir, file)] as const),
		),
	);
	const pathOf = (file: string): string => {
		const path = paths.get(file);
		if (path === undefined) throw new Error(`${file} isn't a view file in ${dirs.join(", ")}`);
		return path;
	};
	return { files: [...paths.keys()], reachesRpc: (file: string) => importsOneOf(readFileSync(pathOf(file), "utf8"), DATA_ACCESS_PRIMITIVES) };
}
