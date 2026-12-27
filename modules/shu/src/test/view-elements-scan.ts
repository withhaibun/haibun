/**
 * The scan behind the view element rules: the elements each view module defines, the class each extends, the shu tags each
 * renders, and the modules each imports as a value. An element a view module defines extends ShuElement, so each renders
 * through lit; and a view imports, as a value, the module that defines each tag it renders, so a view renders only
 * elements its own imports define, whichever bundle loads it. A view doesn't call `scrollIntoView`, which scrolls a page that
 * embeds shu too; it reveals an element through `revealInDocument`. A view previews what a reader points at through `pointed.ts`. A button whose content is a mark, and a choice, state an accessible name,
 * since a mark or a chosen value doesn't name what the control does, and such a button's title states what a press does.
 */
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { sourceFiles } from "@haibun/core/lib/test/repository-files.js";
import { SHU_TAG } from "../domains/elements.js";

/** The class every element a view module defines extends, directly or through another class. */
export const ELEMENT_BASE = "ShuElement";

/** A view module: its path, its source without comments, and what it defines, extends, renders and imports. */
type TViewModule = {
	path: string;
	defines: Map<string, string>;
	extendsOf: Map<string, string>;
	renders: Set<string>;
	imports: Set<string>;
	scrollsIntoView: boolean;
	followsEnters: boolean;
	unnamed: string[];
};

const TAG_OF = new Map<string, string>(Object.entries(SHU_TAG));

/** Returns `source` without its block and line comments, which name tags they don't render. */
const withoutComments = (source: string): string => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** Returns the module paths `source` imports as values, resolved from `path`: a side-effect import, an import of a name
 *  that isn't a type, or a lazy load, which defines the module's elements once it loads. */
function valueImports(path: string, source: string): Set<string> {
	const out = new Set<string>();
	for (const match of source.matchAll(/import\s+(?:(type\s+)?(\{[^}]*\}|\*\s+as\s+\w+|\w+(?:\s*,\s*\{[^}]*\})?)\s+from\s+)?"(\.[^"]+)"/g)) {
		const [, typeOnly, names] = match;
		if (typeOnly !== undefined) continue;
		if (
			names !== undefined &&
			names.startsWith("{") &&
			names
				.slice(1, -1)
				.split(",")
				.every((entry) => entry.trim() === "" || entry.trim().startsWith("type "))
		)
			continue;
		out.add(resolve(dirname(path), itemAt(match, 3).replace(/\.js$/, ".ts")));
	}
	for (const match of source.matchAll(/\bimport\(\s*"(\.[^"]+)"\s*\)(?!\s*\.(?!then\b))/g)) out.add(resolve(dirname(path), itemAt(match, 1).replace(/\.js$/, ".ts")));
	return out;
}

/** Returns where the template text that starts at `from` in `source` holds `end` outside a `${}` expression, and the expressions before it. */
function templateUntil(source: string, from: number, end: string): { at: number; text: string; expressions: string[] } {
	const expressions: string[] = [];
	let text = "";
	for (let at = from; at < source.length; ) {
		if (source.startsWith(end, at)) return { at, text, expressions };
		if (!source.startsWith("${", at)) {
			text += source[at++];
			continue;
		}
		const opened = at + 2;
		let depth = 1;
		for (at = opened; depth > 0 && at < source.length; at++) depth += source[at] === "{" ? 1 : source[at] === "}" ? -1 : 0;
		expressions.push(source.slice(opened, at - 1));
	}
	throw new Error(`a template doesn't hold ${end} after ${source.slice(from, from + 80)}`);
}

const NAMES_ITS_ELEMENT = /\blabelledAs\(|\baria-label(ledby)?=|\bstepControl\([\s\S]*\bname:/;
const A_WORD = /\p{L}/u;
/** Whether an expression of a button's content draws a mark: it reads a symbol's glyph, or states a text that holds no letter. */
const drawsAMark = (expression: string): boolean =>
	/\.glyph$/.test(expression.trim()) || [...expression.matchAll(/"([^"]+)"/g)].some(([, text]) => text !== undefined && text.trim() !== "" && !A_WORD.test(text));

/** Whether what stands before a choice in its template names it: a `<label>` around it, or a `<shu-field>`, which names the first control in it. */
function namedAround(before: string): boolean {
	if (before.lastIndexOf("<label") > before.lastIndexOf("</label>")) return true;
	const field = before.lastIndexOf("<shu-field");
	return field > before.lastIndexOf("</shu-field") && !/<(input|select|textarea|button)\b/.test(before.slice(field));
}

/** Returns the opening tag of each button in `source` whose content is a mark and which nothing names or whose title isn't stated, and of each choice that
 *  nothing names. A choice is also named by its title, where a button's content takes the place of its title. */
function unnamedControls(source: string): string[] {
	return [...source.matchAll(/<(button|select)\b/g)].flatMap(({ 0: opening, 1: tag, index }) => {
		const attributes = templateUntil(source, index + opening.length, ">");
		const stated = source.slice(index, attributes.at + 1);
		const [named, titled] = [NAMES_ITS_ELEMENT.test(stated), /\btitle=|\bstepControl\(/.test(stated)];
		if (tag === "select") return named || titled || namedAround(source.slice(0, index)) ? [] : [stated];
		if (named && titled) return [];
		const { text, expressions } = templateUntil(source, attributes.at + 1, "</button");
		return A_WORD.test(text) || !expressions.every(drawsAMark) ? [] : [stated];
	});
}

/** Reads a view module. */
function readView(path: string): TViewModule {
	const source = withoutComments(readFileSync(path, "utf8"));
	const defines = new Map<string, string>();
	for (const match of source.matchAll(/defineElement\(\s*(?:SHU_TAG\.(\w+)|"(shu-[\w-]+)")\s*,\s*(\w+)\s*\)/g)) {
		const [, key, literal] = match;
		const tag = key === undefined ? literal : TAG_OF.get(key);
		if (tag === undefined) throw new Error(`${path} defines SHU_TAG.${key}, which SHU_TAG doesn't hold`);
		defines.set(tag, itemAt(match, 3));
	}
	const extendsOf = new Map<string, string>();
	for (const match of source.matchAll(/class\s+(\w+)(?:<[^{]*?>)?\s+extends\s+(\w+)/g)) extendsOf.set(itemAt(match, 1), itemAt(match, 2));
	const renders = new Set([...source.matchAll(/<(shu-[a-z0-9-]+)[\s>/]/g)].map((match) => itemAt(match, 1)));
	return {
		path,
		defines,
		extendsOf,
		renders,
		imports: valueImports(path, source),
		scrollsIntoView: /\.scrollIntoView\(/.test(source),
		followsEnters: /\b(mouse|pointer)(enter|over)\b/.test(source),
		unnamed: unnamedControls(source),
	};
}

/** Returns the modules under `root`, a directory of `repository`. */
export const readModules = (repository: string, root: string): TViewModule[] =>
	sourceFiles(repository, [relative(repository, root)]).map((file) => readView(join(repository, file)));

/** Returns the modules among `modules` in one of the directories `dirs`. */
export const inDirectories = (modules: readonly TViewModule[], dirs: readonly string[]): TViewModule[] => modules.filter((m) => dirs.includes(dirname(m.path)));

/** Returns each element a view defines whose class doesn't extend ELEMENT_BASE, as `tag (class extends base)`, reading each
 *  class's base among `modules`. */
export function elementsOffBase(views: readonly TViewModule[], modules: readonly TViewModule[]): string[] {
	const extendsOf = new Map(modules.flatMap((v) => [...v.extendsOf]));
	const reaches = (cls: string, seen: Set<string> = new Set()): boolean => {
		const base = extendsOf.get(cls);
		if (base === undefined || seen.has(cls)) return false;
		return base === ELEMENT_BASE || reaches(base, seen.add(cls));
	};
	return views.flatMap((v) => [...v.defines].filter(([, cls]) => !reaches(cls)).map(([tag, cls]) => `${tag} (${cls} extends ${extendsOf.get(cls)})`));
}

/** Returns each tag a view renders without defining it or importing, as a value, the module among `modules` that defines
 *  it, as `view: tag`, and each tag a view renders that a module doesn't define. */
export function tagsUnimported(views: readonly TViewModule[], modules: readonly TViewModule[]): string[] {
	const definer = new Map(modules.flatMap((v) => [...v.defines.keys()].map((tag) => [tag, v.path] as const)));
	return views.flatMap((v) =>
		[...v.renders].flatMap((tag) => {
			const path = definer.get(tag);
			if (path === undefined) return [`${v.path}: ${tag}, which a module doesn't define`];
			return path === v.path || v.imports.has(path) ? [] : [`${v.path}: ${tag}`];
		}),
	);
}

/** Returns the views that call `scrollIntoView`. */
export const scrollingViews = (views: readonly TViewModule[]): string[] => views.filter((v) => v.scrollsIntoView).map((v) => v.path);

/** Returns the views that follow the browser's enter events, which it also sends to an element that the layout moves under a pointer that rests. */
export const enteringViews = (views: readonly TViewModule[]): string[] => views.filter((v) => v.followsEnters).map((v) => v.path);

/** Returns each control of a view that states no accessible name, as `view: its opening tag`. */
export const controlsUnnamed = (views: readonly TViewModule[]): string[] => views.flatMap((v) => v.unnamed.map((control) => `${v.path}: ${control}`));
