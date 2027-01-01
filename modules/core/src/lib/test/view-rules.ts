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
/** The roots of a repository's views, the files that are the components of each element, where it renders a page, and the file that states the looks of a button. */
export type TViewComponents = { readonly views: readonly string[]; readonly homes: Readonly<Record<TComponentElement, readonly string[]>>; readonly buttonLooks?: string };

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

export const STATES_A_BUTTONS_LOOK = "states the look of a button, which the class of one of shuButtonCss's looks states";
/** The finding of a word of a control that a constant or another control states too. */
export const retypesAWord = (word: string): string => `writes the control's word "${word}" by hand, which another control or a label's constant states too`;
/** A rule of a style, its selector and its declarations, with the constants its template writes into them. */
const STYLE_RULE = /(?<=^|[`{};]|\*\/)(?<selector>[^`{};]*)\{(?<declared>(?:\$\{[^}]*\}|[^{}])*)\}/g;
/** A property that states how a button looks, which its place in a layout doesn't. */
const LOOK = /(?:^|[;\s])(?:all|color|background(?:-color)?|border(?:-[a-z-]+)?|padding(?:-[a-z-]+)?|font(?:-[a-z]+)?|cursor|box-shadow|filter|text-decoration)\s*:/;
/** The class a view's template gives a native button: its words, and the expressions that state more of them. */
const BUTTON_CLASS = /<button\b[^>]*?\bclass=(?<stated>"(?:\$\{[^}]*\}|[^"$])*"|\$\{[^}]*\})/g;
/** An expression in a class, whose strings and constants state its words. */
const CLASS_EXPRESSION = /\$\{(?<expression>[^}]*)\}/g;
/** A string of an expression, or the last name of a constant it reads. */
const STATED_WORDS = /"(?<written>[^"]*)"|\b[A-Z]\w*\.(?<constant>\w+)/g;
/** The last part of a selector, which selects the element that the rule is of. */
const SUBJECT = /[^\s>+~]+$/;
/** The word a button shows, where its template writes it. */
const BUTTON_WORD = />\s*(?<word>[A-Za-z][^<>{}$]*?)\s*<\/button>/g;
/** The constant of a label. */
const LABEL_CONSTANT = /_LABEL$/;

/** Each class that `source` gives a native button, where it writes the class or reads it from a constant of its own. */
function buttonClassesOf(source: ts.SourceFile): string[] {
	const constants = new Map(
		nodesOf(source).flatMap((node) => (ts.isPropertyAssignment(node) && ts.isStringLiteral(node.initializer) ? [[node.name.getText(source), node.initializer.text] as const] : [])),
	);
	const expressed = (expression: string) => [...expression.matchAll(STATED_WORDS)].map(({ groups }) => groups?.written ?? constants.get(groups?.constant ?? "") ?? "");
	return [...source.text.matchAll(BUTTON_CLASS)].flatMap(({ groups }) => {
		const stated = groups?.stated ?? "";
		const words = [stated.replaceAll(CLASS_EXPRESSION, " "), ...[...stated.matchAll(CLASS_EXPRESSION)].flatMap(({ groups: read }) => expressed(read?.expression ?? ""))];
		return words.flatMap((text) => text.match(/[\w-]+/g) ?? []);
	});
}

/** Each rule of a view's style that states the look of a native button, which it selects by its element or by a class that a view gives one. The looks are one list, so
 *  two controls of one kind look alike, and a style of a view places a button alone. A view's styles may stand in another file than its template, so the classes are those of every view. */
export function buttonLookFindings(sources: TSources, { views, buttonLooks }: TViewComponents): TFound[] {
	const classes = [...new Set(viewsIn(sources, views).flatMap(([, source]) => buttonClassesOf(source)))];
	return viewsIn(sources, views)
		.filter(([file]) => file !== buttonLooks)
		.flatMap(([file, source]) => {
			const isOfAButton = (selector: string): boolean => {
				const subject = SUBJECT.exec(selector.trim())?.[0] ?? "";
				if (/^(?!button\b)[a-z]/.test(subject)) return false;
				return /(?:^|\()button\b/.test(subject) || classes.some((name) => new RegExp(`\\.${RegExp.escape(name)}(?![\\w-])`).test(subject));
			};
			return [...source.text.matchAll(STYLE_RULE)]
				.filter(({ groups }) => LOOK.test(groups?.declared ?? "") && (groups?.selector ?? "").split(",").some(isOfAButton))
				.map(({ index, 0: rule }) => ({
					file,
					finding: STATES_A_BUTTONS_LOOK,
					line: source.getLineAndCharacterOfPosition(index + rule.length - rule.trimStart().length).line + 1,
				}));
		});
}

/** Each word a view writes into a native button that another button or the constant of a label states too, so one act has one name on the page. */
export function buttonWordFindings(sources: TSources, { views }: TViewComponents): TFound[] {
	const written = viewsIn(sources, views).flatMap(([file, source]) =>
		nodesOf(source).flatMap((node) =>
			ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateLiteralToken(node)
				? [...node.text.matchAll(BUTTON_WORD)].flatMap(({ groups }) => (groups?.word === undefined ? [] : [{ file, word: groups.word, line: lineOf(node) }]))
				: [],
		),
	);
	const labels = [...sources.values()].flatMap((source) =>
		nodesOf(source).flatMap((node) => {
			const names = ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && LABEL_CONSTANT.test(node.name.text);
			return names && node.initializer !== undefined && ts.isStringLiteral(node.initializer) ? [node.initializer.text] : [];
		}),
	);
	const counted = Map.groupBy([...written.map(({ word }) => word), ...new Set(labels.map((label) => label.toLowerCase()))], (word) => word.toLowerCase());
	return written.filter(({ word }) => (counted.get(word.toLowerCase())?.length ?? 0) > 1).map(({ file, word, line }) => ({ file, finding: retypesAWord(word), line }));
}

/** The finding of a text of a view that explains, by its first words. */
export const explainsByHand = (text: string): string => `explains in several sentences what a phrase of the guide explains: "${text}"`;
/** What stands for an expression of a template in its text. */
const EXPRESSED = "\uFFFC";
const SENTENCE_END = /(?<=[\p{L}\d)”"\uFFFC][.?!])\s+(?=[“"]?[\p{Lu}\uFFFC])/u;
/** A sentence of a text states more than an expression's value does. */
const STATES_WORDS = /\p{L}{2,}\s+\S*\p{L}{2,}/u;
/** The words of a tag's attribute that a person reads. */
const READ_ATTRIBUTE = /\b(?:title|placeholder|aria-label)="([^"]*)"/g;
/** The name of a constant or a function that states a refusal, whose text gives its cause and then its resolution. */
const STATES_A_REFUSAL = /refus|mismatch|unset|missing|error/i;

/** Whether `node` is the text of an error or a refusal, which states a cause and then its resolution. */
function isOfARefusal(node: ts.Node, source: ts.SourceFile): boolean {
	for (let at = node; !ts.isSourceFile(at); at = at.parent) {
		if (ts.isThrowStatement(at) || (ts.isNewExpression(at) && /Error$/.test(at.expression.getText(source)))) return true;
		if ((ts.isVariableDeclaration(at) || ts.isPropertyAssignment(at) || ts.isFunctionDeclaration(at)) && at.name !== undefined && STATES_A_REFUSAL.test(at.name.getText(source)))
			return true;
	}
	return false;
}

/** The texts a person reads of a string or a template: each run of words between a template's tags, and each attribute that is read. A style holds none. */
function textsOf(node: ts.Node): string[] {
	if (ts.isStringLiteral(node)) return [node.text];
	const tag = ts.isTaggedTemplateExpression(node.parent) ? node.parent.tag.getText() : undefined;
	if (tag !== undefined && tag !== "html") return [];
	const text = ts.isNoSubstitutionTemplateLiteral(node)
		? node.text
		: ts.isTemplateExpression(node)
			? [node.head.text, ...node.templateSpans.map(({ literal }) => literal.text)].join(EXPRESSED)
			: "";
	if (tag === undefined) return [text];
	return [...[...text.matchAll(READ_ATTRIBUTE)].map(([, read]) => read ?? ""), ...text.replace(/<!--[\s\S]*?-->/g, "").split(/<[^>]*>/)];
}

/** A file whose texts a view draws: a component, or the domain of texts it reads. A derivation and a pipeline state refusals, which give a cause and a resolution. */
const DRAWN = /(?:^|\/)(?:components|domains)\//;

/** Each text that a view draws and that explains in several sentences. What is so here and now takes one sentence, and how something works is a phrase of the guide, which the view links: so it is said one way, and a
 *  person finds it beside what it belongs to. */
export function explanationFindings(sources: TSources, { views }: TViewComponents): TFound[] {
	const drawn = viewsIn(sources, views).filter(([file]) => DRAWN.test(file));
	return drawn.flatMap(([file, source]) =>
		nodesOf(source).flatMap((node) =>
			(ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) && !isOfARefusal(node, source)
				? textsOf(node)
						.map((text) => text.replace(/\s+/g, " ").trim())
						.filter((text) => text.split(SENTENCE_END).filter((sentence) => STATES_WORDS.test(sentence)).length > 1)
						.map((text) => ({ file, finding: explainsByHand(text.replaceAll(EXPRESSED, "…").slice(0, 80)), line: lineOf(node) }))
				: [],
		),
	);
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
