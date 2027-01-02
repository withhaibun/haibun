/**
 * The rules of a repository's steps, read from its steppers and from the features and the tests that call them. A feature line, a
 * kireji call, a waypoint or a unit test exercises every step, since a step that doesn't run isn't shown to work (unexercised). The
 * count of declared steps only falls, so a change that adds a step removes one that it replaces (step count). A step's pattern
 * doesn't filter, bound, page, order or count its own list, since a combinator applies each of those to a plain read (list
 * operation). A domain whose products hold a list of records or a count declares its list, so a combinator reads it (undeclared
 * list). A step's pattern reads as a line of the flat grammar the plan builds towards, so it holds none of the operators that
 * grammar reserves, no comma that separates none of its arguments, and none of the comparison names it evaluates itself. The
 * lexicon of a repository's concerns states the common noun, singular and plural, of each persisted domain and the action
 * phrase of each step, so a line's noun and a surface's label come from a declaration (unnamed domain, unphrased step). A step
 * that takes a path of the host requires the read or the write of the host's files, in a parameter of that domain alone, and no other step requires either (misstated files). An option that
 * names a path states what the instance keeps there (unstated path option). A
 * step that takes an address and may send a request to it isn't a read (address read). A check answers with its verdict, so its products state
 * what it found without a boolean that restates it (check answer). A waypoint about a record takes a reference to it, so a record that isn't held
 * leaves it unknown (record text).
 */
import { stepMethodName } from "../steps/domains/step-method.js";
import { STATEMENT_BINDING_PATTERN, VALUE_BINDING_PATTERN } from "../steps/domains/binding.js";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import * as ts from "../adapters/typescript-source.js";
import { itemAt } from "../domains/item-at.js";
import { builtFileOf } from "../adapters/dependency-state.js";
import { gitEnv } from "../adapters/listed-files.js";
import * as z from "zod";
import { AStepper, declaredDomains, declaredPhrases, READING, type IHasOptions, type TStepperStep } from "../steps/domains/stepper.js";
import { FILE_USE_NAMES, FILE_USES } from "../steps/domains/host-files.js";
import { isPersisted, type TDomainDefinition } from "../domains/resources.js";
import { namedInterpolation } from "../steps/derivations/named-vars.js";
import { constructorName } from "../domains/constructor-name.js";
import type { TFound } from "./baseline.js";
import { EXIT_FUNCTIONS } from "./package-surfaces.js";
import { nodesOf, parsedText, sourceFiles, TEST_MODULE } from "./repository-files.js";
import { LOOSENESS, loosenessOf, JOINING_WORDS } from "../steps/domains/connectives.js";
import { productDomains } from "../steps/domains/contract.js";
import { actionsRequired, isRead, stepRequirements } from "../domains/actions.js";
import { QUALIFIER, type TQualifier } from "../domains/qualifiers.js";
import { AccessQueryLevelSchema } from "../domains/access-levels.js";
import { MODIFIER, MODIFIER_ORDER, MODIFIER_USE, modifierGroup, type TModifier } from "../domains/modifiers.js";
import { DOMAIN_ACCESS_LEVEL, DOMAIN_DURATION, DOMAIN_INSTANCE_ADDRESS, DOMAIN_LINK, DOMAIN_STRING, DOMAIN_TEXT, domainParts, HOST_PATH_DOMAINS } from "../domains/domains.js";
import { CountedFields } from "../domains/counted-pages.js";
import { OUTSIDE_ACTION } from "../domains/vocabularies.js";
import { MEDIA_TYPE } from "../domains/media-types.js";

export const UNEXERCISED = "isn't exercised by a feature line, a kireji call, a waypoint or a unit test";
export const DECLARED_STEPS = "declares steps";
export const UNLISTED_CHANGES = "writes without listing its writes beyond its products in contract.changes";
export const OWN_PRODUCTS = "returns records of a stored type without contract.written or readsRecordsAt, so it writes them itself";
export const UNNAMED_WRITER = "writes records of a type whose declaration names the steps that write it, and isn't one of them";
export const UNWRITING_WRITER = "is named as a step that writes a type, and doesn't state in its contract that it writes the type";
export const UNDECLARED_WRITER = "is named as a step that writes a type, and no stepper declares it";
export const LIST_OPERATION = "filters, bounds, pages, orders or counts its own list";
export const UNDECLARED_LIST = "returns a list of records or a count its domain doesn't declare as a list";
export const UNINDEXED_FILTER = "filters or orders a quantifier's members by a field its domain doesn't index";
export const CHECK_ANSWER = "is a check whose products hold a boolean, where its result's verdict states what it found";
export const RECORD_TEXT = "is a waypoint that compares a record's id with its own text parameter, where a reference to the record names it";
export const UNUSED_SELECTION = "names as a selection a step whose pattern doesn't operate on a list";
export const UNDECLARED_EFFECT = "is a step of a stepper whose file reaches outside the store, and doesn't state the Action type of what it does there";
export const ADDRESS_READ = "is a read that takes an address, in a stepper that opens connections";
export const QUALIFIER_DOMAIN = "takes the domain of a qualifier, which only the qualifier's own step takes";
export const STATED_ACCESS_LEVEL = "takes an access level in a slot of its own, which a qualifier states for each step of its statement";
export const RESTATED_QUALIFIER = "restates a qualifier's phrase, which only the qualifier's own step states";
export const MODIFIER_DOMAIN = "takes the domain of a modifier outside the modifier's own group at its pattern's end";
export const RESTATED_MODIFIER = "states a modifier's condition in a slot that isn't the modifier's own group at its pattern's end";
export const RESTATED_TIME_LIMIT = "states a time limit, which only the step that reads `until` states";
export const RESERVED_OPERATOR = "holds an operator its pattern reads as a construct of the flat grammar";
export const PROSE_COMMA = "holds a comma that separates none of its pattern's arguments";
export const COMPARATOR_NAME = "holds a comparator name the flat grammar evaluates itself";
export const UNNAMED_DOMAIN = "persists records of a domain whose concerns state no common noun, singular and plural";
export const UNPHRASED_STEP = "states no action phrase in its stepper's concerns, which every step states";
export const UNUSED_PHRASE = "states an action phrase for no step the stepper declares";
export const UNSTATED_FILES = "takes a path of the host and requires no action of the host's files";
export const PATHLESS_FILES = "requires an action of the host's files and takes no path of the host, so the stated directories don't bound what it opens";
export const UNJUDGED_PATH = "takes a path of the host as one of several domains, so the path isn't judged";
export const UNSTATED_PATH_OPTION = "names a path and doesn't state what the instance keeps there";
export const UNDECLARED_MEDIA = "holds markdown in its description without declaring descriptionMedia as markdown";
/** The file a repository's count of declared steps is recorded under: the repository itself. */
export const REPOSITORY_FILE = ".";

/** How a step's pattern reads a line: as a phrase with placeholders, or as the exact line. */
type TPatternKind = "gwta" | "exact";
/** A step a stepper declares: the stepper's source file and name, its key and pattern, and what the rules read of it. */
export type TDeclaredStep = {
	file: string;
	stepper: string;
	key: string;
	kind: TPatternKind;
	pattern: string;
	parameters: boolean;
	read: boolean;
	/** Whether it states the level of the store records it reads. */
	readsRecords: boolean;
	products: boolean;
	/** Whether the step applies a listing to its statement's list: a list combinator. */
	combinator: boolean;
	/** The domains its products are, by name. */
	productDomains: readonly string[];
	/** Whether its contract lists the writes beyond its products in `changes`. */
	listsChanges: boolean;
	/** The stored labels of the record types listed by the lines of its contract's `changes`. */
	changedTypes: readonly string[];
	/** The relations of the edges listed by the lines of its contract's `changes`. */
	changedEdges: readonly string[];
	/** Whether its contract names the verb through which dispatch writes its products. */
	written: boolean;
	/** Whether the step declares the comparison its pattern states of one of its placeholders. */
	declaresComparison: boolean;
	/** The action phrase its stepper's concerns state for it, where they state one. */
	phrase?: string;
	/** The reading its statement is read by, where it states one. */
	reading?: string;
};

/** A feature source: a feature file, a kireji feature or background, a waypoint library's background, or a guide run as a feature. */
const FEATURE_SOURCE = /\.feature(\.ts)?$|\/(features|backgrounds)\/[^/]+\.ts$|^AGENTS\.md$/;
const SOURCE = /\.tsx?$/;
/** The word a template's substitution stands for in a line, which a placeholder matches. */
const SUBSTITUTED = "X";
/** The kireji function that returns a stepper's steps as functions of their inputs. */
const WITH_ACTION = "withAction";
const STEPPER_FILE = /-stepper\.ts$/;

/** Each stepper class `files` export, constructed without an argument as a config constructs it, with the file by its path from the repository root. */
export async function steppersIn(repository: string, files: readonly string[]): Promise<{ file: string; stepper: AStepper }[]> {
	const loaded = await Promise.all(files.map(async (file) => ({ file, exported: Object.values((await import(join(repository, file))) as Record<string, unknown>) })));
	return loaded.flatMap(({ file, exported }) =>
		[...new Set(exported)]
			.filter((C): C is new () => AStepper => typeof C === "function" && C.prototype instanceof AStepper && C.length === 0)
			.map((C) => ({ file, stepper: new C() })),
	);
}

/** Each stepper class that a stepper file under `roots` exports and a config loads. */
export const steppersUnder = (repository: string, roots: readonly string[]): Promise<{ file: string; stepper: AStepper }[]> =>
	steppersIn(
		repository,
		sourceFiles(repository, roots).filter((file) => STEPPER_FILE.test(file)),
	);

/** Each stepper class that `steppersUnder` names, constructed from the package's build, which a script that node runs loads in place of its sources. */
export const builtSteppersUnder = (repository: string, roots: readonly string[]): Promise<{ file: string; stepper: AStepper }[]> =>
	steppersIn(
		repository,
		sourceFiles(repository, roots)
			.filter((file) => STEPPER_FILE.test(file))
			.map((file) => relative(repository, builtFileOf(join(repository, file)))),
	);

/** Each step `steppers` declare, with its stepper's source file. A step a stepper inherits from another stepper in `steppers`
 *  is that stepper's, so it is listed once. */
export function declaredSteps(steppers: readonly { file: string; stepper: AStepper }[]): TDeclaredStep[] {
	const seen = new Set<string>();
	return steppers.flatMap(({ file, stepper }) =>
		Object.entries(stepper.steps).flatMap(([key, step]) => {
			const pattern = step.gwta ?? step.exact;
			const { stepper: declaredBy, phrases } = declaredIn(stepper, key, pattern);
			if (pattern === undefined || seen.has(`${declaredBy}.${key}`)) return [];
			seen.add(`${declaredBy}.${key}`);
			const kind: TPatternKind = step.gwta === undefined ? "exact" : "gwta";
			const changes = step.contract?.changes ?? [];
			const declaredDomains = productDomains(step);
			const combinator = step.transformsList !== undefined;
			const declared = {
				file,
				stepper: declaredBy,
				key,
				kind,
				pattern,
				parameters: pattern.includes("{"),
				read: isRead(step),
				readsRecords: step.readsRecordsAt !== undefined,
				products: declaredDomains.length > 0,
			};
			return [
				{
					...declared,
					combinator,
					productDomains: declaredDomains,
					listsChanges: step.contract?.changes !== undefined,
					changedTypes: changes.flatMap((change) => ("persistedAs" in change ? [change.persistedAs] : [])),
					changedEdges: changes.flatMap((change) => ("relation" in change ? [change.relation] : [])),
					written: step.contract?.written !== undefined,
					declaresComparison: step.compares !== undefined,
					phrase: phrases[key],
					reading: step.reading,
				},
			];
		}),
	);
}

/** The topmost class in `stepper`'s chain whose instance declares `key` with `pattern`, by name, with the action phrases its
 *  concerns state: a step is its stepper's, so its phrase is stated by the concerns of the stepper that declares it. */
function declaredIn(stepper: AStepper, key: string, pattern: string | undefined): { stepper: string; phrases: Readonly<Record<string, string>> } {
	let declared = { stepper: constructorName(stepper), phrases: declaredPhrases(stepper) };
	for (let parent = Object.getPrototypeOf(stepper.constructor); parent?.prototype instanceof Object && parent.name !== "AStepper"; parent = Object.getPrototypeOf(parent)) {
		const instance = new parent() as AStepper;
		const step = instance.steps[key];
		if (step === undefined || (step.gwta ?? step.exact) !== pattern) break;
		declared = { stepper: parent.name, phrases: declaredPhrases(instance) };
	}
	return declared;
}

/** The files of a repository that git tracks or would track, by their paths from the repository root. */
export const repositoryFiles = (repository: string): string[] =>
	execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: repository, encoding: "utf-8", env: gitEnv() }).split("\n").filter(Boolean);

/** What a feature source states: its lines, and each kireji call by the key of the step it calls. */
type TStated = { lines: string[]; calls: string[] };

/** The lines and the kireji calls a kireji source states: each line of its strings, a template's substitution as a word, and
 *  each call of a function that `withAction` returned. */
function statedInKireji(source: ts.SourceFile): TStated {
	const lines: string[] = [];
	const calls: string[] = [];
	const keys = new Map<string, string>();
	for (const node of nodesOf(source)) {
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) lines.push(...node.text.split("\n"));
		else if (ts.isTemplateExpression(node)) lines.push(...[node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join(SUBSTITUTED).split("\n"));
		else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer && ts.isCallExpression(node.initializer)) {
			if (node.initializer.expression.getText(source) === WITH_ACTION)
				for (const { name, propertyName } of node.name.elements) if (name !== undefined) keys.set(name.getText(source), (propertyName ?? name).getText(source));
		} else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
			const key = keys.get(node.expression.text);
			if (key !== undefined) calls.push(key);
		}
	}
	return { lines: lines.map((line) => line.trim()).filter(Boolean), calls };
}

/** A file of a repository, by its path from the repository root, with its text. */
type TFileText = { file: string; text: string };

/** Each of `files` with its text, read once. */
const textsOf = (repository: string, files: readonly string[]): TFileText[] => files.map((file) => ({ file, text: readFileSync(join(repository, file), "utf-8") }));

/** What `files` state: each line of a feature file, and the lines and kireji calls of a TypeScript source's strings. */
function statedIn(files: readonly TFileText[]): TStated {
	const stated = files.map(({ file, text }): TStated => {
		if (!SOURCE.test(file))
			return {
				lines: text
					.split("\n")
					.map((line) => line.trim())
					.filter(Boolean),
				calls: [],
			};
		return statedInKireji(parsedText(file, text));
	});
	return { lines: stated.flatMap((s) => s.lines), calls: stated.flatMap((s) => s.calls) };
}

/** The first word of a pattern or a line, read the same way for both, so a word a colon follows, as in `Backgrounds:`, groups its
 *  lines with its step. */
const FIRST_WORD = /^[a-z][\w'-]*/i;

/** The ends of a line that a statement nested in it can state: the line, and its text after each space. */
const endsOf = (line: string): string[] => [line, ...[...line.matchAll(/ /g)].map((space) => line.slice(space.index + 1))];

/** How many lines state each step, by its stepper and key: a line states a step where the step's pattern matches the line or
 *  the end of it that follows a space, which is where a statement nested in the line is stated. */
function linesStating(steps: readonly TDeclaredStep[], lines: readonly string[]): Map<TDeclaredStep, number> {
	const compiled = steps.map((step) => ({ step, matches: matcherOf(step) }));
	const byWord = new Map<string, typeof compiled>();
	const unworded: typeof compiled = [];
	for (const c of compiled) {
		const first = FIRST_WORD.exec(c.step.pattern)?.[0]?.toLowerCase();
		if (first === undefined || c.step.pattern.startsWith(`${first}(`)) unworded.push(c);
		else byWord.set(first, [...(byWord.get(first) ?? []), c]);
	}
	const counts = new Map<TDeclaredStep, number>();
	for (const line of lines)
		for (const stated of endsOf(line)) {
			const word = FIRST_WORD.exec(stated)?.[0]?.toLowerCase() ?? "";
			for (const { step, matches } of [...(byWord.get(word) ?? []), ...unworded]) if (matches(stated)) counts.set(step, (counts.get(step) ?? 0) + 1);
		}
	return counts;
}

/** Whether a line states a step, as the resolver reads the step's pattern: the exact line, or its phrase matched over the
 *  whole line regardless of case. */
function matcherOf({ kind, pattern }: TDeclaredStep): (line: string) => boolean {
	if (kind === "exact") return (line) => line === pattern;
	const regex = new RegExp(`^${namedInterpolation(pattern).regexPattern}$`, "i");
	return (line) => regex.test(line);
}

/** A naming of a step's key: after a quote, as a string names it, after a dot, as a property access names it, or after a dash,
 *  after its stepper's name, as a call over RPC names it. */
const KEY_NAMING = /["'`.-]([A-Za-z]\w*)\b/g;

/** The keys of `keys` a text names, each with how many times it names it. */
function keysNamed(text: string, keys: ReadonlySet<string>): Map<string, number> {
	const counts = new Map<string, number>();
	for (const [, key] of text.matchAll(KEY_NAMING)) if (key !== undefined && keys.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
	return counts;
}

/** A repository's feature sources and its tests, each with its text, read once. */
function sourcesOf(repository: string): { features: TFileText[]; tests: TFileText[] } {
	const files = repositoryFiles(repository);
	return {
		features: textsOf(
			repository,
			files.filter((file) => FEATURE_SOURCE.test(file)),
		),
		tests: textsOf(
			repository,
			files.filter((file) => SOURCE.test(file) && !FEATURE_SOURCE.test(file) && TEST_MODULE.test(file)),
		),
	};
}

/** Each step that doesn't run: a feature line or a waypoint doesn't state it, a kireji call doesn't call it, and a unit test
 *  doesn't state a line of it, call it through kireji or name it, where the test names the step's stepper. The empty line's
 *  step is every feature's blank line, which a line isn't read as. */
export function unexercised(repository: string, steps: readonly TDeclaredStep[]): TFound[] {
	const { features, tests } = sourcesOf(repository);
	const stated = statedIn([...features, ...tests]);
	const stating = linesStating(steps, stated.lines);
	const calls = new Set(stated.calls);
	const keys = new Set(steps.map((step) => step.key));
	const named = tests.map(({ text }) => ({ text, keys: keysNamed(text, keys) }));
	const tested = (step: TDeclaredStep) => named.some(({ text, keys }) => keys.has(step.key) && text.includes(step.stepper));
	return steps
		.filter((step) => step.pattern !== "" && !stating.has(step) && !calls.has(step.key) && !tested(step))
		.map((step) => ({ file: step.file, finding: `${UNEXERCISED}: ${step.stepper}.${step.key}` }));
}

/** Each step that isn't a read and doesn't list its writes beyond its products in its contract's `changes`. */
export const unlistedChanges = (steps: readonly TDeclaredStep[]): TFound[] =>
	steps.filter(({ read, listsChanges }) => !read && !listsChanges).map(({ file, stepper, key }) => ({ file, finding: `${UNLISTED_CHANGES}: ${stepper}.${key}` }));

/** The most words of a description's first sentence, by which a person or an agent chooses a step. */
export const FIRST_SENTENCE_WORDS = 20;
export const LONG_FIRST_SENTENCE = `has a description whose first sentence is longer than ${FIRST_SENTENCE_WORDS} words`;
const CODE_SPAN = /`[^`]*`/g;
const SENTENCE_END = /[.!?](?:\s|$)/;

/** Each step whose description begins with a sentence too long to choose the step by. A code span is counted as one word. */
export const longFirstSentences = (steppers: readonly { file: string; stepper: AStepper }[]): TFound[] =>
	steppers.flatMap(({ file, stepper }) =>
		Object.entries(stepper.steps)
			.filter(([, { description = "" }]) => (description.replace(CODE_SPAN, "code").split(SENTENCE_END)[0] ?? "").trim().split(/\s+/).length > FIRST_SENTENCE_WORDS)
			.map(([key]) => ({ file, finding: `${LONG_FIRST_SENTENCE}: ${constructorName(stepper)}.${key}` })),
	);

export const ACTUALITY_CONTRACT = "names a type of actuality in its contract, which actuality records on its own";

/** Each step holding a contract line about records of a type or edges of a relation that declare `observesActuality`: calls
 *  write such records themselves, so the line stands in place of writing done by the call itself. */
export function actualityContracts(steppers: readonly { stepper: AStepper }[], steps: readonly TDeclaredStep[]): TFound[] {
	const types = new Set<string>();
	const relations = new Set<string>();
	const shared: string[] = [];
	for (const definition of definitionsOf(steppers).values()) {
		const topology = definition.topology;
		if (topology === undefined || !isPersisted(topology)) continue;
		if (topology.observesActuality === true) types.add(topology.persistedAs);
		for (const edge of Object.values(topology.edges ?? {})) {
			if (edge.rel === undefined) continue;
			if (edge.observesActuality === true) relations.add(edge.rel);
			else if (!shared.includes(edge.rel)) shared.push(edge.rel);
		}
	}
	const guarded = [...relations].filter((rel) => !shared.includes(rel));
	return steps
		.filter(({ changedTypes, changedEdges }) => changedTypes.some((label) => types.has(label)) || changedEdges.some((rel) => guarded.includes(rel)))
		.map(({ file, stepper, key }) => ({ file, finding: `${ACTUALITY_CONTRACT}: ${stepper}.${key}` }));
}

/** Each step that isn't a read and returns products of a type its stepper's concerns store, without a contract that names the
 *  verb dispatch writes them with, so the step writes its products itself. */
export function ownProducts(steppers: readonly { stepper: AStepper }[], steps: readonly TDeclaredStep[]): TFound[] {
	const definitions = definitionsOf(steppers);
	return steps
		.filter(({ readsRecords, written, productDomains }) => !readsRecords && !written && productDomains.some((domain) => isPersisted(definitions.get(domain)?.topology)))
		.map(({ file, stepper, key }) => ({ file, finding: `${OWN_PRODUCTS}: ${stepper}.${key}` }));
}

/** Each step whose contract states that it writes a type, where the type's declaration names the steps that write it (`writtenByEngine`) and leaves the step out, and each step such a
 *  declaration names whose contract doesn't state the type or which no stepper declares. A refusal of another write names the declared steps as its remedy, and a reader of the declaration reads from it who can write
 *  the records, so the declaration names every such step and no other. */
export function misnamedWriters(steppers: readonly { stepper: AStepper }[], steps: readonly TDeclaredStep[]): TFound[] {
	const definitions = definitionsOf(steppers);
	const labelOf = (domain: string) => {
		const topology = definitions.get(domain)?.topology;
		return isPersisted(topology) ? topology.persistedAs : undefined;
	};
	const named = new Map(
		[...definitions.values()].flatMap(({ topology }) =>
			isPersisted(topology) && Array.isArray(topology.writtenByEngine) ? [[topology.persistedAs, new Set<string>(topology.writtenByEngine)] as const] : [],
		),
	);
	const writing = steps.map((step) => ({
		file: step.file,
		method: stepMethodName(step.stepper, step.key),
		writes: new Set([...step.changedTypes, ...(step.written ? step.productDomains.map(labelOf) : [])]),
	}));
	const declared = new Set<string>(writing.map(({ method }) => method));
	return [...named].flatMap(([label, writers]) => [
		...writing
			.filter(({ method, writes }) => writes.has(label) !== writers.has(method))
			.map(({ file, method }) => ({ file, finding: `${writers.has(method) ? UNWRITING_WRITER : UNNAMED_WRITER}: ${method} of ${label}` })),
		...[...writers].filter((method) => !declared.has(method)).map((method) => ({ file: REPOSITORY_FILE, finding: `${UNDECLARED_WRITER}: ${method} of ${label}` })),
	]);
}

/** A module a step reaches outside the store through: a process, the network, a browser or mail. */
const OUTSIDE_MODULE = /^(?:node:)?(?:child_process|net|http|https|http2|dgram|tls)$|^(?:playwright|playwright-core|nodemailer|imapflow|ws|undici)$/;
/** A call that reaches the network without an import. */
const OUTSIDE_CALL = /\bfetch\(/;
const IMPORTED = /\bfrom\s+"([^"]+)"|\bimport\("([^"]+)"\)/g;

const importsOf = (text: string): string[] => [...text.matchAll(IMPORTED)].map((found) => found[1] ?? found[2] ?? "");
const sourceOf = (repository: string, file: string): string => readFileSync(join(repository, file), "utf-8");
/** The source files of the repository that `file` imports by a relative path. */
const localImports = (repository: string, file: string): string[] =>
	importsOf(sourceOf(repository, file))
		.filter((name) => name.startsWith("."))
		.map((name) => join(dirname(file), name.replace(/\.js$/, ".ts")))
		.filter((path) => existsSync(join(repository, path)));

/** Whether the source of `file`, or of a module of its repository it imports, holds what `reaches` reads. */
const holdsOutside = (repository: string, file: string, reaches: (text: string) => boolean): boolean =>
	[file, ...localImports(repository, file)].some((from) => reaches(sourceOf(repository, from)));
/** Whether a source imports a module that reaches outside the store or calls fetch. A step whose work lies deeper reaches outside through a stepper
 *  whose file names that module, which this reads. */
const reachesOutside = (text: string): boolean => OUTSIDE_CALL.test(text) || importsOf(text).some((name) => OUTSIDE_MODULE.test(name));
/** An import of a function through which a connection leaves the process. */
const EXIT_IMPORTED = new RegExp(`\\bimport\\s*\\{[^}]*\\b(?:${[...EXIT_FUNCTIONS].join("|")})\\b[^}]*\\}`);
/** The file that composes a stepper's adapters, beside the stepper. */
const COMPOSITION_ROOT = "root.ts";
/** Whether the stepper of `file` opens connections: in its file, in its composition root or in a module either imports. */
const opensConnections = (repository: string, file: string): boolean =>
	[file, ...localImports(repository, file).filter((path) => basename(path) === COMPOSITION_ROOT)].some((from) =>
		holdsOutside(repository, from, (text) => reachesOutside(text) || EXIT_IMPORTED.test(text)),
	);

/** Each step of a stepper whose file reaches outside the store that doesn't state the Action type of what it does there: such a stepper states the Action type of its steps in its
 *  declareSteps, or a step states its own, and a step that changes nothing outside states a ReadAction or a ViewAction. A step that acts outside the store is a read, or one whose
 *  effects end with its feature (`outlivesFeature`), only where its declaration states so. */
export function undeclaredEffects(repository: string, steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	return steppers
		.filter(({ file }) => holdsOutside(repository, file, reachesOutside))
		.flatMap(({ file, stepper }) =>
			Object.entries(stepper.steps)
				.filter(([, step]) => step.contract?.actionType === undefined)
				.map(([key]) => ({ file, finding: `${UNDECLARED_EFFECT}: ${constructorName(stepper)}.${key}` })),
		);
}

/** The domains of an address a call can state. */
const ADDRESS_DOMAINS: ReadonlySet<string> = new Set([DOMAIN_LINK, DOMAIN_INSTANCE_ADDRESS]);
/** Each step that is a read, takes an address, and is of a stepper that opens connections, itself or through its composition root. A caller that may
 *  only read, such as one a web server allows without a delegation, would have the instance send a request to any address it states. */
export function addressReads(repository: string, steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	return steppers
		.filter(({ file }) => opensConnections(repository, file))
		.flatMap(({ file, stepper }) => {
			const name = constructorName(stepper);
			const readsAddress = (step: TStepperStep) => isRead(step) && step.gwta !== undefined && domainsOfPattern(step.gwta).some((domain) => ADDRESS_DOMAINS.has(domain));
			return Object.entries(stepper.steps).flatMap(([key, step]) => (readsAddress(step) ? [{ file, finding: `${ADDRESS_READ}: ${name}.${key}` }] : []));
		});
}

/** One finding for each declared step, under the repository, so its baseline holds the count of steps, which only falls. */
export const stepCount = (steps: readonly TDeclaredStep[]): TFound[] => steps.map(() => ({ file: REPOSITORY_FILE, finding: DECLARED_STEPS }));

/** A word of a pattern, outside its placeholders, that filters, bounds, pages, orders or counts a list. A web page and an ordered
 *  set aren't a list's page or order, so `page` and `ordered` aren't read. */
const LIST_WORD = /\b(?:limit|limited|offset|matching|whose|count|counting|first|top|sorted|per|number of)\b/i;
/** A bound of a read's list by a number or a time: a time word before such a placeholder, as `since {date}`, or a range of them,
 *  as `from {n} to {m}`. A step that acts, such as one that delegates until a date, doesn't bound a list. */
const BOUNDING_WORD = /\b(?:since|before|after|until)\s+\{[^}:]+:\s*[^}]*(?:number|date|time)[^}]*\}|\bfrom\s+\{[^}:]+:\s*[^}]*number[^}]*\}\s+to\s+\{/i;

/** Each step whose pattern filters, bounds, pages, orders or counts its own list, apart from the combinators, which apply those
 *  to any read, and from `selections`: the steps whose such parameter selects what they act on, each with why. A selection
 *  that names a step the rule doesn't flag is a finding, so the list holds only what it excuses. */
export function listOperations(steps: readonly TDeclaredStep[], selections: Readonly<Record<string, string>>): TFound[] {
	const operating = steps.filter((s) => !s.combinator && (LIST_WORD.test(s.pattern.replace(/\{[^}]*\}/g, " ")) || (s.read && BOUNDING_WORD.test(s.pattern))));
	const named = new Set(operating.map((s) => `${s.stepper}.${s.key}`));
	return [
		...operating.filter((s) => selections[`${s.stepper}.${s.key}`] === undefined).map((s) => ({ file: s.file, finding: `${LIST_OPERATION}: ${s.stepper}.${s.key}` })),
		...Object.keys(selections)
			.filter((step) => !named.has(step))
			.map((step) => ({ file: REPOSITORY_FILE, finding: `${UNUSED_SELECTION}: ${step}` })),
	];
}

/** Each step that takes a path of the host (`HOST_PATH_DOMAINS`) and requires neither the read nor the write of the host's files, each that requires one and takes no such path, and each
 *  that takes one in a parameter of several domains. A path is judged by its parameter's domain and the action its step requires (`StepArguments`), so each such step would open a file that the stated directories don't bound. A step that takes another kind of place,
 *  such as a config git tracks or a source of the project, declares a domain of its own. */
export function misstatedFiles(steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	return steppers.flatMap(({ file, stepper }) =>
		Object.entries(stepper.steps).flatMap(([key, step]) => {
			const name = constructorName(stepper);
			const takesPath = step.gwta !== undefined && domainsOfPattern(step.gwta).some((domain) => HOST_PATH_DOMAINS.includes(domain));
			const required = actionsRequired(stepRequirements(name, key, step));
			const requiresFiles = FILE_USE_NAMES.some((use) => required.includes(FILE_USES[use].action));
			const params = Object.entries((step.gwta === undefined ? undefined : namedInterpolation(step.gwta).stepValuesMap) ?? {});
			const unjudged = params.filter(
				([, { domain }]) => !HOST_PATH_DOMAINS.includes(String(domain)) && domainParts(String(domain)).some((part) => HOST_PATH_DOMAINS.includes(part)),
			);
			return [
				...(takesPath === requiresFiles ? [] : [{ file, finding: `${takesPath ? UNSTATED_FILES : PATHLESS_FILES}: ${name}.${key}` }]),
				...unjudged.map(([param]) => ({ file, finding: `${UNJUDGED_PATH}: ${name}.${key} {${param}}` })),
			];
		}),
	);
}

/** The words by which an option's name or description names a path of the host. */
const NAMES_A_PATH = /(?:^|_)(?:DIR|DIRECTORY|FILE)$|\b(?:director(?:y|ies)|file path|path of the \w+ file)\b/i;

/** Each option that names a path of the host and doesn't state which paths of its value the instance keeps for itself (`keeps`), so a step could open one of them. */
export function unstatedPathOptions(steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	return steppers.flatMap(({ file, stepper }) =>
		Object.entries((stepper as IHasOptions).options ?? {})
			.filter(([name, { desc, keeps }]) => keeps === undefined && (NAMES_A_PATH.test(name) || NAMES_A_PATH.test(desc)))
			.map(([name]) => ({ file, finding: `${UNSTATED_PATH_OPTION}: ${constructorName(stepper)}.${name}` })),
	);
}

/** The schema a field holds, past what makes it optional or nullable. */
function heldSchema(schema: z.ZodType): z.ZodType {
	return schema instanceof z.ZodOptional || schema instanceof z.ZodNullable ? heldSchema(schema.unwrap() as z.ZodType) : schema;
}

/** Whether a schema is an object that states a total with whether it is a floor. */
const statesCount = (schema: z.ZodType): boolean => schema instanceof z.ZodObject && "total" in schema.shape && "saturated" in schema.shape;

/** Whether a domain's products hold a list: exactly one array field, whose items are objects or records or whose products state a
 *  total with whether it is a floor. Products with several array fields are a report, a count without an array doesn't hold items,
 *  and a field that states its own count marks a record whose relations are counted. */
function holdsList(schema: z.ZodType): boolean {
	const held = heldSchema(schema);
	if (!(held instanceof z.ZodObject)) return false;
	const shape: Record<string, z.ZodType> = held.shape;
	const fields = Object.values(shape).map((field) => heldSchema(field));
	const [array, ...more] = fields.flatMap((field) => (field instanceof z.ZodArray ? [field] : []));
	if (array === undefined || more.length > 0 || fields.some(statesCount)) return false;
	if (statesCount(held)) return true;
	const element = heldSchema(array.element as z.ZodType);
	return element instanceof z.ZodObject || element instanceof z.ZodRecord;
}

/** The domains the steppers' concerns declare, by each of their selectors. */
function definitionsOf(steppers: readonly { stepper: AStepper }[]): Map<string, TDomainDefinition> {
	const definitions = new Map<string, TDomainDefinition>();
	for (const { stepper } of steppers) for (const definition of declaredDomains(stepper)) for (const selector of definition.selectors) definitions.set(selector, definition);
	return definitions;
}

/** Each persisted domain the loaded steppers register whose concerns state no common noun, each step whose stepper's concerns state
 *  no action phrase, and each phrase that names no step the stepper declares. A blank noun or phrase states nothing, so it is a gap
 *  as much as an absent one is. A domain that several steppers register is named by the noun any of them states, since each registers
 *  the same declaration. */
export function lexiconGaps(steppers: readonly { file: string; stepper: AStepper }[], steps: readonly TDeclaredStep[]): TFound[] {
	const named = new Map<string, { file: string; noun: boolean }>();
	for (const { file, stepper } of steppers)
		for (const definition of declaredDomains(stepper)) {
			const topology = definition.topology;
			if (topology === undefined || !isPersisted(topology)) continue;
			const noun = definition.noun;
			const held = named.get(topology.persistedAs);
			named.set(topology.persistedAs, {
				file: held?.file ?? file,
				noun: (held?.noun ?? false) || (noun !== undefined && noun.singular.trim() !== "" && noun.plural.trim() !== ""),
			});
		}
	const keys = new Set(steps.map(({ key }) => key));
	return [
		...[...named].flatMap(([label, { file, noun }]) => (noun ? [] : [{ file, finding: `${UNNAMED_DOMAIN}: ${label}` }])),
		...steps.filter(({ phrase }) => phrase === undefined || phrase.trim() === "").map(({ file, stepper, key }) => ({ file, finding: `${UNPHRASED_STEP}: ${stepper}.${key}` })),
		...steppers.flatMap(({ file, stepper }) =>
			Object.keys(declaredPhrases(stepper))
				.filter((key) => !keys.has(key))
				.map((key) => ({ file, finding: `${UNUSED_PHRASE}: ${constructorName(stepper)}.${key}` })),
		),
	];
}

/** Markdown in a description: inline code, a link, strong emphasis, or a list item. */
const MARKDOWN = /`[^`]+`|\]\([^)]+\)|\*\*[^*]+\*\*|^\s*[-*] /m;
/** Whether a description holds markdown it doesn't declare, so a surface shows its syntax as text. */
const undeclaredMarkdown = ({ description, descriptionMedia }: { description?: string; descriptionMedia?: string }): boolean =>
	descriptionMedia !== MEDIA_TYPE.markdown && MARKDOWN.test(description ?? "");

/** Each step and each domain the steppers declare whose description holds markdown without declaring its media as markdown. */
export function undeclaredMedia(steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	return steppers.flatMap(({ file, stepper }) => [
		...Object.entries(stepper.steps)
			.filter(([, step]) => undeclaredMarkdown(step))
			.map(([key]) => ({ file, finding: `${UNDECLARED_MEDIA}: ${constructorName(stepper)}.${key}` })),
		...declaredDomains(stepper)
			.filter(undeclaredMarkdown)
			.map((definition) => ({ file, finding: `${UNDECLARED_MEDIA}: ${definition.selectors.join(", ")}` })),
	]);
}

/** Each step whose products domain, as its stepper's concerns declare it, holds a list of records or a count without a list
 *  declaration, so a combinator can't read its list. A stored type's record is one record, whatever list of values a field of it holds. */
export function undeclaredLists(steppers: readonly { stepper: AStepper }[], steps: readonly TDeclaredStep[]): TFound[] {
	const definitions = definitionsOf(steppers);
	return steps.flatMap((s) =>
		s.productDomains
			.filter((name) => {
				const definition = definitions.get(name);
				return definition !== undefined && definition.list === undefined && !isPersisted(definition.topology) && holdsList(definition.schema);
			})
			.map((name) => ({ file: s.file, finding: `${UNDECLARED_LIST}: ${s.stepper}.${s.key} (${name})` })),
	);
}

/** The paths of a schema's boolean fields, at any depth. A count's `saturated` states something about its list rather than what a check found, so the field `CountedFields` declares isn't one. */
function booleanFields(schema: z.ZodType, path = ""): string[] {
	const held = heldSchema(schema);
	if (held instanceof z.ZodBoolean) return held === CountedFields.saturated ? [] : [path];
	if (held instanceof z.ZodObject) return Object.entries<z.ZodType>(held.shape).flatMap(([name, field]) => booleanFields(field, path === "" ? name : `${path}.${name}`));
	if (held instanceof z.ZodArray) return booleanFields(held.element as z.ZodType, path);
	if (held instanceof z.ZodUnion) return held.options.flatMap((option) => booleanFields(option as z.ZodType, path));
	return [];
}

/** Each boolean field of the products of a step that declares itself a check. */
export function checkAnswers(steppers: readonly { file: string; stepper: AStepper }[]): TFound[] {
	const definitions = definitionsOf(steppers);
	return steppers.flatMap(({ file, stepper }) =>
		Object.entries(stepper.steps)
			.filter(([, step]) => step.contract?.actionType === OUTSIDE_ACTION.check)
			.flatMap(([key, step]) =>
				productDomains(step)
					.flatMap((domain) => {
						const schema = definitions.get(domain)?.schema;
						return schema === undefined ? [] : booleanFields(schema);
					})
					.map((field) => ({ file, finding: `${CHECK_ANSWER}: ${constructorName(stepper)}.${key} (${field})` })),
			),
	);
}

/** A waypoint as a line states it: its outcome's pattern and its proof. */
const WAYPOINT_LINE = /^waypoint (.+?) with (.+)$/;
/** A comparison of an id with a parameter: the parameter's name. */
const ID_OF_PARAMETER = /\bwhose "?id"? is "?\{(\w+)\}"?/g;
const TEXT_DOMAINS: ReadonlySet<string> = new Set([DOMAIN_TEXT, DOMAIN_STRING]);

/** Each waypoint a feature declares whose proof finds a record by comparing its id with a parameter of the waypoint that takes text. */
export function recordTexts(repository: string): TFound[] {
	return sourcesOf(repository).features.flatMap((feature) =>
		statedIn([feature]).lines.flatMap((line) => {
			const [, outcome, proof] = WAYPOINT_LINE.exec(line) ?? [];
			if (outcome === undefined || proof === undefined) return [];
			const texts = new Set(
				[...outcome.matchAll(new RegExp(SLOT.source, "g"))]
					.filter(([, , domains]) => takenBy(domains).every((name) => name === "" || TEXT_DOMAINS.has(name)))
					.map(([, name]) => name),
			);
			return [...proof.matchAll(ID_OF_PARAMETER)].flatMap(([, name]) => (texts.has(name) ? [{ file: feature.file, finding: `${RECORD_TEXT}: ${outcome}` }] : []));
		}),
	);
}

/** A quantifier as a line states it, with the domain it ranges over. */
const QUANTIFIER = /\b(?:every|some) \w+ in (.+?) is /g;
/** A field a combinator's list query names: a filter of whose, or an order. */
const QUERIED_FIELD = /\b(?:whose|ordered by) "?([\w.]+)"?/g;

/** Each field a feature line's combinators filter or order a quantifier's members by, where the quantifier's domain indexes its
 *  members' fields and doesn't index that one, so its store would read every member. */
export function unindexedFilters(repository: string, steppers: readonly { stepper: AStepper }[]): TFound[] {
	const definitions = definitionsOf(steppers);
	return sourcesOf(repository).features.flatMap((feature) =>
		statedIn([feature]).lines.flatMap((line) => {
			let after = 0;
			return [...line.matchAll(QUANTIFIER)].flatMap((quantifier) => {
				const domain = itemAt(quantifier, 1);
				const queried = [...line.slice(after, quantifier.index).matchAll(QUERIED_FIELD)].map((field) => itemAt(field, 1));
				after = quantifier.index + quantifier[0].length;
				const indexed = definitions.get(domain)?.members?.indexed;
				return indexed === undefined
					? []
					: queried.filter((field) => !indexed.includes(field)).map((field) => ({ file: feature.file, finding: `${UNINDEXED_FILTER}: ${domain}.${field}` }));
			});
		}),
	);
}

/** The domains a pattern's placeholders take. */
const domainsOfPattern = (pattern: string): string[] =>
	[...pattern.matchAll(/\{[^}:]+:\s*([^}]+)\}/g)].flatMap(([, domains]) => domainParts(domains ?? "").map((domain) => domain.trim()));

/** Each step, apart from a qualifier's own, that takes the domain of a qualifier in a placeholder or begins its pattern with a qualifier's phrase, since
 *  core declares each qualifier once: a step states a qualifier by the line that qualifier's step takes, and takes its value from the call's context. */
export function qualifierRestatements(steps: readonly TDeclaredStep[]): TFound[] {
	const qualifiers = Object.values(QUALIFIER);
	return steps.flatMap(({ file, stepper, key, pattern }) =>
		qualifiers
			.filter((qualifier) => qualifier.stepper !== stepper || qualifier.step !== key)
			.flatMap((qualifier) => [
				...(domainsOfPattern(pattern).includes(qualifier.domain) ? [{ file, finding: `${QUALIFIER_DOMAIN}: ${stepper}.${key} (${qualifier.domain})` }] : []),
				...(pattern.toLowerCase().startsWith(`${qualifier.phrase} `) ? [{ file, finding: `${RESTATED_QUALIFIER}: ${stepper}.${key} (${qualifier.phrase})` }] : []),
			]),
	);
}

const ACCESS_LEVELS: readonly string[] = AccessQueryLevelSchema.options;
/** Whether each value a domain admits is an access level, so a slot in it states the level of a read or of a write. */
const admitsOnlyAccessLevels = ({ schema }: TDomainDefinition): boolean => schema instanceof z.ZodEnum && schema.options.every((value) => ACCESS_LEVELS.includes(String(value)));

/** Each step, apart from a qualifier's own, with a slot in core's domain of a read's level or in a domain a stepper declares whose values are all access levels, since the level a step reads or writes at is a condition
 *  of the call, which a qualifier states for each step of its statement. A slot in a qualifier's own domain is `qualifierRestatements`' finding. The rule reads each
 *  domain's declared values and not its name, so it finds a level in a domain any repository declares. */
export function accessLevelRestatements(steppers: readonly { stepper: AStepper }[], steps: readonly TDeclaredStep[]): TFound[] {
	const qualifiers: readonly TQualifier[] = Object.values(QUALIFIER);
	const definitions = definitionsOf(steppers);
	const levels = (name: string): boolean => {
		const definition = definitions.get(name);
		return name === DOMAIN_ACCESS_LEVEL || (definition !== undefined && !qualifiers.some(({ domain }) => domain === name) && admitsOnlyAccessLevels(definition));
	};
	return steps
		.filter(({ stepper, key }) => !qualifiers.some((qualifier) => qualifier.stepper === stepper && qualifier.step === key))
		.flatMap(({ file, stepper, key, pattern }) =>
			[...new Set(domainsOfPattern(pattern).filter(levels))].map((domain) => ({ file, finding: `${STATED_ACCESS_LEVEL}: ${stepper}.${key} (${domain})` })),
		);
}

/** A pattern as its base and its closing groups: each modifier's own group, as a line states it or may leave it out, in the registry's order. */
const MODIFIER_GROUPS = new RegExp(
	`^(.*?)${MODIFIER_ORDER.map(
		(name) =>
			`(?:${Object.values(MODIFIER_USE)
				.map((use) => RegExp.escape(modifierGroup(MODIFIER[name], use)))
				.join("|")})?`,
	).join("")}$`,
	"s",
);
/** A pattern's slots as their names and the domains each takes. */
const SLOT = /\{\s*([^{}:\s]+)\s*(?::\s*([^{}]*))?\}/;
/** The domains a slot's text names. */
const takenBy = (domains: string | undefined): string[] => domainParts(domains ?? "").map((part) => part.trim());
/** Whether `words` state a modifier's condition in another slot: its phrase before a slot that has its slot's name or takes the domain
 *  its own narrows, or a slot under any words that has its slot's name and takes that domain, such as `with reason {reason: text}`. A
 *  pattern's opening word isn't a modifier's phrase, since a modifier closes an action. */
const restates = (words: string, { phrase, slot, domain, narrows }: TModifier): boolean =>
	[...words.matchAll(new RegExp(`[\\s(]${RegExp.escape(phrase)} (${SLOT.source})`, "gi"))].some(([, , name, domains]) => {
		const taken = takenBy(domains);
		return !taken.includes(domain) && (name === slot || (narrows !== undefined && taken.includes(narrows)));
	}) ||
	(narrows !== undefined && [...words.matchAll(new RegExp(SLOT.source, "g"))].some(([, name, domains]) => name === slot && takenBy(domains).includes(narrows)));

/** A time limit a pattern states for itself: `within` before a slot that takes a length of time, or that a unit of time follows. */
const TIME_LIMIT = /\bwithin (\{[^{}]*\})(\s*(?:ms|s|secs?|seconds?|mins?|minutes?|hours?|days?)\b)?/gi;
const statesTimeLimit = (pattern: string): boolean =>
	[...pattern.matchAll(TIME_LIMIT)].some(([, slot, unit]) => unit !== undefined || domainsOfPattern(slot ?? "").includes(DOMAIN_DURATION));

/** Each step that states a modifier's condition in a form other than the modifier's own group, since core declares each modifier
 *  once (modifiers.ts): a slot that takes a modifier's domain, or a modifier's phrase before a slot that has its slot's name or takes
 *  the domain its own narrows, anywhere but in the groups its pattern ends with, which are in the registry's order. With them, each step that states a time limit for
 *  itself, which the step that reads `until` states for any statement. The rule reads a pattern's text, since a declared step holds
 *  its pattern and not the call that wrote it. */
export function modifierRestatements(steps: readonly TDeclaredStep[]): TFound[] {
	const modifiers: readonly TModifier[] = Object.values(MODIFIER);
	return steps.flatMap(({ file, stepper, key, pattern, reading }) => {
		const name = `${stepper}.${key}`;
		const base = MODIFIER_GROUPS.exec(pattern)?.[1] ?? pattern;
		const taken = domainsOfPattern(base);
		return [
			...modifiers.filter(({ domain }) => taken.includes(domain)).map(({ domain }) => ({ file, finding: `${MODIFIER_DOMAIN}: ${name} (${domain})` })),
			...modifiers.filter((modifier) => restates(base, modifier)).map(({ phrase }) => ({ file, finding: `${RESTATED_MODIFIER}: ${name} (${phrase})` })),
			...(reading !== READING.until && statesTimeLimit(pattern) ? [{ file, finding: `${RESTATED_TIME_LIMIT}: ${name}` }] : []),
		];
	});
}

/** Whether a pattern's words hold `operator` as a whole word, read as the resolver reads a pattern: without regard to case. */
const holdsWord = (words: string, operator: string): boolean => new RegExp(`(?:^|[^\\w'-])${operator}(?:[^\\w'-]|$)`, "i").test(words);

/** The operators the flat grammar reads for itself, each of which the surface declares no step for yet, so a pattern that holds one
 *  would be read as the grammar's own construct: the negation of an unproved clause (`NegPrefix`), the
 *  count of a term (`AggExpr`), the negated verb (`VerbNeg`), the negated copula (`Copula`), the two matches and the
 *  attribute (`VerbTail`). */
const RESERVED_OPERATORS = ["not proved that", "count of", "does not", "do not", "is not", "matches glob", "matches regex", "has attribute"];
/** The refused clause (`AtomicClause`), which the step that reads its statement as refused states, and no other step does. */
const REFUSED_CLAUSE = "is refused";
/** The binding (`Binding`), which its two steps state, and no other step does. */
const BINDING = "given";
const BINDING_PATTERNS: readonly string[] = [VALUE_BINDING_PATTERN, STATEMENT_BINDING_PATTERN];
/** The words of each connective between two statements, which a line's reading divides it at (`AndFormula`, `OrFormula`, `Implication`). */
const CONNECTIVES = JOINING_WORDS.map((words) => words.trim());
/** The openings that a connective or a binding states, each with its words: a pattern that opens with one would state it a second way. */
const STATED_OPENINGS: Readonly<Record<string, string>> = {
	if: "if … then",
	where: "if … then",
	whenever: "if … then",
	"all of": "and",
	"any of": "or",
	set: "given … as",
	compose: "given … as",
};
/** Whether a pattern's words open with `opening`. */
const opensWith = (words: string, opening: string): boolean => new RegExp(`^${opening}\\b`, "i").test(words);
/** A modal duration (`ModalPrefix`), which the grammar attaches at the head of an assertion: `within 30s`, `after 1.5s`. A duration
 *  a placeholder holds is the step's own argument, not the grammar's. */
const MODAL_DURATION = /\b(?:within|after)\s+\d+(?:\.\d+)?\s*(?:ms|us|s|secs?|seconds?|mins?|minutes?|hours?|days?)\b/i;
/** The comparison names the grammar evaluates itself, as its standardised pure operators. A step holds one only where it declares the
 *  comparison its pattern states of a placeholder through `compares`, which is how a step states its operator today; the ordered
 *  comparison the grammar renames `is greater than` is the surface's `is more than`, so it stays the step's own words. */
const COMPARATOR_NAMES = ["is less than", "is at most", "is greater than", "is at least"];

/** Each connective the words of a pattern hold, and each opening they have that a connective or a binding states, with its words. */
const connectivesIn = (words: string): string[] => [
	...CONNECTIVES.filter((connective) => holdsWord(words, connective)),
	...Object.entries(STATED_OPENINGS).flatMap(([opening, connective]) => (opensWith(words, opening) ? [`${opening}, which \`${connective}\` states`] : [])),
];

/** Each step whose declared pattern doesn't read as a line of the flat grammar: it holds an operator the grammar reserves, a connective, a prefix that a connective
 *  or a binding states, a comma that separates none of the pattern's arguments, or a comparator name the grammar evaluates itself. The step of a connective states the connective,
 *  and no other step does, since a line that states the step would have a second reading, as the connective's.
 *
 *  A comma separates two of a pattern's arguments, as in a qualifier's phrase (`at store {store: store-name}, {statement: statement}`) and a list combinator
 *  (`ordered by {field: text}, {statement: clause}`). A comma before a word punctuates prose, which an evaluable line doesn't hold, so it is refused. */
export function ungrammaticalPatterns(steps: readonly TDeclaredStep[]): TFound[] {
	return steps.flatMap(({ file, stepper, key, pattern, declaresComparison, reading }) => {
		const name = `${stepper}.${key}`;
		// The pattern's own words: each placeholder becomes empty braces, so a placeholder's domain, which names a type, is read
		// as neither a word of the phrase nor a place a comma may stand.
		const words = pattern.replace(/\{[^{}]*\}/g, "{}");
		const proseCommas = [...words.matchAll(/,/g)].filter((comma) => !/^\s*\{/.test(words.slice(comma.index + 1)));
		return [
			...RESERVED_OPERATORS.filter((operator) => holdsWord(words, operator)).map((operator) => ({ file, finding: `${RESERVED_OPERATOR}: ${name} (${operator})` })),
			...(!BINDING_PATTERNS.includes(pattern) && holdsWord(words, BINDING) ? [{ file, finding: `${RESERVED_OPERATOR}: ${name} (${BINDING})` }] : []),
			...(reading !== READING.refused && holdsWord(words, REFUSED_CLAUSE) ? [{ file, finding: `${RESERVED_OPERATOR}: ${name} (${REFUSED_CLAUSE})` }] : []),
			...(loosenessOf(pattern) === LOOSENESS.clause ? connectivesIn(words) : []).map((stated) => ({ file, finding: `${RESERVED_OPERATOR}: ${name} (${stated})` })),
			...(MODAL_DURATION.test(words) ? [{ file, finding: `${RESERVED_OPERATOR}: ${name} (within or after a duration)` }] : []),
			...proseCommas.map(({ index }) => {
				const after = words.slice(index + 1);
				return { file, finding: `${PROSE_COMMA}: ${name} (before "${after.match(/^\s*([\w'-]+)/)?.[1] ?? "the end of the line"}")` };
			}),
			...(declaresComparison
				? []
				: COMPARATOR_NAMES.filter((comparator) => holdsWord(words, comparator)).map((comparator) => ({ file, finding: `${COMPARATOR_NAME}: ${name} (${comparator})` }))),
		];
	});
}
