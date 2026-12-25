import type { TExpandedFeature, TExpandedLine, TFeature, TFeatures } from "../domains/actuality.js";
import type { TWorld } from "../domains/world.js";
import { type TSeqPath, SCENARIO_START, HEADINGS, type TStepValue } from "../../domains/protocol.js";
import {
	AStepper,
	READING,
	TStepAction,
	TResolvedFeature,
	TStepperStep,
	TFeatureStep,
	UNRESOLVED_STEP,
	UNTIL_DURATION,
	declaredDomains,
	isPendingScenario,
	isUnresolved,
	untilWithoutDuration,
} from "../../steps/domains/stepper.js";
import type { TDomainDefinition } from "../../domains/resources.js";
import { leadingLiteral, phraseMatch, type TPhraseMatch } from "../../steps/derivations/named-vars.js";
import { getActionable, actionUnknown, asError, errorDetail, Refused } from "../../domains/util.js";
import { constructorName } from "../../domains/constructor-name.js";
import { itemAt } from "../../domains/item-at.js";
import { DOMAIN_BACKGROUND_NAMES, DOMAIN_READ_STATEMENT, DOMAIN_TITLE, takesOneStatement } from "../../domains/domains.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { heldPerEntries, heldPerSteps } from "../../steps/derivations/held-per-entries.js";
import { declaredSteps, patternOfStep, predicateOf, provedPattern } from "../../steps/derivations/predicate-registry.js";
import { astToLine, joinedWithinRefusal, valuesOf } from "../../steps/derivations/statement-ast.js";
import { bracketed, holdsConnective, LineReadings, readingText, textsJoined } from "../../steps/derivations/line-readings.js";
import { BlockNames } from "../../steps/derivations/block-names.js";
import { LOOSENESS, loosenessOf, LIST_CONNECTIVES, takenBy, type TLooseness } from "../../steps/domains/connectives.js";
import { refuseUnqualified } from "../../steps/derivations/qualifier-refusal.js";
import { refuseUnlimitedWaits } from "../../steps/derivations/event-wait.js";
import { refuseUnboundedLists } from "../../steps/derivations/list-bound.js";
import { UNREAD_ISSUE, readCheck, unreadRefusal, type TLinkUnread, type TReadCheck } from "../../steps/derivations/read-statement.js";
import { stepDeclaration } from "../../steps/derivations/step-tools.js";
import { EXPR, type TStatementAst } from "../../steps/domains/statement-ast.js";
import { lineOfStatementValue, StatedStatementSchema, type TStatedStatement, type TStatementValue } from "../../steps/domains/statement-value.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { actionRefused, carriedRefusal, CausedRefusal, refusalError } from "../../transport/domains/rpc-wire.js";
import { linesOfBackgrounds } from "../../domains/features.js";
import { parseStatedRules, parsedRule } from "./stated-rules.js";

/** Matches a line written as a sentence. A sentence starts with a capital letter and ends with `.`, `!`, `?`, `:` or `;`. */
const SENTENCE = /^[A-Z].*[.!?:;]$/;
/** Matches a line that starts with a character other than a letter. A heading, a list item, a table row and a link start this way. */
const STARTS_WITH_NON_LETTER = /^[^a-zA-Z]/;
/** A pattern that starts with a capital letter, or with an optional word that does, as the scenario heading's `(Pending )?Scenario:` does. */
const CAPITALIZED = /^\(?[A-Z]/;
/** Returns whether a step's pattern starts with a capital letter. The pattern of the `Scenario:` heading step starts with one. */
const writtenCapitalized = (step: TStepperStep): boolean => {
	const pattern = step.gwta ?? step.exact;
	return pattern !== undefined && CAPITALIZED.test(pattern);
};

/** Whether a step proves a connective, which a line's reading finds by the connective's words. */
const isConnective = ({ gwta }: TStepperStep): boolean => gwta !== undefined && loosenessOf(gwta) !== LOOSENESS.clause;

/** The steps a line may resolve to, by the lowercase first character of the lines each step matches. A step whose lines may start
 *  with any character is in every list and in `anyStart`. Each list holds its steps in the order the steppers declare them. */
type TOfferedIndex = { steps: TStepAction[]; byFirst: Map<string, TStepAction[]>; anyStart: TStepAction[] };

/** A feature's resolution: the steps its lines resolve to, the lines that state a rule and don't run where the feature reaches them, and each line that
 *  doesn't resolve to one step, with why. */
type TFeatureResolution = { steps: TFeatureStep[]; stated: TExpandedLine[]; errors: { featureLine: TExpandedLine; error: Error }[] };
/** What resolution reads of the steppers: the offered steps indexed by first character, the offered step of each connective by its pattern, which a line's
 *  reading by the connective finds rather than a match of the pattern, and each resolveFeatureLine they declare. */
type TResolvable = { offered: TOfferedIndex; connectives: ReadonlyMap<string, TStepAction>; hooks: NonNullable<TStepperStep["resolveFeatureLine"]>[] };

/** The lowercase first character of every line a step matches, or empty where a line may start with any character. A step that
 *  holds rules matches the outcomes of its rules, which change as features state waypoints. */
const firstOfStep = (step: TStepperStep): string => {
	if (step.rules !== undefined && step.reading !== undefined) return "";
	if (step.gwta) return leadingLiteral(step.gwta).charAt(0);
	return step.exact === undefined ? "" : step.exact.charAt(0).toLowerCase();
};

/** Indexes steps by the first character of the lines each matches, keeping their order in each list. */
function indexByFirst(steps: TStepAction[]): TOfferedIndex {
	const firsts = steps.map(({ step }) => firstOfStep(step));
	const keys = new Set(firsts.filter((first) => first !== ""));
	const byFirst = new Map([...keys].map((key) => [key, steps.filter((_, at) => firsts[at] === key || firsts[at] === "")]));
	return { steps, byFirst, anyStart: steps.filter((_, at) => firsts[at] === "") };
}

/** The base of a statement a caller sent without a source file, such as over RPC or MCP: an empty path. */
const WITHOUT_SOURCE = "";

/** What a line is before it resolves: a line of a code block, which states nothing, a line that states a rule, or a line that resolves to a step. */
const LINE_KIND = { code: "code", rule: "rule", step: "step" } as const;
type TLineKind = (typeof LINE_KIND)[keyof typeof LINE_KIND];

/** Whether each line of `lines` is within a code block, a fence line among them. */
function linesInCode(lines: readonly string[]): boolean[] {
	let inCode = false;
	return lines.map((line) => {
		const fence = line.trim().startsWith("```");
		if (fence) inCode = !inCode;
		return fence || inCode;
	});
}

/** The full source path of an expanded line, where its feature states its base and its path. */
const sourcePathOf = ({ base, path }: Pick<TFeature, "base" | "path">): string | undefined => (base && path ? base + path : undefined);

/** A term a line writes that its placeholder's domain refuses: the placeholder's name, the domain, the term and the refusal. */
export type TRefusedTerm = { name: string; domain: string; term: string; refusal: string };

/** The error of a line that doesn't resolve because a domain refuses a term it writes, which names the term's domain. */
export class TermRefused extends Refused {
	constructor(
		line: string,
		readonly refused: TRefusedTerm,
	) {
		super(lineTermRefusal(line, refused.name, refused.refusal));
	}
}

/** The message for a line that doesn't resolve because the domain of its placeholder `name` refuses the term it writes, with the refusal. */
export const lineTermRefusal = (line: string, name: string, refusal: string): string => `"${line}" doesn't resolve: {${name}} ${refusal}`;
// C-DECISION: a statement isn't written in quotes or backticks, which would state a parenthesis in another form, so a quoted term is text wherever it stands.
/** The message for a line that matches no step of any stepper. A line that starts and ends with a quote or a backtick is a statement in quotes, which a line doesn't state. */
export const lineMatchesNoStepRefusal = (line: string): string =>
	`"${line}" doesn't match a step${/^(["`]).*\1$/.test(line) ? ". State the statement without its outer quotes" : ""}`;
/** The message for a line that holds a connective, where a text the connective joins isn't a statement, with the detail of why it isn't. */
export const joinsNoStatementRefusal = (line: string, detail: string): string => `${lineMatchesNoStepRefusal(line)}, and its connectives don't join statements: ${detail}`;
// C-DECISION: a line that reads in several ways is refused with two of its readings or more, and without their count, since a long line can have more than a parse can list. No rule prefers one of them, since a reader couldn't see which rule applied.
/** The message for a line that reads in several ways, which states those `LineReadings` holds: a line of `readingText`, with brackets around each statement the reading holds. */
export const severalReadingsRefusal = (line: string, readings: readonly string[]): string =>
	`"${line}" reads in more than one way: ${readings.map((reading) => `\`${reading}\``).join(", or ")}. State the statements on lines of their own, or state those it joins as a waypoint and name the waypoint's outcome`;
/** The message for the text of a call's parameter that doesn't state the statements a connective joins, which names the connective's words. */
export const notJoinedRefusal = (text: string, words: string): string => `"${text}" doesn't join statements by \`${words.trim()}\``;
/** The message for a statement a line holds that doesn't resolve to one step, with the detail of why it doesn't. */
export const statementDoesNotResolve = (line: string, detail: string): string => `statement '${line}' doesn't resolve: ${detail}`;
/** The message of a feature's line that fails to load, which begins with the feature's path and the line's number. */
export const featureLineRefusal = (path: string, lineNumber: number | undefined, message: string): string => `${path}:${lineNumber}: ${message}`;
/** The words a step's pattern opens with, ahead of its first term. An exact line is all of them, and a pattern that isn't written as words has none. */
const openingWords = ({ exact, gwta }: TStepperStep): string => (gwta === undefined ? (exact ?? "") : leadingLiteral(gwta).trimEnd());

/** Those of `items` that `measure` gives the greatest number. */
function greatest<T>(items: readonly T[], measure: (item: T) => number): T[] {
	const most = Math.max(...items.map(measure));
	return items.filter((item) => measure(item) === most);
}

// C-DECISION: a line resolves by what its patterns state, and no step names another step that it takes a line from. Every pattern a line matches opens with words of the line's start, so the
// longest opening states the most of the line. A step whose pattern another step's line matches too, such as `variable x is {value}` beside `variable x is less than {value}`, states so itself, as a fallback.
/** Those of `candidates` a line is closest to: those that open with the most of its words, then those that aren't a fallback, then those whose first term ends first, since a line is
 *  read from its start, so a term ends at the first words with which one of the patterns goes on. */
function closest(candidates: readonly TStepAction[]): TStepAction[] {
	const opening = greatest(candidates, ({ step }) => openingWords(step).length);
	const stated = greatest(opening, ({ step }) => (step.fallback === true ? 0 : 1));
	if (stated.some(({ step }) => openingWords(step) === "")) return stated;
	return greatest(stated, ({ stepValuesMap }) => -(Object.values({ ...stepValuesMap })[0]?.term.length ?? 0));
}

// C-DECISION: a quote that a line leaves without a backslash inside a quoted term is read as text only where one step matches the line. Beside another step, the term could end at that
// quote, as in `watch blips "a" for get Email "b"`, so the line is refused, and its refusal states how to write the term.
/** Whether the line writes a backslash before each quote inside a quoted term that `action` takes. A term it writes without quotes, such as JSON, holds quotes of its own. */
const statesTermsWhole = (line: string, { stepValuesMap }: TStepAction): boolean =>
	Object.values({ ...stepValuesMap }).every(({ term }) => !term.includes('"') || !line.includes(`"${term}"`));

/** The refusal of a line that parses to more than one step, which names each step it parses to. */
export const lineParsesToSeveralStepsRefusal = (line: string, steps: readonly string[]): string =>
	`"${line}" parses to more than one step: ${steps.join(", ")}. Quote each term, escaping a quote within it as \\", or state the line as steps of their own`;

export class Resolver {
	public backgroundWarnings: { path: string; line: string; error: string }[] = [];
	/** The domains by which a statement a call states as data dispatches. */
	private domains: TWorld["domains"] = {};

	/**
	 * @param offers returns whether a line may resolve to a step. A caller that holds only some steps passes it. A line may
	 * resolve to every step when offers is undefined.
	 */
	constructor(
		private steppers: AStepper[],
		private backgrounds: TFeatures,
		private offers?: (stepperName: string, actionName: string, step: TStepperStep) => boolean,
	) {
		// Each background line passes the hooks first, so steppers register their metadata, a waypoint's rule among it, and the rules
		// the steps state are parsed before a line resolves, so a background's line applies a rule any background states.
		const stated = backgrounds.map((background) => {
			const lines = background.content.split("\n");
			return { background, lines, kinds: this.kindsOf(background.path, lines, () => sourcePathOf(background)) };
		});
		this.parseRules();
		for (const { background, lines, kinds } of stated) {
			for (const [i, line] of lines.entries()) {
				const actionable = getActionable(line);
				if (kinds[i] !== LINE_KIND.step || !actionable) continue;
				try {
					this.findSingleStepAction(actionable);
				} catch (e) {
					// Collects a warning instead of throwing, so the LSP logs a background line that doesn't resolve and continues.
					this.backgroundWarnings.push({ path: background.path, line, error: errorDetail(e) });
				}
			}
		}
	}

	/** A resolver of statements within the scope `world` loaded: `steppers` hold the rules its features and backgrounds state, and a `Backgrounds:` statement
	 *  reads `world`'s backgrounds, whose own lines aren't resolved again. */
	static within(steppers: AStepper[], world: TWorld): Resolver {
		const resolver = new Resolver(steppers, []);
		resolver.backgrounds = world.runtime.backgrounds ?? [];
		resolver.domains = world.domains;
		return resolver;
	}

	// X-DECISION: the Resolver parses the rules a scope states itself, once the scope's lines have passed the hooks, through one core
	// helper, with its own backgrounds, so every stepper that states rules, a stepper's constant rule among them, is parsed the same way
	// and a stepper doesn't implement a hook for it.
	/** Parses each rule a step states that isn't parsed, each line as a statement is: to one step, its terms held to their domains where it
	 *  runs, or a Resolver error step where it doesn't resolve. */
	private parseRules(): void {
		parseStatedRules(this.steppers, ({ in: line, source }, names) => this.statementOfLine(line, source, [0], names));
	}

	/** What each of `lines`, those of the feature at `path`, is. A line states a rule where a step's resolveFeatureLine consumes it, each called in the steppers'
	 *  order up to the first that does. `sourcePathAt` returns the file that states the line at an index. */
	private kindsOf(path: string, lines: readonly string[], sourcePathAt: (at: number) => string | undefined): TLineKind[] {
		const { hooks } = this.resolvable(this.steppers);
		const inCode = linesInCode(lines);
		const consumed = (line: string, at: number) => hooks.some((consumes) => consumes(getActionable(line), path, lines, at, sourcePathAt(at)));
		return lines.map((line, at) => (inCode[at] ? LINE_KIND.code : consumed(line, at) ? LINE_KIND.rule : LINE_KIND.step));
	}

	public resolveStepsFromFeatures(features: TExpandedFeature[]): TResolvedFeature[] {
		return features.map((feature) => {
			// Steppers select what applies in each feature before it resolves.
			this.startFeatureResolution(feature.path);
			const featureSteps = this.findFeatureSteps(feature);
			const { expanded: _expanded, ...resolved } = feature;
			return { ...resolved, featureSteps };
		});
	}

	/** Calls each stepper's startFeatureResolution before a feature resolves, so a stepper selects what applies in that
	 *  feature. A waypoint a feature states applies in that feature alone. */
	private startFeatureResolution(path: string) {
		for (const stepper of this.steppers) {
			if (typeof stepper.startFeatureResolution === "function") {
				stepper.startFeatureResolution(path);
			}
		}
	}

	public findFeatureSteps(feature: TExpandedFeature): TFeatureStep[] {
		const { steps, errors } = this.findFeatureStepsTolerant(feature);
		const [firstError] = errors;
		if (firstError) {
			const { featureLine, error } = firstError;
			throw statedAs(error, `${featureLineRefusal(featureLine.feature.path, featureLine.lineNumber, error.message)}\nRun with --show-steppers to list each step and its pattern.`);
		}
		return steps;
	}

	public findFeatureStepsTolerant(feature: TExpandedFeature): TFeatureResolution {
		const steps: TFeatureStep[] = [];
		const stated: TExpandedLine[] = [];
		const errors: TFeatureResolution["errors"] = [];
		const allLines = feature.expanded.map((fl) => fl.line);
		// The rules the lines state are parsed before a line resolves, so a line applies a rule its feature states after it.
		const kinds = this.kindsOf(feature.path, allLines, (at) => sourcePathOf(itemAt(feature.expanded, at).feature));
		this.parseRules();
		let seq = 0;
		let names = new BlockNames();
		// A pending scenario's lines state steps the steppers don't provide yet, so they aren't resolved, up to the next heading.
		let pending = false;
		for (const [i, featureLine] of feature.expanded.entries()) {
			if (kinds[i] === LINE_KIND.code) continue;
			const actionable = getActionable(featureLine.line);
			if (kinds[i] === LINE_KIND.rule) {
				stated.push(featureLine);
				continue;
			}

			if (!actionable) {
				continue;
			}

			if (pending) {
				const heading = this.headingOf(actionable);
				if (heading === undefined) continue;
				pending = isPendingScenario(heading);
			}
			seq++;

			try {
				const read = this.lineReadings(actionable);
				const action = this.findSingleStepAction(actionable, read);
				if (action.actionName === SCENARIO_START) {
					seq = 0;
					names = new BlockNames();
					pending = isPendingScenario(action);
				}
				const source = { path: featureLine.feature.base + featureLine.feature.path, lineNumber: featureLine.lineNumber };
				steps.push(
					names.holding(refuseUnboundedLists(refuseUnlimitedWaits(refuseUnqualified(this.withStatements({ source, in: featureLine.line, seqPath: [seq], action }, read))))),
				);
			} catch (e) {
				errors.push({ featureLine, error: asError(e) });
			}
		}
		return { steps, stated, errors };
	}
	/** The heading a line states, a feature's or a scenario's, pending or not, or undefined where it isn't a heading. */
	private headingOf(line: string): TStepAction | undefined {
		return this.findActionableSteps(line).find(({ actionName }) => HEADINGS.includes(actionName));
	}

	/**
	 * Returns the one step that a line matches. The form of a line determines whether it is prose. A sentence matches only a
	 * step whose pattern starts with a capital letter. The sentence `Scenario: Sign in.` matches the `Scenario:` heading
	 * step. A sentence that doesn't match such a step resolves to a prose step. A line that starts with a character other
	 * than a letter resolves to a prose step when it doesn't match a step. A pattern matches a line as
	 * written.
	 */
	findSingleStepAction(line: string, read = this.lineReadings(line)): TStepAction {
		return this.refusingWritten(line, statingDuration(line, this.parsedStepAction(line, LOOSENESS.implication, read)));
	}

	/** Returns the one step a line parses to, as findSingleStepAction does, without holding the terms it writes to their domains. `looseness` states how loosely the statement
	 *  the line states may hold together, where another statement holds it, and `read` reads the line that holds it. */
	parsedStepAction(line: string, looseness: TLooseness = LOOSENESS.implication, read = this.lineReadings(line)): TStepAction {
		const sentence = SENTENCE.test(line);
		if (!sentence && holdsConnective(line)) return this.joinedStepAction(line, looseness, read);
		const found = this.findActionableSteps(line).filter((a) => !sentence || writtenCapitalized(a.step));
		if (found.length === 0 && (sentence || STARTS_WITH_NON_LETTER.test(line))) return this.selectStep(line, this.proseSteps());
		return this.selectStep(line, this.taking(found, read));
	}

	/** Those of the steps a line matches that take it: a step whose place holds a text that isn't a statement doesn't, and neither does one whose domain refuses a term. Where none is
	 *  left, those that remained before, so the line's refusal states why. */
	private taking(found: TStepAction[], read: LineReadings): TStepAction[] {
		if (found.length < 2) return found;
		const kept = (steps: TStepAction[], takes: (action: TStepAction) => boolean) => {
			const taking = steps.filter(takes);
			return taking.length === 0 ? steps : taking;
		};
		return kept(
			kept(found, (action) => read.holds(action)),
			(action) => this.refusalOf(action) === undefined,
		);
	}

	/** Returns the one step a line that holds a connective parses to: the connective's step, or a step whose pattern takes the whole line. Throws where the line reads in
	 *  more than one way, stating each, and where it doesn't read. */
	private joinedStepAction(line: string, looseness: TLooseness, read: LineReadings): TStepAction {
		const readings = read.of(line, looseness);
		if (readings.length === 0) {
			if (STARTS_WITH_NON_LETTER.test(line)) return this.selectStep(line, this.proseSteps());
			throw Error(this.unreadRefusal(line, read));
		}
		const admitted = readings.length > 1 ? readings.filter(({ action }) => this.refusalOf(action) === undefined) : readings;
		const remaining = admitted.length === 0 ? readings : admitted;
		const actions = remaining.map(({ action }) => action);
		if (remaining.length === 1 || remaining.every(({ joined }) => joined === undefined)) return this.selectStep(line, actions);
		throw Error(severalReadingsRefusal(line, remaining.map(readingText)));
	}

	/** Why a line that holds a connective doesn't read: the first text its connectives join that isn't a statement, or a text that joins statements where the
	 *  line takes one that doesn't. */
	private unreadRefusal(line: string, read: LineReadings): string {
		if (read.reads(line, LOOSENESS.implication)) return joinedWithinRefusal(line);
		const unread = this.unreadText(line, read);
		if (unread !== undefined) return unread;
		const joining = textsJoined(line).find((text) => !read.reads(text, LOOSENESS.clause));
		return joining === undefined ? lineMatchesNoStepRefusal(line) : joinedWithinRefusal(joining);
	}

	/** The refusal of the first text the connectives of `line` join that isn't a statement, or undefined where each is one. */
	private unreadText(line: string, read: LineReadings): string | undefined {
		const unread = textsJoined(line).find((text) => !read.reads(text, LOOSENESS.implication));
		return unread === undefined ? undefined : joinsNoStatementRefusal(line, this.whyUnresolved(unread, read));
	}

	/** Why a statement doesn't resolve to one step, as the refusal of a line that holds it states. */
	private whyUnresolved(statement: string, read: LineReadings): string {
		try {
			refuseProse(this.nestedStep(statement, undefined, [], LOOSENESS.implication, read));
		} catch (e) {
			return statementDoesNotResolve(statement, errorDetail(e));
		}
		return lineMatchesNoStepRefusal(statement);
	}

	/** A reader of one line by the steps a line may resolve to. */
	private readonly lineReadings = (line: string): LineReadings => new LineReadings(line, (text) => this.findActionableSteps(text), this.resolvable(this.steppers).connectives);

	/** The text of each statement the value of the placeholder `name` holds, where its domain holds statements: each its connective joins, or the one it states. Refuses a
	 *  call's value that doesn't join statements by the connective of its parameter, or that joins them in several ways, as `invalid` at the placeholder. */
	private statementsIn(name: string, { domain, term }: TStepValue, read: LineReadings): readonly string[] | undefined {
		if (takesOneStatement(domain)) return [term];
		const connective = LIST_CONNECTIVES.get(domain);
		if (connective === undefined) return undefined;
		const ways = read.joinedBy(term, connective);
		const [statements, ...more] = ways;
		if (statements !== undefined && more.length === 0) return statements;
		const detail =
			statements !== undefined
				? severalReadingsRefusal(
						term,
						ways.map((joined) => bracketed(joined, connective.words)),
					)
				: (this.unreadText(term, read) ?? notJoinedRefusal(term, connective.words));
		throw refusalError(fieldRefusal(name, detail), detail);
	}

	/** The first term of an action that its placeholder's domain refuses, by the placeholder's name, with its domain and the refusal. A
	 *  domain's refusal reads the world as it stands, so a statement's terms are held here where it runs, after the lines before it. */
	refusalOf(action: TStepAction): TRefusedTerm | undefined {
		const refusing = this.refusingDomains(this.steppers);
		for (const [name, value] of Object.entries(action.stepValuesMap === undefined ? {} : action.stepValuesMap)) {
			const refusal = refusing.get(value.domain)?.(value.term, this.steppers, value.origin);
			if (refusal !== undefined) return { name, domain: value.domain, term: value.term, refusal };
		}
		return undefined;
	}

	/** Returns the action where each term its line writes is a value of its placeholder's domain. Throws the refusal of the
	 *  first term a domain refuses, so the line doesn't resolve. */
	private refusingWritten(line: string, action: TStepAction): TStepAction {
		const refused = this.refusalOf(action);
		if (refused !== undefined) throw new TermRefused(line, refused);
		return action;
	}

	/** The domains the steppers declare that refuse a written term, by name, derived again only where a stepper's steps change. */
	private readonly refusingDomains = heldPerEntries(
		(steppers: readonly AStepper[]) => steppers,
		(steppers: readonly AStepper[]): Map<string, NonNullable<TDomainDefinition["refuses"]>> =>
			new Map(
				steppers.flatMap((stepper) =>
					declaredDomains(stepper).flatMap(({ selectors, refuses }) => (refuses === undefined ? [] : selectors.map((selector) => [selector, refuses] as const))),
				),
			),
	);

	/** Selects one step from the steps a line matched: the unique one where exactly one candidate is, and otherwise the closest of those that remain once a closing reading's
	 *  words are read as the reading. Throws unless exactly one step remains. */
	private selectStep(line: string, candidates: TStepAction[]): TStepAction {
		if (candidates.length === 0) throw Error(lineMatchesNoStepRefusal(line));
		if (candidates.length === 1) return itemAt(candidates, 0);
		const unique = candidates.filter(({ step }) => step.unique);
		const selected = unique.length === 1 ? unique : closest(this.readingClosingWords(candidates));
		const [step] = selected;
		if (step !== undefined && selected.length === 1 && statesTermsWhole(line, step)) return step;
		throw Error(
			lineParsesToSeveralStepsRefusal(
				line,
				(selected.length === 1 ? candidates : selected).map(({ stepperName, actionName }) => `${stepperName}.${actionName}`),
			),
		);
	}

	/** The candidates of a line that closes with the words of the reading `refused`, which no other step states. The reading reads a
	 *  statement that resolves to a step, so a heading that closes with the words, as `Scenario: A second run is refused` does, and a
	 *  line whose opening words match no step aren't the reading's. A candidate that wraps a statement holds the closing words in its
	 *  statement, which is parsed in turn, so it is the line's step: `not that passes is refused` negates the reading. A candidate that
	 *  takes no statement would read the closing words as part of its last value, as `show var x is refused` would show the variable `x is
	 *  refused`, so the reading is the line's step in its place. */
	private readingClosingWords(candidates: TStepAction[]): TStepAction[] {
		const [reading, ...more] = candidates.filter((a) => a.step.reading === READING.refused);
		if (reading === undefined || more.length > 0) return candidates;
		const others = candidates.filter((a) => a !== reading);
		const statementsIn = ({ stepValuesMap }: TStepAction) => Object.values({ ...stepValuesMap }).flatMap(({ domain, term }) => (takesOneStatement(domain) ? [term] : []));
		if (others.some(({ actionName }) => HEADINGS.includes(actionName)) || !statementsIn(reading).every((statement) => this.matchesAStep(statement))) return others;
		const wrapping = others.filter((action) => statementsIn(action).length > 0);
		return wrapping.length > 0 ? wrapping : [reading];
	}

	/** The step a line parses to at `seqPath`, with each statement it holds parsed to its steps. Throws where the line, or a statement
	 *  it holds at any depth, doesn't resolve to one step, or where a domain refuses a term the line writes. The limit a list or a wait states
	 *  is checked on a feature's line and by the step as it runs. */
	parsedStep(line: string, source: TFeatureStep["source"], seqPath: TSeqPath): TFeatureStep {
		const read = this.lineReadings(line);
		return refuseUnqualified(this.withStatements({ source, in: line, seqPath, action: this.findSingleStepAction(line, read) }, read));
	}

	/** The step each line of one block parses to, as `parsedStep` reads a line. Throws where a line doesn't resolve, or binds a name that another line of the block binds. */
	parsedBlock(lines: readonly string[], source: TFeatureStep["source"]): TFeatureStep[] {
		const names = new BlockNames();
		return lines.map((line, at) => names.holding(this.parsedStep(line, source, [at])));
	}

	/** A step with each statement its values hold parsed to its steps, by its placeholder: a statement's one line, each statement a connective
	 *  joins, or each line of the backgrounds a placeholder names, one level below the step. A call's value may state a statement or a list of names as
	 *  data. Throws where a statement doesn't resolve to one step, naming the statement. `read` reads the line that states the step. */
	withStatements(step: Omit<TFeatureStep, "statements">, read = this.lineReadings(step.in)): TFeatureStep {
		const { stepValuesMap } = step.action;
		const statements = new Map(
			Object.entries(stepValuesMap === undefined ? {} : stepValuesMap).flatMap(([name, value]) => {
				if (value.domain === DOMAIN_BACKGROUND_NAMES) return [[name, this.backgroundSteps(value.value === undefined ? value.term : value.value, step)] as const];
				const takes = takenBy(value.domain);
				if (takes === undefined) return [];
				const stated = takesOneStatement(value.domain) ? StatedStatementSchema.safeParse(value.value).data : undefined;
				const held: readonly TStatementValue[] | undefined = stated === undefined ? this.statementsIn(name, value, read) : [stated];
				return held === undefined ? [] : [[name, held.map((one, at) => this.statementStep(one, name, takes, step, at, read))] as const];
			}),
		);
		if (step.action.step.reading === READING.notThat) refuseNegatedWithoutProof(step.in, [...statements.values()].flat());
		for (const [name, held] of statements) if (stepValuesMap?.[name]?.domain === DOMAIN_READ_STATEMENT) refuseUnread(step.in, name, held, this.steppers);
		return { ...step, statements };
	}

	// X-DECISION: a `Backgrounds:` line a statement holds is a step of its own, which holds the named backgrounds' lines one level below
	// it, each parsed as it loads as a statement is, so a line of a background that doesn't resolve is a Resolver error step that fails
	// where it runs, as it did where the line was resolved as it ran.
	/** The step each line of the backgrounds `names` names parses to, at its place below `step`, with its own source. */
	private backgroundSteps(names: unknown, { seqPath }: Pick<TFeatureStep, "seqPath">): TFeatureStep[] {
		return linesOfBackgrounds(names, this.backgrounds).map((expanded, at) =>
			this.statementOfLine(expanded.line, { path: expanded.feature.base + expanded.feature.path, lineNumber: expanded.lineNumber }, [...seqPath, at]),
		);
	}

	// U-DECISION: a statement a line holds resolves to one step as it loads, and its terms are held to their domains where it runs, as
	// a line resolves then. A domain's refusal reads the world as it stands, and a statement runs after the lines before it, which can
	// declare the class or the domain its term names, as `declare type Ticket …` declares the class a later statement names.
	/** The step a statement the placeholder `name` of `step` holds parses to, at the statement's place below the step, where the placeholder takes a statement that holds
	 *  together at least as tightly as `takes` states. Throws where it doesn't resolve to one step, naming the statement: the refusal its resolution carries, or else `invalid`
	 *  at the placeholder. */
	private statementStep(
		statement: TStatementValue,
		name: string,
		takes: TLooseness,
		{ source, seqPath }: Pick<TFeatureStep, "source" | "seqPath">,
		at: number,
		read: LineReadings,
	): TFeatureStep {
		const path = [...seqPath, at];
		try {
			return typeof statement === "string"
				? refuseProse(this.nestedStep(statement, source, path, takes, read))
				: dispatchedStatement(statement.statement, this.steppers, this.domains, source, path);
		} catch (e) {
			const detail = statementDoesNotResolve(lineOfStatementValue(statement), errorDetail(e));
			throw carriedRefusal(e).refused === undefined ? refusalError(fieldRefusal(name, detail), detail) : statedAs(e, detail);
		}
	}

	/** The step a rule's line, or a background's line a statement names, parses to at `seqPath`, or, where it doesn't resolve to one step or binds a name of `names` again, those of
	 *  its block, a Resolver error step whose action returns why. Its terms are held to their domains where it runs (`heldToDomains`). */
	statementOfLine(line: string, source: TFeatureStep["source"], seqPath: TSeqPath, names = new BlockNames()): TFeatureStep {
		return orUnresolved(line, source, seqPath, () => names.holding(this.nestedStep(line, source, seqPath, LOOSENESS.implication)));
	}

	/** The step a nested line parses to at `seqPath`, as a statement that holds together at least as tightly as `takes` states, without holding its terms to their domains. */
	private nestedStep(line: string, source: TFeatureStep["source"], seqPath: TSeqPath, takes: TLooseness, read = this.lineReadings(line)): TFeatureStep {
		return this.withStatements({ source, in: line, seqPath, action: statingDuration(line, this.parsedStepAction(line, takes, read)) }, read);
	}

	/** Whether a term holds a connective's words as its own, by each domain whose terms can: a title, and each the steppers declare, derived again only where the steppers change. */
	private readonly connectiveHolders = heldPerEntries(
		(steppers: readonly AStepper[]) => steppers,
		(steppers: readonly AStepper[]): ReadonlyMap<string, NonNullable<TDomainDefinition["holdsConnectives"]>> =>
			new Map([
				[DOMAIN_TITLE, () => true],
				...steppers.flatMap((stepper) =>
					declaredDomains(stepper).flatMap(({ selectors, holdsConnectives }) =>
						holdsConnectives === undefined ? [] : selectors.map((selector) => [selector, holdsConnectives] as const),
					),
				),
			]),
	);

	// C-DECISION: a term that isn't quoted doesn't hold a connective, so the words between two statements always join them. A title, a class expression and a list hold a
	// connective's words as their own, by their domain.
	/** Whether a line writes a term that holds a connective outside quotes, where the connective's words aren't the term's own. */
	private termHoldsConnective({ values, written }: TPhraseMatch): boolean {
		const holders = this.connectiveHolders(this.steppers);
		return Object.entries(written).some(([name, text]) => {
			const domain = values[name]?.domain;
			return domain !== undefined && takenBy(domain) === undefined && holdsConnective(text) && holders.get(domain)?.(text) !== true;
		});
	}

	/** Each step that `offers` allows and the stepper that declares it, indexed by the first character of the lines it matches, each connective's step among them,
	 *  and each resolveFeatureLine a step declares, in the steppers' order. Each is derived again only where a stepper's steps change. */
	private readonly resolvable = heldPerSteps((steppers: readonly AStepper[]): TResolvable => {
		const offered = declaredSteps(steppers).filter(({ stepperName, actionName, step }) => !this.offers || this.offers(stepperName, actionName, step));
		const connectives = new Map(offered.flatMap((declared) => (isConnective(declared.step) ? [[patternOfStep(declared), declared] as const] : [])));
		return {
			offered: indexByFirst(offered.filter(({ step }) => !isConnective(step))),
			connectives,
			hooks: steppers.flatMap(({ steps }) => Object.values(steps).flatMap(({ resolveFeatureLine }) => (resolveFeatureLine === undefined ? [] : [resolveFeatureLine]))),
		};
	});

	/** The offered steps a line may match, in the order the steppers declare them. A step whose lines start with
	 *  another character isn't tried. */
	private candidatesFor(line: string): TStepAction[] {
		const { byFirst, anyStart } = this.resolvable(this.steppers).offered;
		const held = byFirst.get(line.charAt(0).toLowerCase());
		return held === undefined ? anyStart : held;
	}

	private matchesAStep(actionable: string): boolean {
		return this.candidatesFor(actionable).some(({ step, actionName, stepperName }) => this.stepApplies(step, actionable, actionName, stepperName).length > 0);
	}

	private findActionableSteps(actionable: string): TStepAction[] {
		return this.candidatesFor(actionable).flatMap(({ step, actionName, stepperName }) => this.stepApplies(step, actionable, actionName, stepperName));
	}

	/** Returns the steps that declare `prose` in place of a pattern. A prose line resolves to one of them. */
	private proseSteps(): TStepAction[] {
		return this.resolvable(this.steppers).offered.steps.filter(({ step }) => step.prose);
	}

	/** The step actions a line resolves to under a step: one where its pattern or its exact text matches, and one for each of
	 *  its rules whose outcome the line unifies with, which holds that rule. */
	private stepApplies(step: TStepperStep, line: string, actionName: string, stepperName: string): TStepAction[] {
		if (step.rules !== undefined && step.reading !== undefined)
			return step.rules().flatMap((stated) => this.patternApplies(stated.pattern, line, { actionName, stepperName, step: { ...step, rule: parsedRule(step, stated) } }));
		if (step.gwta) return this.patternApplies(step.gwta, line, { actionName, stepperName, step });
		return step.exact === line ? [{ actionName, stepperName, step }] : [];
	}

	/** The step action a line resolves to under a pattern, with the values and the options the line states, where the pattern matches it. A line that
	 *  starts with an uppercase letter matches only a pattern that starts with an uppercase letter or a placeholder. Prose starts with an
	 *  uppercase letter and a step starts with a lowercase letter, so this check separates them. A pattern doesn't take a line in which a term would hold a connective, since
	 *  the connective joins two statements there. */
	private patternApplies(pattern: string, line: string, declared: TStepAction): TStepAction[] {
		if (/^[A-Z]/.test(line) && !CAPITALIZED.test(pattern) && !pattern.startsWith("{")) return [];
		const stated = phraseMatch(pattern, line);
		return stated === undefined || this.termHoldsConnective(stated) ? [] : [{ ...declared, stepValuesMap: stated.values, options: stated.options }];
	}
}

/** Each waypoint `steps` apply, at any depth apart from beneath an ensure, whose rule doesn't state a proof. */
function unprovedWaypoints(steps: readonly TFeatureStep[]): string[] {
	return steps.flatMap((step) => {
		const { rule, reading } = step.action.step;
		if (rule !== undefined) return rule.proof.length === 0 ? [rule.outcome] : [];
		return reading === READING.ensure ? [] : unprovedWaypoints([...step.statements.values()].flat());
	});
}

// U-DECISION: a negation of a waypoint that doesn't state a proof is refused as its line loads, since a negation reads a waypoint
// through its proof alone and doesn't run its wayfare, so the negation would be unknown wherever it runs.
/** The refusal of the negation `line`, which reads each of the `unproved` waypoints through its proof alone where none states a proof. */
export const proofOnlyRefusal = (line: string, unproved: readonly string[]): string =>
	`\`${line}\` reads ${unproved.map((outcome) => `the waypoint "${outcome}"`).join(" and ")} through its proof alone, and the waypoint doesn't state a proof. State the waypoint as \`waypoint <outcome> with <proof>\`, with a proof that reads its state.`;

/** Throws where the statements of the negation `line` apply a waypoint whose rule doesn't state a proof, naming each waypoint. */
function refuseNegatedWithoutProof(line: string, statements: readonly TFeatureStep[]): void {
	const unproved = [...new Set(unprovedWaypoints(statements))];
	if (unproved.length > 0) throw Error(proofOnlyRefusal(line, unproved));
}

/** Returns the action where a line that reads as until states how long it proves its statements again. Throws the line's
 *  refusal otherwise, so a step that declares until without a duration doesn't resolve, rather than end actuality at its
 *  first wait. */
function statingDuration(line: string, action: TStepAction): TStepAction {
	if (action.step.reading === READING.until && action.stepValuesMap?.[UNTIL_DURATION] === undefined) throw Error(untilWithoutDuration(line));
	return action;
}

/** The step at `seqPath` that the statement `statement` of code states, such as a typed command or a line a step composes, which reads as a feature's line does within
 *  the scope `world` loaded. `path` is the source it is stated from, where it has one. Throws where it doesn't resolve to one step. */
export const stepOfStatement = (statement: string, steppers: AStepper[], world: TWorld, path: string | undefined, seqPath: TSeqPath): TFeatureStep =>
	refuseProse(Resolver.within(steppers, world).parsedStep(statement, { path: path === undefined ? WITHOUT_SOURCE : path }, seqPath));

/** The refusal of a call whose line `line` reads as `reading`, another statement than the call states. */
export const readsOtherwiseRefusal = (line: string, reading: string): string =>
	`\`${line}\`, the line of this call, reads as \`${reading}\`, which isn't the statement the call states. State the statement it holds as a waypoint, and name the waypoint's outcome in its place`;

// C-DECISION: a call whose line reads as another statement than the call states is refused as it arrives, since its record holds the line, which a later run would
// prove as the other statement.
/** Throws where the line of a call reads as another statement than the call states: as another step, or as the same one over another statement. A line has no parentheses, so the
 *  line of a refusal of `not that passes` is `not that passes is refused`, which negates a refusal, and that of `on host` around statements `and` joins has two readings. The
 *  refusal is `invalid` at the place of the call that holds a statement. Each other value of a call is a term of its own on its line. */
export function refuseMisread({ in: line, action }: Pick<TFeatureStep, "in" | "action">, steppers: AStepper[], world: TWorld): void {
	const held = Object.entries({ ...action.stepValuesMap }).filter(([, { domain }]) => takenBy(domain) !== undefined);
	const [first] = held;
	if (first === undefined) return;
	const refused = (detail: string) => refusalError(fieldRefusal(first[0], detail), detail);
	let read: TStepAction;
	try {
		read = Resolver.within(steppers, world).parsedStepAction(line);
	} catch (e) {
		throw refused(errorDetail(e));
	}
	const same = read.stepperName === action.stepperName && read.actionName === action.actionName;
	if (!same || held.some(([name, { term }]) => read.stepValuesMap?.[name]?.term !== term.trim())) throw refused(readsOtherwiseRefusal(line, readingText({ action: read })));
}

/** The error that states `detail` in place of `err`'s message: the refusal `err` carries, with its cause and its remedy, or an error
 *  of the detail alone where `err` doesn't carry a refusal. A line's error names the line, and keeps what a caller reads of a refusal. */
function statedAs(err: unknown, detail: string): Error {
	const { refused, remedy } = carriedRefusal(err);
	return refused === undefined || remedy === undefined ? Error(detail) : new CausedRefusal(refused, remedy, detail);
}

/** Returns the source link of the declaration that determined a statement that isn't a read, through the declared sources of the
 *  world `steppers` hold: the line that states its waypoint, or its step's declaration. Undefined where the steppers don't hold a
 *  world, the world doesn't state its declared sources, or they don't link the declaration. */
function unreadLink(steppers: readonly AStepper[]): TLinkUnread {
	return ({ rule, step }) => {
		const world = steppers.find((each) => each.world !== undefined)?.world;
		const sources = world?.runtime.declaredSources;
		if (world === undefined || sources === undefined) return undefined;
		if (rule !== undefined) return rule.source.lineNumber === undefined ? undefined : sources.line({ path: rule.source.path, lineNumber: rule.source.lineNumber });
		const stepper = step === undefined ? undefined : steppers.find((each) => constructorName(each) === step.action.stepperName);
		return step === undefined || stepper === undefined ? undefined : sources.step(stepDeclaration(stepper, step.action.actionName, step.action.step, world).descriptor);
	};
}

/** Returns the combinators and the waypoints that `statements`, the statements the placeholder `name` of `line` holds, read through.
 *  Throws the refusal of the first of them that isn't a read, with its cause and the remedy that opens the declaration that determined
 *  it. A statement that doesn't resolve to one step, as a statement dispatched from data may not, is refused as one that isn't a read. */
export function refuseUnread(line: string, name: string, statements: readonly TFeatureStep[], steppers: readonly AStepper[]): readonly TFeatureStep[] {
	const unresolved = statements.find(isUnresolved);
	const checked: TReadCheck = unresolved !== undefined ? { unread: { line: unresolved.in, issue: UNREAD_ISSUE.unresolved, path: [name] } } : readCheck(name, statements);
	if ("unread" in checked) throw unreadRefusal(line, checked.unread, unreadLink(steppers));
	return checked.through;
}

/** Returns `step`, which a statement parsed to. Throws where it is a prose step: prose passes without an action, so what holds the statement would hold on a
 *  statement that states nothing. */
function refuseProse(step: TFeatureStep): TFeatureStep {
	if (step.action.step.prose === true) throw Error(lineMatchesNoStepRefusal(step.in));
	return step;
}

/** The step `parse` returns for `line` at `seqPath`, or, where the line or a statement it holds doesn't resolve to one step, a Resolver error step. */
function orUnresolved(line: string, source: TFeatureStep["source"], seqPath: TSeqPath, parse: () => TFeatureStep): TFeatureStep {
	try {
		return parse();
	} catch (e) {
		return unresolvedStep(line, source, seqPath, e);
	}
}

/** The Resolver error step of a line that doesn't resolve to one step. The registry doesn't hold that step, and its action returns
 *  the resolution's error: the refusal `why` carries, with its cause and its remedy, or else a failure with its detail. */
function unresolvedStep(line: string, source: TFeatureStep["source"], seqPath: number[], why: unknown): TFeatureStep {
	const { refused, remedy } = carriedRefusal(why);
	const description = typeof why === "string" ? why : errorDetail(why);
	const action = async () =>
		refused === undefined || remedy === undefined ? actionUnknown(`"${line}" doesn't resolve to a step: ${description}`) : actionRefused(refused, remedy);
	return { source, in: line, seqPath, action: { ...UNRESOLVED_STEP, step: { description, action } }, statements: new Map() };
}

/** Each step in scope that proves the predicate `functor`: the step that holds the rule whose outcome it is, with that rule, or the
 *  step whose own predicate it is. */
const provingSteps = (steppers: readonly AStepper[], functor: string): TStepAction[] =>
	declaredSteps(steppers).flatMap((declared) => {
		const { step } = declared;
		if (step.rules !== undefined && step.reading !== undefined)
			return step.rules().flatMap((stated) => (stated.outcome === functor ? [{ ...declared, step: { ...step, rule: parsedRule(step, stated) } }] : []));
		return (step.gwta !== undefined || step.exact !== undefined) && predicateOf(declared) === functor ? [declared] : [];
	});

/** The statements an argument of a statement holds: a nested statement, or each of a list of them. */
const heldStatements = ({ expr }: TStatementAst["args"][number]): readonly TStatementAst[] | undefined =>
	expr.kind === EXPR.statement ? [expr.statement] : expr.kind === EXPR.statements ? expr.statements : undefined;

/** The refusal of a statement whose functor `proving` steps in scope prove, where one would. */
export const notOnePredicateRefusal = (functor: string, proving: number): string =>
	`${proving} steps in scope prove "${functor}"; state a statement of one step's predicate or one waypoint's outcome`;

// X-DECISION: a statement names its step by the predicate the step proves, a waypoint's by the outcome the waypoint states, as an offer and
// the affordances state it, so a statement reaches the one step in scope that proves its functor, and a functor that one step doesn't
// prove is refused.
/** The step a statement dispatches to at `seqPath`: the one step in scope that proves the statement's functor, with each placeholder
 *  given the statement's argument, so a statement's values don't pass through a parse of its line, and each statement it holds
 *  dispatched the same way, by its placeholder. The step's line is the one the statement renders as, so a record of a run states what ran whatever line a record held beside the
 *  statement. Throws where one step in scope doesn't prove the functor of the statement,
 *  or of one it holds, or its step's pattern doesn't name an argument. */
function dispatchedStatement(
	statement: TStatementAst,
	steppers: AStepper[],
	domains: Readonly<Record<string, TRegisteredDomain>>,
	source: TFeatureStep["source"],
	seqPath: TSeqPath,
): TFeatureStep {
	const [action, ...more] = provingSteps(steppers, statement.functor);
	if (action === undefined || more.length > 0) throw new Error(notOnePredicateRefusal(statement.functor, action === undefined ? 0 : more.length + 1));
	const patternOf = provedPattern(declaredSteps(steppers));
	const stepValuesMap = valuesOf(statement, patternOfStep(action, action.step.rule), action.step.compares, patternOf, domains);
	const statements = new Map(
		statement.args.flatMap((arg) => {
			const held = heldStatements(arg);
			if (held === undefined) return [];
			return [[arg.name, held.map((one, at) => dispatchedStatement(one, steppers, domains, source, [...seqPath, at]))] as const];
		}),
	);
	return { source, in: astToLine(statement, patternOf, domains), seqPath, action: { ...action, stepValuesMap, options: [...statement.options] }, statements };
}

/** The step a record's statement dispatches to (`dispatchedStatement`), or a Resolver error step where it doesn't dispatch, since a record's statement can name a
 *  step or a waypoint that isn't in scope yet. */
export function featureStepOfStatement(
	stated: TStatedStatement,
	steppers: AStepper[],
	domains: Readonly<Record<string, TRegisteredDomain>>,
	base: string | undefined,
	seqPath: TSeqPath,
): TFeatureStep {
	const source = { path: base === undefined ? WITHOUT_SOURCE : base };
	return orUnresolved(stated.line, source, seqPath, () => dispatchedStatement(stated.statement, steppers, domains, source, seqPath));
}

/** A resolver over `steppers` for reading terms against their domains, made again only where a stepper's steps change. */
const termsResolver = heldPerSteps((steppers: readonly AStepper[]) => new Resolver([...steppers], []));

/** Each of `steps` where each term its line writes is a value of its placeholder's domain as the world stands now, or else the Resolver
 *  error step that returns the first refusal. A statement a line holds, a rule's line and a background's line a statement names are parsed
 *  as they load, and their terms are held to their domains where they run, after the lines that run before them. */
export function heldToDomains(steppers: readonly AStepper[], steps: readonly TFeatureStep[]): TFeatureStep[] {
	const resolver = termsResolver(steppers);
	return steps.map((step) => {
		const refused = resolver.refusalOf(step.action);
		return refused === undefined ? step : unresolvedStep(step.in, step.source, step.seqPath, new TermRefused(step.in, refused));
	});
}
