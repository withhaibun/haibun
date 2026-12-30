/**
 * What a view and its tests write through a shared piece in place of by hand: an element a component renders, a call of the site, a
 * host's bounded height, the text a page shows, and the page a test sets up and mounts a view on.
 */
import * as ts from "../adapters/typescript-source.js";
import type { TFound } from "./baseline.js";
import { lineOf, nodesOf, type TSources } from "./repository-files.js";

/** The elements a view's template writes only in the components that render each, with what a view calls in the element's place. */
const COMPONENT_ELEMENTS = { a: "linkTpl, elementLinkTpl, externalLinkTpl or a <shu-ref>", details: "disclosure", option: "optionTpl", "shu-refusal": "refusalTpl" } as const;
type TComponentElement = keyof typeof COMPONENT_ELEMENTS;
/** The finding of an element a view's template writes by hand. */
export const handBuiltSaid = (element: TComponentElement): string => `writes an <${element}> element by hand, which ${COMPONENT_ELEMENTS[element]} renders`;
/** A test module, whose templates state what a page shows rather than render it. */
const TEST_SOURCE = /\.test\.ts$/;
/** The roots of a repository's views, and the files that are the components of each element, where it renders a page. */
export type TViewComponents = { readonly views: readonly string[]; readonly homes: Readonly<Record<TComponentElement, readonly string[]>> };

/** Whether a file is the source of a view: it is under one of the roots `views` lists and isn't a test. */
export const isView = (file: string, views: readonly string[]): boolean => views.some((root) => file.startsWith(`${root}/`)) && !TEST_SOURCE.test(file);
/** The sources under the roots `views` lists, apart from their tests. */
const viewsIn = (sources: TSources, views: readonly string[]) => [...sources].filter(([file]) => isView(file, views));

/** Returns each match of `pattern` in a source's text, as a finding at its line. */
const matches = (file: string, source: ts.SourceFile, pattern: RegExp, finding: string): TFound[] =>
	[...source.text.matchAll(pattern)].map(({ index }) => ({ file, finding, line: source.getLineAndCharacterOfPosition(index).line + 1 }));

/** Each link, disclosure, option of a select and refusal that a view's template writes outside the components `homes` lists for it, so every link of a page
 *  opens what it names, every select shows its view's choice, and every refusal is drawn, the one way the components do. */
export function handBuiltFindings(sources: TSources, { views, homes }: TViewComponents): TFound[] {
	return viewsIn(sources, views).flatMap(([file, source]) => {
		const kept = (Object.keys(COMPONENT_ELEMENTS) as TComponentElement[]).filter((element) => !homes[element].includes(file));
		const found: TFound[] = [];
		for (const node of nodesOf(source)) {
			if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateLiteralToken(node))
				for (const element of kept) if (new RegExp(`<${element}[\\s>]`).test(node.text)) found.push({ file, finding: handBuiltSaid(element), line: lineOf(node) });
		}
		return found;
	});
}

export const DRAWS_TEXT_IN_A_STYLE = "draws text through a style's content, which a copy of the page leaves out";
export const BOUNDS_ITS_HOST = "bounds its host's height without stating where the rest scrolls, so what the host holds draws over what follows it";
export const DRAWS_ITS_TOOLTIP = "draws a tooltip of its own, which an element's title states";
export const COMPONENT_CALLS = "calls the site from a component, which a pipeline does";
/** A style's `content` that isn't empty. */
const STYLE_TEXT = /[{;\s]content\s*:\s*(?:"[^"\n]+"|'[^'\n]+')\s*;/g;
/** A rule of a view's host, with the constants its template writes into it. */
const HOST_RULE = /:host(?:\([^)]*\))?\s*\{(?:\$\{[^}]*\}|[^}])*\}/g;
/** A height that bounds a box, which a smallest height doesn't. */
const BOUNDED = /[{;\s](?:max-)?(?:height|block-size)\s*:/;
/** A tooltip a view renders, or a style that draws an attribute's text beside its element. */
const OWN_TOOLTIP = /role=["']tooltip["']|\broleOf\("tooltip"|\bcontent\s*:\s*attr\(/g;
const SCROLLS = /[{;\s]overflow(?:-[xy])?\s*:/;
/** A component of an area's views. */
const COMPONENT = /(?:^|\/)components\//;
const CALLS_THE_SITE = /\bconduit\(\)/g;

/** Each style of a view that draws text, each tooltip a view draws in place of an element's title, each host that bounds its height and doesn't state its overflow, and each component that calls the site itself. A
 *  height that a shared constant of the views' styles states isn't a finding, since the constant states its overflow or its reason. */
export function viewFindings(sources: TSources, { views }: TViewComponents): TFound[] {
	return viewsIn(sources, views).flatMap(([file, source]) => [
		...matches(file, source, STYLE_TEXT, DRAWS_TEXT_IN_A_STYLE),
		...matches(file, source, OWN_TOOLTIP, DRAWS_ITS_TOOLTIP),
		...[...source.text.matchAll(HOST_RULE)]
			.filter(([rule]) => BOUNDED.test(rule) && !SCROLLS.test(rule))
			.map(({ index }) => ({ file, finding: BOUNDS_ITS_HOST, line: source.getLineAndCharacterOfPosition(index).line + 1 })),
		...(COMPONENT.test(file) ? matches(file, source, CALLS_THE_SITE, COMPONENT_CALLS) : []),
	]);
}

export const MOUNTS_BY_HAND = "mounts a view and waits for its update by hand, which mounted does";
export const SETS_UP_BY_HAND = "installs the page's conduit, event stream or authority by hand, which setupShuTest does";
/** An element added to the document in one statement, whose update the next awaits. */
const HAND_MOUNT = /document\.body\.append(?:Child)?\((\w+)\);\s*await \1\.updateComplete|\b(\w+)\s*=\s*document\.body\.append(?:Child)?\([^;]*;\s*await \2\.updateComplete/g;
/** A test of a component or of a controller, which reads the page through the test kit. */
const VIEW_TEST = /(?:^|\/)(?:components|controllers)\//;
const HAND_SETUP = /\binstall(?:Served|Carried)?(?:Conduit|EventStream|Authority)\(/g;

/** Each view a test mounts by hand, and each test of a component or a controller that installs what a page calls through by hand. The test kit does both, so every
 *  test waits for a view, and ends its page, the one way. A test of the conduit or of the stream installs its own. */
export function viewTestFindings(tests: TSources): TFound[] {
	return [...tests].flatMap(([file, source]) => [
		...matches(file, source, HAND_MOUNT, MOUNTS_BY_HAND),
		...(VIEW_TEST.test(file) ? matches(file, source, HAND_SETUP, SETS_UP_BY_HAND) : []),
	]);
}
