/**
 * A step's phrase as a pattern: each `{name}` or `{name: domain}` placeholder becomes a named capture group, and a line
 * that matches the pattern gives each placeholder its term and its origin. Each phrase is compiled once, and a match
 * reads the compiled pattern, so resolving a statement at runtime doesn't compile a step's pattern again.
 */
import type { TStepperStep, TStepAction } from "../domains/stepper.js";
import { type TStepValue, type TOrigin, Origin } from "../../domains/protocol.js";
import { DOMAIN_DURATION, DOMAIN_STATEMENT, DURATION_TERM } from "../../domains/domains.js";
import { itemAt } from "../../domains/item-at.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { holdsPlaceholder, optionalGroups, optionName, phraseParts, placeholderOf, replacePlaceholders, type TOptionalGroup } from "../domains/phrase.js";

const TYPE_QUOTED = "q_";
const TYPE_ENV = "e_";
const TYPE_VAR = "b_";
const TYPE_ENV_OR_VAR_OR_LITERAL = "t_";
/** The capture group of an option: an optional group that doesn't hold a placeholder. */
const TYPE_OPTION = "o_";
/** The characters that wrap a placeholder to state its origin: an environment variable, a variable or a quoted literal. */
const ORIGIN_DELIMITERS = ["$", "`", "<", '"'];
/** How a variable's name starts: a letter, a digit or an underscore. A bare term that starts with any other character, as a CSS
 *  selector, a path or a glob does, is a literal, so a line doesn't quote it and a dot in it isn't a field path. */
const VARIABLE_START = /^[\p{L}\p{N}_]/u;
/** The most placeholders one phrase holds. A phrase with more is refused. */
const MOST_PLACEHOLDERS = 400;

/** A phrase as a pattern: the pattern's text, and each placeholder by name with its domain and its origin. A phrase without
 *  a placeholder doesn't hold a map. */
type TInterpolation = { regexPattern: string; stepValuesMap?: Record<string, TStepValue> };
/** A compiled phrase: its interpolation, its anchored, case-insensitive expression, its leading literal, and the name of each option
 *  in the order the phrase states them. */
type TCompiled = TInterpolation & { anchored: RegExp; leading: string; options: readonly string[] };
/** The values a line states under a phrase, each placeholder's text as the line writes it with its delimiters, and the name of each
 *  option it states. */
export type TPhraseMatch = { values: Record<string, TStepValue>; written: Record<string, string>; options: string[] };

/** The characters with a meaning in an expression's syntax. The literal text a phrase starts with ends before the first of them. */
const EXPRESSION_SYNTAX = new Set(["\\", "^", "$", ".", "|", "?", "*", "+", "(", ")", "[", "]", "{", "}"]);
/** The characters that state how often the character before them repeats, so that character isn't certain to occur. */
const QUANTIFIERS = new Set(["?", "*", "+", "{"]);
/** The highest code of an ASCII character. A non-ASCII character ends the literal text, so a lowercase comparison reads it as the
 *  case-insensitive expression does. */
const LAST_ASCII = 127;

/** Each phrase compiled, by its text. A phrase is a step's declaration, so the set of phrases is bounded by the steps. */
const compiled = new Map<string, TCompiled>();

const inferOrigin = (char: string): TOrigin => {
	switch (char) {
		case "$":
			return Origin.env;
		case "`":
			return Origin.var;
		case '"':
			return Origin.quoted;
		default:
			return Origin.defined;
	}
};

/** The capture group of one placeholder, by the origin its delimiter states. */
function groupOf(origin: TOrigin, matchIndex: number, nextChar: string): string {
	if (origin === Origin.env) return `\\$(?<${TYPE_ENV}${matchIndex}>[A-Za-z_][A-Za-z0-9_]*)\\$`;
	if (origin === Origin.var) return `\`(?<${TYPE_VAR}${matchIndex}>.+)\``;
	if (origin === Origin.quoted) return `"(?<${TYPE_QUOTED}${matchIndex}>.*)"`;
	// A bare literal may contain whitespace, and a quoted span inside it is atomic: `"foo with bar"` doesn't contribute its
	// internal ` ` or `"` as a split point. A placeholder before a comma or a colon ends at that character.
	const ends = nextChar === "," || nextChar === ":";
	const bare = ends ? `(?:[^"]|"[^"]*")+?(?=${nextChar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})` : `(?:[^"]|"[^"]*")+?`;
	// A quoted term ends at the first quote that what follows the placeholder follows, so a statement after it that quotes terms
	// of its own, as a combinator's does, isn't read into the term, and a quote within the term is escaped.
	const quoted = ".*?";
	// A plain placeholder accepts several syntaxes, each captured into a distinct named group, so a match states whether the
	// value was quoted, backticked or a bare literal.
	return `(?:"(?<${TYPE_QUOTED}${matchIndex}>${quoted})"|\`(?<${TYPE_VAR}${matchIndex}>.+)\`|(?<${TYPE_ENV_OR_VAR_OR_LITERAL}${matchIndex}>${bare}))`;
}

/** Interpolates a phrase into its pattern. Throws for a placeholder without its closing brace. */
function interpolate(inp: string): TInterpolation {
	if (!inp.includes("{")) return { regexPattern: inp };
	const stepValuesMap: Record<string, TStepValue> = {};
	let last = 0;
	let regexPattern = "";
	let bs = inp.indexOf("{");
	let matchIndex = 0;
	while (bs > -1) {
		if (matchIndex >= MOST_PLACEHOLDERS) throw new Error(`the phrase ${inp} holds more than ${MOST_PLACEHOLDERS} placeholders; split it into steps that each take fewer`);
		regexPattern += inp.substring(last, bs);
		const be = inp.indexOf("}", bs);
		if (be < 0) throw new Error(`the phrase ${inp} opens a placeholder at ${bs} without its closing brace; close it with }`);
		const { name, domain } = placeholderOf(inp.substring(bs + 1, be));
		const precedingChar = inp.substring(bs - 1, bs);
		const origin = inferOrigin(precedingChar);
		const delimited = precedingChar !== "" && ORIGIN_DELIMITERS.includes(precedingChar);
		// A delimiter before the placeholder is part of its group, so the text already appended drops it, and the closing
		// delimiter after the brace is skipped.
		if (delimited) regexPattern = regexPattern.slice(0, -1);
		stepValuesMap[name] = { term: name, domain, origin };
		regexPattern += groupOf(origin, matchIndex, inp.substring(be + 1, be + 2));
		matchIndex++;
		bs = inp.indexOf("{", be);
		last = delimited ? be + 2 : be + 1;
	}
	regexPattern += inp.substring(last);
	return { stepValuesMap, regexPattern };
}

/** Whether an expression holds an alternation outside every group and class, so each alternative starts its own match. */
function alternatesAtTop(expression: string): boolean {
	let depth = 0;
	let inClass = false;
	for (let at = 0; at < expression.length; at++) {
		const char = expression[at];
		if (char === "\\") at++;
		else if (inClass) inClass = char !== "]";
		else if (char === "[") inClass = true;
		else if (char === "(") depth++;
		else if (char === ")") depth--;
		else if (char === "|" && depth === 0) return true;
	}
	return false;
}

/** The lowercase literal text every line an expression matches starts with: its ASCII characters up to its first syntax
 *  character, less one a quantifier follows. It is empty where the expression alternates outside a group. */
function leadingLiteralOf(expression: string): string {
	if (alternatesAtTop(expression)) return "";
	let end = 0;
	while (end < expression.length && !EXPRESSION_SYNTAX.has(expression.charAt(end)) && expression.charCodeAt(end) <= LAST_ASCII) end++;
	const certain = end > 0 && QUANTIFIERS.has(expression.charAt(end)) ? end - 1 : end;
	return expression.slice(0, certain).toLowerCase();
}

/** The lowercase literal text every line a phrase matches starts with, which is empty where a line may start with any text. */
export const leadingLiteral = (phrase: string): string => compiledOf(phrase).leading;

/** Whether a line starts with a phrase's leading literal, compared without case, as the phrase's expression compares it. A line
 *  that doesn't start with it doesn't match the phrase. */
export const startsAsLeading = (leading: string, line: string): boolean => line.slice(0, leading.length).toLowerCase() === leading;

/** The compiled form of a phrase, compiled on its first read. */
function compiledOf(gwta: string): TCompiled {
	const held = compiled.get(gwta);
	if (held !== undefined) return held;
	// Each option captures into a group of its own, so a match states the options its line states.
	const options = optionalGroups(gwta).filter((group) => !holdsPlaceholder(group));
	const captured = options.reduceRight(
		(phrase, { group, at, inner }, index) => `${phrase.slice(0, at)}(?<${TYPE_OPTION}${index}>${inner})?${phrase.slice(at + group.length)}`,
		gwta,
	);
	const interpolation = interpolate(captured);
	// The pattern is anchored, so the whole line matches, and case-insensitive.
	const anchored = new RegExp(`^${interpolation.regexPattern}$`, "i");
	const made = { ...interpolation, anchored, leading: leadingLiteralOf(interpolation.regexPattern), options: options.map(optionName) };
	compiled.set(gwta, made);
	return made;
}

/** Each placeholder's value, copied, so a match that gives a placeholder its term doesn't change the compiled phrase. */
const copiedValues = (values: Record<string, TStepValue>): Record<string, TStepValue> => Object.fromEntries(Object.entries(values).map(([name, value]) => [name, { ...value }]));

/** A phrase as a pattern, with a copy of its placeholders that a caller may change. */
export const namedInterpolation = (inp: string): TInterpolation => {
	const { regexPattern, stepValuesMap } = compiledOf(inp);
	return stepValuesMap === undefined ? { regexPattern } : { regexPattern, stepValuesMap: copiedValues(stepValuesMap) };
};

/** Each placeholder's term and origin in a line that a phrase matches, and the options the line states, or undefined where it
 *  doesn't match. The phrase's placeholders are copied only for a line that matches, since resolution tries each phrase against
 *  each line. */
export function phraseMatch(phrase: string, line: string): TPhraseMatch | undefined {
	const { anchored, stepValuesMap, leading, options } = compiledOf(phrase);
	if (!startsAsLeading(leading, line)) return undefined;
	const matched = anchored.exec(line);
	if (matched === null) return undefined;
	const stated = options.filter((_, at) => matched.groups?.[`${TYPE_OPTION}${at}`] !== undefined);
	const names = stepValuesMap === undefined ? [] : Object.keys(stepValuesMap);
	const written = Object.fromEntries(names.flatMap((name, at) => (matched.groups === undefined ? [] : writtenTerm(matched.groups, at, name))));
	return { values: stepValuesMap === undefined ? {} : matchedValues(matched, copiedValues(stepValuesMap)), written, options: stated };
}

/** Each placeholder's term and origin in a line that a phrase matches, or undefined where it doesn't match. */
export const phraseValues = (phrase: string, line: string): Record<string, TStepValue> | undefined => phraseMatch(phrase, line)?.values;

/** The step action a line resolves to under a phrase, with the options the line states, or undefined where the line doesn't match it. */
export const matchGwtaToAction = (gwta: string, actionable: string, actionName: string, stepperName: string, step: TStepperStep): TStepAction | undefined => {
	const matched = phraseMatch(gwta, actionable);
	return matched === undefined ? undefined : { actionName, stepperName, step, stepValuesMap: matched.values, options: matched.options };
};

export function getNamedMatches(regexp: RegExp, what: string) {
	const named = regexp.exec(what);
	return named?.groups;
}

/** A bare term's origin and term: an environment variable written `$NAME$`; a literal, which is a number, a duration or a term
 *  that starts with a symbol, as JSON and a CSS selector do; or a defined name. */
function bareTerm(ph: TStepValue, t: string): void {
	const envMatch = /^\$([A-Za-z_][A-Za-z0-9_]*)\$$/.exec(t);
	if (envMatch) {
		ph.term = itemAt(envMatch, 1);
		ph.origin = Origin.env;
		return;
	}
	const tTrim = t.trim();
	if (!VARIABLE_START.test(tTrim) || /^\d+(\.\d+)?$/.test(tTrim) || (ph.domain === DOMAIN_DURATION && DURATION_TERM.test(tTrim))) {
		ph.term = tTrim;
		ph.origin = Origin.quoted;
	} else ph.origin = Origin.defined;
}

/** A placeholder's text as its line writes it, with the quotes, backticks or dollar signs that delimit it, where the line states it. */
function writtenTerm(groups: Record<string, string | undefined>, at: number, name: string): [string, string][] {
	const [q, b, e, t] = [TYPE_QUOTED, TYPE_VAR, TYPE_ENV, TYPE_ENV_OR_VAR_OR_LITERAL].map((type) => groups[`${type}${at}`]);
	if (q !== undefined) return [[name, `"${q}"`]];
	if (b !== undefined) return [[name, `\`${b}\``]];
	if (e !== undefined) return [[name, `$${e}$`]];
	return t === undefined ? [] : [[name, t]];
}

/** The placeholders of a line an expression matched, each given the term and the origin its capture states. */
function matchedValues({ groups }: RegExpExecArray, stepValuesMap: Record<string, TStepValue>): Record<string, TStepValue> {
	if (groups !== undefined) {
		for (const [i, [key, ph]] of Object.entries(stepValuesMap).entries()) {
			// A quoted capture is read first, then a backticked one, then an environment variable, then a bare literal. A quoted
			// term states a quote within it as \".
			const q = groups[`${TYPE_QUOTED}${i}`];
			const b = groups[`${TYPE_VAR}${i}`];
			const e = groups[`${TYPE_ENV}${i}`];
			const t = groups[`${TYPE_ENV_OR_VAR_OR_LITERAL}${i}`];
			if (q !== undefined) Object.assign(ph, { term: q.replace(/\\"/g, '"'), origin: Origin.quoted });
			else if (b !== undefined) Object.assign(ph, { term: b, origin: Origin.var });
			else if (e !== undefined) Object.assign(ph, { term: e, origin: Origin.env });
			else if (t !== undefined) {
				ph.term = t;
				bareTerm(ph, t);
			} else {
				delete stepValuesMap[key];
			}
		}
	}
	return stepValuesMap;
}

/** A step's line with each placeholder given its term, as a feature line states it: an optional group is stated where `options`
 *  names it or each placeholder it holds has a term, and left out otherwise, and a character its pattern escapes is stated as
 *  itself. The one renderer of a step's line, for a feature written in code, for a call a transport carries and for a statement. */
export function renderStepLine(gwta: string, terms: Readonly<Record<string, string>>, options: readonly string[]): string {
	const stated = (group: TOptionalGroup): boolean =>
		holdsPlaceholder(group) ? phraseParts(group.inner).every(({ name }) => terms[name] !== undefined) : options.includes(optionName(group));
	const phrase = optionalGroups(gwta)
		.reduceRight((read, group) => `${read.slice(0, group.at)}${stated(group) ? group.inner : ""}${read.slice(group.at + group.group.length)}`, gwta)
		.replace(/\\(.)/g, "$1");
	return replacePlaceholders(phrase, ({ name }) => terms[name]);
}

/** A quoted term that references a variable by its name in braces. A JSON object, the empty one among them, isn't one. The parse can't state
 *  which a term is, since a written domain takes the same text as it stands and only actuality holds the domains. */
const BRACED_NAME = /^\{([^{}":]+)\}$/;
/** A name in braces within a template. */
const NAME_IN_BRACES = /\{([^{}"]+)\}/g;

/** The name of the variable a quoted term references, or undefined where the term is its own text. */
export const bracedName = (term: string): string | undefined => BRACED_NAME.exec(term)?.[1];

/** Each name in braces within a template, in order, with where its braces start and end. */
export const namesInBraces = (template: string): { name: string; at: number; end: number }[] =>
	[...template.matchAll(NAME_IN_BRACES)].map((match) => ({ name: itemAt(match, 1), at: match.index, end: match.index + match[0].length }));

/** Whether a run reads the quoted term that states `text`, for a parameter of the domain `takes`, as `text`. A term has no form for a line break, or for a text that a
 *  run reads as a variable's value: a filled domain reads each name in braces within its term, another written domain reads none, and any other domain reads a term that
 *  is one name in braces. */
export const statesText = (text: string, takes: Pick<TRegisteredDomain, "written" | "filled"> | undefined): boolean =>
	!text.includes("\n") && (takes?.filled === true ? namesInBraces(text).length === 0 : takes?.written === true || bracedName(text) === undefined);

/** A value as a line states it literally for a parameter of `domain`: a statement as its line, a number or a boolean as
 *  written, a composite as JSON, and text quoted, with each line break written as `\n`, so the term stays on its line. */
export function literalTerm(value: unknown, domain: string | undefined): string {
	if (domain === DOMAIN_STATEMENT || typeof value === "number" || typeof value === "boolean") return String(value);
	if (typeof value === "object" && value !== null) return JSON.stringify(value);
	return `"${String(value).replace(/\n/g, "\\n").replace(/"/g, '\\"')}"`;
}

/** The line a call renders as: its step's pattern with each value the call states written as a line states it literally for its
 *  part's domain. A part the call doesn't state stays as the pattern names it, so the line doesn't resolve, and dispatch refuses
 *  the call after its gate. */
export const lineOfCall = (pattern: string, input: Readonly<Record<string, unknown>>): string =>
	renderStepLine(
		pattern,
		Object.fromEntries(phraseParts(pattern).flatMap(({ name, domain }) => (input[name] === undefined ? [] : [[name, literalTerm(input[name], domain)]]))),
		[],
	);

/** The refusal of a call that states a key the pattern `gwta` doesn't name as a parameter, which names the key and the pattern. */
export const undeclaredParameterRefusal = (key: string, gwta: string): string =>
	`"${key}" isn't a parameter of the pattern \`${gwta}\`; state only the parameters its placeholders name`;

/** Each parameter of a call from a transport as a step value: its term the value the call states, and its value the one
 *  `values` holds. A validated call's values are validated and coerced by validateToolInput, so each value is carried
 *  through and argumentsOf doesn't resolve it again. Each key keeps the domain its placeholder declares, and a
 *  placeholder inside an optional group that the call doesn't state is left out, as a line that leaves the group out leaves
 *  it. Throws for a key the phrase doesn't name, so an action receives only what its pattern declares. */
export function mapInputToStepValues(stated: Readonly<Record<string, unknown>>, values: Readonly<Record<string, unknown>>, gwta: string): Record<string, TStepValue> {
	const { stepValuesMap } = namedInterpolation(gwta);
	// A phrase without placeholders doesn't hold a map of them.
	const declared = stepValuesMap === undefined ? {} : stepValuesMap;
	for (const key of Object.keys(values)) if (declared[key] === undefined) throw new Error(undeclaredParameterRefusal(key, gwta));
	const optional = new Set(phraseParts(gwta).flatMap(({ name, optional }) => (optional ? [name] : [])));
	return Object.fromEntries(
		Object.entries(declared).flatMap(([name, placeholder]): [string, TStepValue][] => {
			if (!(name in values)) return optional.has(name) ? [] : [[name, placeholder]];
			const written = stated[name];
			const term = typeof written === "object" && written !== null ? JSON.stringify(written) : String(written);
			return [[name, { ...placeholder, term, value: values[name], origin: Origin.quoted }]];
		}),
	);
}
