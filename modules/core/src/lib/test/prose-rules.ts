/**
 * The Writing rules a pattern detects, and the violations they find in the prose of source files (prose-sources.ts). A word
 * in backticks, in an address or in an identifier isn't prose.
 */
import { existsSync, lstatSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import * as z from "zod";
import { listedFiles } from "../adapters/listed-files.js";
import { SCHEMA_KEY } from "../adapters/schema-href.js";
import { GIT_DIR } from "../domains/protocol.js";
import { isProseFile, proseBlocks, type TProseBlock, type TProseKind } from "./prose-sources.js";

export type { TProseKind } from "./prose-sources.js";
export const PROSE_RULE_IDS = ["the-run", "banned-word", "em-dash", "first-person", "second-person"] as const;
export type TProseRuleId = (typeof PROSE_RULE_IDS)[number];
/** The JSON schema of a `prose.allowed.json` allowance file. */
export const ProseAllowanceSchema = z.object({
	[SCHEMA_KEY]: z.string().optional(),
	persons: z.array(z.string().min(1)),
	entries: z.array(z.object({ file: z.string().min(1), rule: z.enum(PROSE_RULE_IDS), text: z.string().min(1).optional(), reason: z.string().min(1) })),
});
/** A line of prose, with the number of the source line where it starts. */
export type TProseSegment = { line: number; text: string; kind: TProseKind };
/**
 * A violation a file holds on purpose: the file by its path from the repository root, the rule, text of the segment that
 * contains the match, and why. An entry without a text allows each violation of the rule in the file, as one whose texts
 * are all sent to a model.
 */
export type TAllowed = { file: string; rule: TProseRuleId; text?: string; reason: string };
/** What a consumer allows: the violations its files hold on purpose, and the names of the fixture persons its prose names as subjects. */
export type TAllowance = { entries: readonly TAllowed[]; persons: readonly string[] };
export type TProseViolation = { line: number; rule: TProseRuleId; kind: TProseKind; match: string; text: string };
/** The violations in one file, by its path from its repository root. */
export type TProseFile = { repository: string; path: string; violations: TProseViolation[] };
/** A word of a block, as its lower case form with a straight apostrophe and without a possessive ending. */
export type TWord = { start: number; end: number; lower: string; possessive: boolean };
/**
 * A block of prose as the rules read it: its text, its text with code, addresses and markup masked, its words, where each
 * sentence ends, the quoted spans within one sentence, and the fixture persons it may name.
 */
export type TReadBlock = { kind: TProseKind; text: string; masked: string; words: TWord[]; breaks: number[]; quotes: [number, number][]; persons: ReadonlySet<string> };
/** A pattern's match in a block. */
export type TFound = { block: TReadBlock; start: number; end: number; word: string };
export type TProseRule = { id: TProseRuleId; pattern: RegExp; instead: string; allows?: (found: TFound) => boolean };

type TScan = { violations: TProseViolation[]; used: Set<TAllowed> };
/** A span the rules don't read, and how it is masked when part of it stays readable. */
type TUnreadSpan = { pattern: RegExp; mask?: (found: string) => string };

export const NO_ALLOWANCE: TAllowance = { entries: [], persons: [] };

/** What an unread character becomes: it isn't a word character or whitespace, so a phrase doesn't match across it. */
const MASK = "\uFFFC";
/** What the edge of a masked span becomes where the text inside it reads as its own sentence. */
const SPAN_BREAK = "|";
const UNMASKED = /[^\n]/g;
const maskAll = (found: string): string => found.replace(UNMASKED, MASK);
/** Attributes of markup whose value a person reads: a tooltip, a label, an image's text and a field's hint. */
const READABLE_ATTRIBUTE = /(\b(?:title|aria-label|alt|placeholder)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi;
const CSS_DECLARATIONS_OR_COMMENT = /\/\*([\s\S]*?)\*\/|[^\n]/g;

/** Markup masked but for the values of its readable attributes, each read as its own sentence. */
function maskTag(tag: string): string {
	let masked = "";
	let at = 0;
	for (const found of tag.matchAll(READABLE_ATTRIBUTE)) {
		const value = found[2] ?? found[3] ?? "";
		const opens = found.index + (found[1]?.length ?? 0);
		masked += `${maskAll(tag.slice(at, opens))}${SPAN_BREAK}${value}${SPAN_BREAK}`;
		at = opens + value.length + 2;
	}
	return `${masked}${maskAll(tag.slice(at))}`;
}

/** A CSS rule's declarations masked, and the comments among them read as their own sentences. */
function maskDeclarations(rule: string): string {
	return rule.replace(CSS_DECLARATIONS_OR_COMMENT, (_part, comment: string | undefined) => (comment === undefined ? MASK : `${SPAN_BREAK}*${comment}*${SPAN_BREAK}`));
}

/**
 * The spans the rules don't read, in the order they are masked: a test's title cited after its file, code in backticks, an
 * address, an email address, a link's target, markup, a substitution, a CSS rule's declarations, a single-quoted keyword
 * ('none'), a double-quoted single token ("known"), a double-quoted label after an article or a possessive (a "go to"), and
 * the words an arrow joins (say → ask). A substitution is masked before the CSS rule that holds it.
 */
const UNREAD_SPANS: readonly TUnreadSpan[] = [
	{ pattern: /(?<=`[^`\s]+\.test\.ts`\s+)"[^"\n]+"/g },
	{ pattern: /(`+)[\s\S]*?\1/g },
	{ pattern: /\b[a-z][a-z\d+.-]*:\/\/[^\s<>"'`)\]]+/gi },
	{ pattern: /\bwww\.[^\s<>"'`)\]]+/gi },
	{ pattern: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
	{ pattern: /\]\([^)\s]*\)/g },
	{ pattern: /<\/?[a-z][^<>]*>/gi, mask: maskTag },
	{ pattern: /\$\{[^}]*\}/g },
	{ pattern: /\{\s*(?:\/\*[\s\S]*?\*\/\s*)*(?:--)?[a-z][a-z-]*\s*:[^{}]*\}/gi, mask: maskDeclarations },
	{ pattern: /'[^'\s]+'/g },
	{ pattern: /"[^"\s]+"|“[^”\s]+”/g },
	{ pattern: /(?<=\b(?:an?|the|[\p{L}\p{N}_]+['’]s)\s+)(?:"[^"\n]{1,80}"|“[^”\n]{1,80}”)/giu },
	{ pattern: /[\p{L}\p{N}_]+(?=\s*(?:→|->|⇒)\s*[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_]\s*(?:→|->|⇒)\s*)[\p{L}\p{N}_]+/gu },
];
const WORD = /[\p{L}\p{N}_]+(?:['’]\p{L}+)*/gu;
const WORD_CHARACTER = /^[\p{L}\p{N}_]$/u;
const POSSESSIVE = /'s$/;
const CURLY_APOSTROPHE = /’/g;
/** Characters that join two words into one identifier: kebab-case, dotted, path, scheme, assignment and email names. */
const IDENTIFIER_JOINS = new Set(["-", ".", "/", ":", "=", "@"]);
/** Characters that make the word after them an identifier: `$name`, `#Type`, `@tag`, `%I`, `\n`. */
const IDENTIFIER_SIGILS = new Set(["$", "#", "@", "%", "\\"]);
const SENTENCE_BREAK = /[.!?](?=[\s"'’”)\]*_]|$)|[;:](?=\s|$)|[()[\]{}|—–→•]|\n\s*\n/g;
/** A quoted span within one sentence and one table cell: the prose mentions what it quotes. */
const QUOTED_SPAN = /"[^"|.!?]{1,200}[.!?,]?"|“[^”|.!?]{1,200}[.!?,]?”/g;
const WHITESPACE = /^\s+$/;
const WHITESPACE_RUN = /\s+/g;
/** A speaker named at the start of a block, whose words follow: `Lawrence: I have known …`. */
const ATTRIBUTION = /^\s*(\p{L}+):\s/u;
/** A block that names the record of a test run or the supervision of one, where `the run` names that run rather than actuality. */
const SUPERVISED_RUN = /\b(?:test\s+runs?|supervis\w*|SUPERVISOR\w*)\b/i;

/** Words before a capital `I` that make it a roman numeral: `Part I`. */
const NUMBERED_PARTS = new Set(["part", "chapter", "section", "appendix", "volume", "phase", "stage", "tier", "level", "class", "type", "article", "annex", "schedule"]);
const ROMAN_ONE = "I";
const ESCAPE = "\\";

function isWordCharacter(character: string): boolean {
	return WORD_CHARACTER.test(character);
}

/** True where the span isn't part of an identifier: a camelCase, snake_case, kebab-case, dotted, path or sigil name. */
function isWholeWord(text: string, start: number, end: number): boolean {
	const before = text.charAt(start - 1);
	const joinedBefore =
		isWordCharacter(text.charAt(start)) && (isWordCharacter(before) || IDENTIFIER_SIGILS.has(before) || (IDENTIFIER_JOINS.has(before) && isWordCharacter(text.charAt(start - 2))));
	const joinedAfter =
		isWordCharacter(text.charAt(end - 1)) && (isWordCharacter(text.charAt(end)) || (IDENTIFIER_JOINS.has(text.charAt(end)) && isWordCharacter(text.charAt(end + 1))));
	return !joinedBefore && !joinedAfter;
}

function readBlock({ kind, lines }: TProseBlock, persons: ReadonlySet<string>): TReadBlock {
	const text = lines.map(({ text }) => text).join("\n");
	const masked = UNREAD_SPANS.reduce((current, { pattern, mask }) => current.replace(pattern, mask ?? maskAll), text);
	const words = [...masked.matchAll(WORD)]
		.filter((found) => isWholeWord(masked, found.index, found.index + found[0].length))
		.map((found) => {
			const lower = found[0].toLowerCase().replace(CURLY_APOSTROPHE, "'");
			return { start: found.index, end: found.index + found[0].length, lower: lower.replace(POSSESSIVE, ""), possessive: POSSESSIVE.test(lower) };
		});
	const ends = (pattern: RegExp) => [...masked.matchAll(pattern)].map((found) => found.index + found[0].length);
	const quotes = [...masked.matchAll(QUOTED_SPAN)].map((found): [number, number] => [found.index, found.index + found[0].length]);
	return { kind, text, masked, words, breaks: ends(SENTENCE_BREAK), quotes, persons };
}

/** The last of `ends` at or before `at`, or the block's start. */
function lastEnd(ends: readonly number[], at: number): number {
	return ends.reduce((start, end) => (end <= at && end > start ? end : start), 0);
}

function sentenceStart(block: TReadBlock, at: number): number {
	return lastEnd(block.breaks, at);
}

function wordsBetween(block: TReadBlock, from: number, to: number): TWord[] {
	return block.words.filter((word) => word.start >= from && word.end <= to);
}

/** The words of the sentence before `at`, in order. */
function sentenceWords(block: TReadBlock, at: number): TWord[] {
	return wordsBetween(block, sentenceStart(block, at), at);
}

/** The last word of the sentence that ends before `at`. */
function lastWordBefore(block: TReadBlock, at: number): TWord | undefined {
	return sentenceWords(block, at).at(-1);
}

/** The word right before `at`, where only whitespace separates them. */
function wordBefore(block: TReadBlock, at: number): TWord | undefined {
	const before = lastWordBefore(block, at);
	return before !== undefined && WHITESPACE.test(block.masked.slice(before.end, at)) ? before : undefined;
}

/** True where the match lies in a quoted span of one sentence, which mentions the words rather than using them. */
function insideQuote({ block, start, end }: TFound): boolean {
	return block.quotes.some(([from, to]) => from < start && end < to);
}

/** An escaped em-dash in a string is code that writes one, since the string's own text holds the character it escapes. */
function escapedInString({ block, word }: TFound): boolean {
	return block.kind === "string" && word.startsWith(ESCAPE);
}

/** `I` as a roman numeral, after the word it numbers: `Part I`. */
function romanNumeral({ block, start, word }: TFound): boolean {
	const before = wordBefore(block, start);
	return word === ROMAN_ONE && before !== undefined && NUMBERED_PARTS.has(before.lower);
}

/** A block that opens with a fixture person's name and a colon holds that person's words. */
function attributed({ block }: TFound): boolean {
	const speaker = ATTRIBUTION.exec(block.masked)?.[1];
	return speaker !== undefined && block.persons.has(speaker.toLowerCase());
}

export const PROSE_RULES: readonly TProseRule[] = [
	{
		id: "the-run",
		pattern: /\b(?:the|this)\s+(?:(?:whole|full|entire|live|current)\s+)?run\b(?!\s+(?:document|record|individual|steps|tools)\b)/gi,
		instead: 'Write "actuality" for the live system and its results.',
		allows: (found) => insideQuote(found) || SUPERVISED_RUN.test(found.block.text),
	},
	{
		id: "banned-word",
		pattern:
			/\b(?:honest|honestly|honesty|dishonest|dishonestly|dishonesty|being\s+straight|altitude|fold|folds|folded|folding|seams?|blast\s+radius|bake|bakes|baked|baking|load-bearing|earn|earns|earned|earning|pay\s+for|pays|paid|paying|costs?|armed|mint|mints|minted|minting)\b/gi,
		instead: "Write the plain technical term for the operation or the quantity.",
		allows: insideQuote,
	},
	{
		id: "em-dash",
		pattern: /—|&mdash;|&#8212;|&#x2014;|\\u2014|\\u\{2014\}|(?<=\s)–(?=\s)/g,
		instead: "Write a separate sentence, or use a colon or a comma.",
		allows: escapedInString,
	},
	{
		id: "first-person",
		pattern: /\b(?:[Ww]e|[Oo]urs?|[Oo]urselves|[Uu]s|[Ll]et['’]s|I|[Mm]y|[Mm]ine|[Mm]e|[Mm]yself)\b/g,
		instead: "Name the subject: the code, the module, the person or the reader.",
		allows: (found) => insideQuote(found) || romanNumeral(found) || attributed(found),
	},
	{
		id: "second-person",
		pattern: /\b(?:you|yours?|yourself|yourselves)\b/gi,
		instead: 'Give an instruction as a command, such as "Sign in to approve this", or describe the situation by its subject.',
		allows: (found) => found.block.kind !== "string" || insideQuote(found) || attributed(found),
	},
];

/** The prose of a file a rule reads, a segment per line, in source order. */
export function proseOf(path: string, text: string): TProseSegment[] {
	return proseBlocks(path, text)
		.flatMap(({ kind, lines }) => lines.filter(({ text }) => text !== "").map(({ line, text }) => ({ line, text, kind })))
		.sort((a, b) => a.line - b.line);
}

/** An allowed entry's text that contains the match, which starts at `column` of the segment. */
function covers(segment: string, allowedText: string, column: number, length: number): boolean {
	for (let at = segment.indexOf(allowedText); at !== -1; at = segment.indexOf(allowedText, at + 1)) {
		if (at <= column && column + length <= at + allowedText.length) return true;
	}
	return false;
}

function scan(path: string, text: string, allowance: TAllowance): TScan {
	const allowedHere = allowance.entries.filter((entry) => entry.file === path);
	const persons = new Set(allowance.persons.map((person) => person.toLowerCase()));
	const used = new Set<TAllowed>();
	const found: { violation: TProseViolation; column: number }[] = [];
	for (const prose of proseBlocks(path, text)) {
		const block = readBlock(prose, persons);
		const { kind, lines } = prose;
		const lineStarts: number[] = [];
		let offset = 0;
		for (const { text } of lines) {
			lineStarts.push(offset);
			offset += text.length + 1;
		}
		for (const rule of PROSE_RULES) {
			for (const match of block.masked.matchAll(rule.pattern)) {
				const start = match.index;
				const end = start + match[0].length;
				if (!isWholeWord(block.masked, start, end) || rule.allows?.({ block, start, end, word: match[0] })) continue;
				const index = lineStarts.findLastIndex((lineStart) => lineStart <= start);
				const segment = lines[index];
				const lineStart = lineStarts[index];
				if (segment === undefined || lineStart === undefined) throw new Error(`${path}: a match at ${start} lies outside the lines of its block`);
				const column = start - lineStart;
				const entry = allowedHere.find(
					(candidate) =>
						candidate.rule === rule.id && (candidate.text === undefined || covers(segment.text, candidate.text, column, Math.min(end - start, segment.text.length - column))),
				);
				if (entry !== undefined) {
					used.add(entry);
					continue;
				}
				found.push({ violation: { line: segment.line, rule: rule.id, kind, match: block.text.slice(start, end).replace(WHITESPACE_RUN, " "), text: segment.text }, column });
			}
		}
	}
	const violations = found.sort((a, b) => a.violation.line - b.violation.line || a.column - b.column).map(({ violation }) => violation);
	return { violations, used };
}

/** The violations in a file's prose, apart from those the allowance names for the file. `path` is the file's path from the repository root. */
export function violationsIn(path: string, text: string, allowance: TAllowance = NO_ALLOWANCE): TProseViolation[] {
	return scan(path, text, allowance).violations;
}

const ALLOWED_KEYS = ["file", "rule", "text", "reason"];
const ALLOWANCE_KEYS = [SCHEMA_KEY, "entries", "persons"];

function isAllowed(entry: unknown): entry is TAllowed {
	if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return false;
	const fields: Record<string, unknown> = { ...entry };
	const { file, rule, text, reason } = fields;
	return (
		Object.keys(fields).every((key) => ALLOWED_KEYS.includes(key)) &&
		typeof file === "string" &&
		file !== "" &&
		PROSE_RULE_IDS.some((id) => id === rule) &&
		(text === undefined || (typeof text === "string" && text !== "")) &&
		typeof reason === "string" &&
		reason.trim() !== ""
	);
}

/** The refusal of an allowance that isn't an object holding its entries and persons. */
export const notAllowanceRefusal = (source: string): string => `${source} isn't an object holding "entries" and "persons"`;
/** The refusal of an allowance whose schema path isn't a string. */
export const schemaPathRefusal = (source: string): string => `${source} "${SCHEMA_KEY}" isn't a schema path string`;
/** The refusal of an allowance that holds keys other than the ones it states. */
export const unknownAllowanceKeysRefusal = (source: string, unknownKeys: string[]): string =>
	`${source} holds ${unknownKeys.join(", ")}, which isn't one of ${ALLOWANCE_KEYS.join(", ")}`;
/** The refusal of an allowance whose entry at `index` isn't an allowed entry. */
export const entryRefusal = (source: string, index: number): string =>
	`${source} entry ${index} isn't { file, rule, text?, reason } with a reason, and a rule of ${PROSE_RULE_IDS.join(", ")}`;
/** The refusal of an allowance whose persons aren't an array of names. */
export const personsRefusal = (source: string): string => `${source} "persons" isn't an array of names`;
/** The refusal of the allowed entries that match no violation in the files a call reads, each listed as its file, rule, and text where it states one. */
export const staleEntriesRefusal = (stale: readonly TAllowed[]): string =>
	`An allowed entry doesn't match a violation, so its text has changed or the violation is gone: ${stale.map(({ file, rule, text }) => `${file} ${rule}${text === undefined ? "" : ` "${text}"`}`).join("; ")}`;

/** The allowance a parsed JSON value states: `entries`, each checked for a file, a rule, the text where it states one, and a reason, and `persons`, each a name. */
export function allowanceFrom(value: unknown, source: string): TAllowance {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(notAllowanceRefusal(source));
	const fields: Record<string, unknown> = { ...value };
	const { entries, persons } = fields;
	const schema = fields[SCHEMA_KEY];
	const unknownKeys = Object.keys(fields).filter((key) => !ALLOWANCE_KEYS.includes(key));
	if (unknownKeys.length > 0) throw new Error(unknownAllowanceKeysRefusal(source, unknownKeys));
	if (schema !== undefined && typeof schema !== "string") throw new Error(schemaPathRefusal(source));
	if (!Array.isArray(entries)) throw new Error(`${source} "entries" isn't an array of allowed entries`);
	if (!Array.isArray(persons) || !persons.every((person): person is string => typeof person === "string" && person !== "")) throw new Error(personsRefusal(source));
	return {
		entries: entries.map((entry: unknown, index) => {
			if (!isAllowed(entry)) throw new Error(entryRefusal(source, index));
			return entry;
		}),
		persons,
	};
}

/** The nearest directory at or above `dir` that holds `.git`. An allowed entry names its file by the path from there. */
function repositoryOf(dir: string): string {
	for (let at = dir; ; at = dirname(at)) {
		if (existsSync(join(at, GIT_DIR))) return at;
		if (dirname(at) === at) throw new Error(`${dir} isn't in a git repository, and an allowed entry names its file by the path from the repository root`);
	}
}

/** The prose files under `roots` of the repository at `repository`, each by its path from the repository's root, as one listing of the repository holds them.
 *  A symbolic link isn't read, since its target is another path's file. */
export function filesUnder(repository: string, roots: readonly string[]): string[] {
	return listedFiles(repository, roots).filter((file) => isProseFile(basename(file)) && lstatSync(join(repository, file)).isFile());
}

/**
 * The violations in the prose files under each root, by file. `exclude` matches a file's path from its repository root. An
 * allowed entry throws where it names a file this call reads and doesn't match a violation in it, since its text changed or
 * the violation is gone.
 */
export function proseViolations(roots: readonly string[], options: { exclude?: readonly RegExp[]; allowance?: TAllowance }): TProseFile[] {
	const exclude = options.exclude ?? [];
	const allowance = options.allowance ?? NO_ALLOWANCE;
	const files = new Map<string, { repository: string; path: string }>();
	const directories = new Map<string, string[]>();
	const hold = (repository: string, path: string): void => {
		if (!exclude.some((pattern) => path.search(pattern) !== -1)) files.set(join(repository, path), { repository, path });
	};
	for (const root of roots.map((given) => resolve(given))) {
		const isDirectory = statSync(root).isDirectory();
		const repository = repositoryOf(isDirectory ? root : dirname(root));
		const path = relative(repository, root).split(sep).join("/");
		if (isDirectory) directories.set(repository, [...(directories.get(repository) ?? []), path]);
		else hold(repository, path);
	}
	for (const [repository, under] of directories) for (const path of filesUnder(repository, under)) hold(repository, path);
	const used = new Set<TAllowed>();
	const read = new Set<string>();
	const reports = [...files.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.flatMap(([file, { repository, path }]) => {
			read.add(path);
			const { violations, used: usedHere } = scan(path, readFileSync(file, "utf8"), allowance);
			for (const entry of usedHere) used.add(entry);
			return violations.length > 0 ? [{ repository, path, violations }] : [];
		});
	const stale = allowance.entries.filter((entry) => read.has(entry.file) && !used.has(entry));
	if (stale.length > 0) throw new Error(staleEntriesRefusal(stale));
	return reports;
}
