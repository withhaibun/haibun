/**
 * A step's phrase as a pattern: each `{name}` or `{name: domain}` placeholder becomes a named capture group, and a line
 * that matches the pattern gives each placeholder its term and its origin. Each phrase is compiled once, and a match
 * reads the compiled pattern, so resolving a statement at runtime doesn't compile a step's pattern again.
 */
import { type TStepValue, type TOrigin, Origin } from "../../domains/protocol.js";
import { DOMAIN_BINDING_VALUE, DOMAIN_DURATION, DURATION_TERM, WHOLE_TEXT_DOMAINS } from "../../domains/domains.js";
import { itemAt } from "../../domains/item-at.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { holdsPlaceholder, optionalGroups, optionName, phraseParts, placeholderOf, replacePlaceholders, type TOptionalGroup } from "../domains/phrase.js";
import { bracedName, namesInBraces, templateOf, VERIFICATION_TIME } from "../domains/names.js";
import { isQuotedTerm, onOneLine, QUOTED_CHARACTER, QUOTED_SPAN, quotedTerm, quotedText } from "../domains/quoted-term.js";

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
	if (origin === Origin.quoted) return `"(?<${TYPE_QUOTED}${matchIndex}>${QUOTED_CHARACTER}*)"`;
	// A bare literal may contain whitespace, and a quoted span inside it is atomic: `"foo with bar"` doesn't contribute its
	// internal ` ` or `"` as a split point. A placeholder before a comma or a colon ends at that character.
	const ends = nextChar === "," || nextChar === ":";
	const bare = `(?:[^"]|${QUOTED_SPAN})+?${ends ? `(?=${nextChar})` : ""}`;
	// A quoted term ends at the first quote that what follows the placeholder follows, so a statement after it that quotes terms
	// of its own, as a combinator's does, isn't read into the term.
	const quoted = `${QUOTED_CHARACTER}*?`;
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
	const values: Record<string, TStepValue> = {};
	const written: Record<string, string> = {};
	for (const [at, [name, placeholder]] of Object.entries(stepValuesMap === undefined ? {} : stepValuesMap).entries()) {
		const captured = capturedAt(matched.groups, at);
		const [text, term] = [writtenTerm(captured), statedTerm(captured, placeholder.domain)];
		if (text === undefined || term === undefined) continue;
		written[name] = text;
		values[name] = { ...placeholder, ...term };
	}
	return { values, written, options: stated };
}

/** What a line states for a placeholder: its term, and the origin its delimiters give it. */
type TStatedTerm = Pick<TStepValue, "term" | "origin">;

/** What a bare term of `domain` states: an environment variable written `$NAME$`; a literal, which is a number, a duration or a term that starts with a symbol, as JSON and a
 *  CSS selector do; or a defined name, or the time of verification, whose period can be a name in braces. A binding's value has forms of its own (`valueForm`), so it stays as written. */
function bareTerm(written: string, domain: string): TStatedTerm {
	const environment = /^\$([A-Za-z_][A-Za-z0-9_]*)\$$/.exec(written);
	if (environment !== null) return { term: itemAt(environment, 1), origin: Origin.env };
	const term = written.trim();
	const literal = (!VARIABLE_START.test(term) && !VERIFICATION_TIME.test(term)) || /^\d+(\.\d+)?$/.test(term) || (domain === DOMAIN_DURATION && DURATION_TERM.test(term));
	return literal && domain !== DOMAIN_BINDING_VALUE ? { term, origin: Origin.quoted } : { term: written, origin: Origin.defined };
}

/** The text a line writes for the placeholder at `at`, by the delimiters its capture group states, or undefined where the line doesn't state it. */
type TCaptured = { quoted: string | undefined; variable: string | undefined; environment: string | undefined; bare: string | undefined };
const capturedAt = (groups: Record<string, string | undefined> | undefined, at: number): TCaptured => ({
	quoted: groups?.[`${TYPE_QUOTED}${at}`],
	variable: groups?.[`${TYPE_VAR}${at}`],
	environment: groups?.[`${TYPE_ENV}${at}`],
	bare: groups?.[`${TYPE_ENV_OR_VAR_OR_LITERAL}${at}`],
});

/** The text of a placeholder as its line writes it, with the quotes, backticks or dollar signs that delimit it, where the line states it. */
function writtenTerm({ quoted, variable, environment, bare }: TCaptured): string | undefined {
	if (quoted !== undefined) return `"${quoted}"`;
	if (variable !== undefined) return `\`${variable}\``;
	return environment === undefined ? bare : `$${environment}$`;
}

// C-DECISION: a binding's value in quotes is one quoted term, so a quote within its text is written after a backslash. A value such as `"a" and "b"` starts and ends with
// a quote too, and a reader that took all between them as one text would hide the list, or the statement, that follows the first text.
/** What a line states for a placeholder of `domain`, or undefined where it doesn't state it. A term of a domain whose term is its whole text keeps its quotes and backticks. */
function statedTerm(captured: TCaptured, domain: string): TStatedTerm | undefined {
	const written = writtenTerm(captured);
	if (written === undefined) return undefined;
	if (WHOLE_TEXT_DOMAINS.includes(domain)) return { term: written.trim(), origin: Origin.defined };
	const { quoted, variable, environment } = captured;
	const delimited = domain !== DOMAIN_BINDING_VALUE || isQuotedTerm(written) || /^`[^`]*`$/.test(written);
	if (quoted !== undefined && delimited) return { term: quotedText(quoted), origin: Origin.quoted };
	if (variable !== undefined && delimited) return { term: variable, origin: Origin.var };
	return environment === undefined ? bareTerm(written, domain) : { term: environment, origin: Origin.env };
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

/** Returns the snippet that an editor writes a phrase by: its line with a numbered stop at each part, so `{name}` and `{name: number}` become `${1:name}`. */
export const phraseSnippet = (pattern: string): string =>
	renderStepLine(pattern, Object.fromEntries(phraseParts(pattern).flatMap(({ name, optional }, at) => (optional ? [] : [[name, `\${${at + 1}:${name}}`]]))), []);

/** Whether a run reads the quoted term that states `text`, for a parameter of the domain `takes`, as `text`. A term has no form for a line break, or for a text that a
 *  run reads as a variable's value: a filled domain reads each name in braces within its term, another written domain reads none, and any other domain reads a term that
 *  is one name in braces. */
export const statesText = (text: string, takes: Pick<TRegisteredDomain, "written" | "filled"> | undefined): boolean =>
	onOneLine(text) === text && (takes?.filled === true ? namesInBraces(text).length === 0 : takes?.written === true || bracedName(text) === undefined);

/** A value as a line states it literally for a parameter of `domain`: a statement as its line, a number or a boolean as
 *  written, a composite as JSON, and text quoted, with each line break as its escape, so the term stays on its line. */
export function literalTerm(value: unknown, domain: string | undefined): string {
	if ((domain !== undefined && WHOLE_TEXT_DOMAINS.includes(domain)) || typeof value === "number" || typeof value === "boolean") return String(value);
	if (typeof value === "object" && value !== null) return onOneLine(JSON.stringify(value));
	return quotedTerm(onOneLine(String(value)));
}

/** A resolved line's value as a line writes it: a literal as `literalTerm` states it, a variable in backticks, an environment variable between dollar signs, and a name as it is. */
export function writtenValue({ term, domain, origin }: TStepValue): string {
	if (origin === Origin.quoted) return literalTerm(term, domain);
	if (origin === Origin.var) return `\`${term}\``;
	return origin === Origin.env ? `$${term}$` : term;
}

/** A value a call states as data, as a line states it for a parameter of `domain`. A binding's text is a template, so each name in braces the data holds is written as text, and
 *  its bare `true` would be a name, so a boolean is written as its text. */
export const dataTerm = (value: unknown, domain: string | undefined): string =>
	domain === DOMAIN_BINDING_VALUE ? templateOf(literalTerm(typeof value === "boolean" ? String(value) : value, domain)) : literalTerm(value, domain);

/** The line a call renders as: its step's pattern with each value the call states written as a line states it literally for its
 *  part's domain. A part the call doesn't state stays as the pattern names it, so the line doesn't resolve, and dispatch refuses
 *  the call after its gate. */
export const lineOfCall = (pattern: string, input: Readonly<Record<string, unknown>>): string =>
	renderStepLine(pattern, Object.fromEntries(phraseParts(pattern).flatMap(({ name, domain }) => (input[name] === undefined ? [] : [[name, dataTerm(input[name], domain)]]))), []);

/** The refusal of a call that states a key the pattern `gwta` doesn't name as a parameter, which names the key and the pattern. */
export const undeclaredParameterRefusal = (key: string, gwta: string): string =>
	`"${key}" isn't a parameter of the pattern \`${gwta}\`; state only the parameters its placeholders name`;

/** Each parameter of a call from a transport as a step value: its term the value the call states, and its value the one
 *  `values` holds. A validated call's values are validated and coerced by validateToolInput, so each value is carried
 *  through and `StepArguments` doesn't resolve it again. Each key keeps the domain its placeholder declares, and a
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
