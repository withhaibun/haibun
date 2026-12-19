import { statedCase } from "../../steps/domains/step-cases.js";
import type { TExpandedFeature, TExpandedLine, TFeatures, TFeature } from "../domains/actuality.js";
import type { TWorld } from "../domains/world.js";
import { type TSeqPath, SCENARIO_START, HEADINGS, Origin, isPendingScenario } from "../../domains/protocol.js";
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
	isUnresolved,
	untilWithoutDuration,
} from "../../steps/domains/stepper.js";
import type { TDomainDefinition } from "../../domains/resources.js";
import { leadingLiteral, matchGwtaToAction } from "../../steps/derivations/named-vars.js";
import { getActionable, actionNotOK, asError, errorDetail, Refused } from "../../domains/util.js";
import { constructorName } from "../../domains/constructor-name.js";
import { itemAt } from "../../domains/item-at.js";
import { DOMAIN_BACKGROUND_NAMES, DOMAIN_READ_STATEMENT, DOMAIN_STATEMENT, backgroundNamesSchema } from "../../domains/domains.js";
import type { TRegisteredDomain } from "../../domains/resources.js";
import { heldPerEntries, heldPerSteps } from "../../steps/derivations/held-per-entries.js";
import { declaredSteps, patternOfStep, predicateOf, provedPattern } from "../../steps/derivations/predicate-registry.js";
import { astToLine, statementList, statementsOf, valuesOf } from "../../steps/derivations/statement-ast.js";
import { refuseUnqualified } from "../../steps/derivations/qualifier-refusal.js";
import { refuseUnlimitedWaits } from "../../steps/derivations/event-wait.js";
import { refuseUnboundedLists } from "../../steps/derivations/list-bound.js";
import { UNREAD_ISSUE, readCheck, unreadRefusal, type TLinkUnread, type TReadCheck } from "../../steps/derivations/read-statement.js";
import { stepDeclaration } from "../../steps/derivations/step-tools.js";
import { EXPR, type TStatementAst } from "../../steps/domains/statement-ast.js";
import { StatementValueSchema, type TStatedStatement } from "../../steps/domains/statement-value.js";
import { actionRefused, carriedRefusal, CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { expandLine } from "../../domains/features.js";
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

/** The steps a line may resolve to, by the lowercase first character of the lines each step matches. A step whose lines may start
 *  with any character is in every list and in `anyStart`. Each list holds its steps in the order the steppers declare them. */
type TOfferedIndex = { steps: TStepAction[]; byFirst: Map<string, TStepAction[]>; anyStart: TStepAction[] };

/** A step that declares resolveFeatureLine, with the stepper that declares it. */
type TLineHook = { stepper: AStepper; step: TStepperStep };

/** What resolution reads of the steppers: the offered steps indexed by first character, and the resolveFeatureLine hooks. */
type TResolvable = { offered: TOfferedIndex; hooks: TLineHook[] };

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

/** Whether each line of `lines` is within a code block, a fence line among them. A line in a code block doesn't resolve. */
function linesInCode(lines: readonly string[]): boolean[] {
	let inCode = false;
	return lines.map((line) => {
		const fence = line.trim().startsWith("```");
		if (fence) inCode = !inCode;
		return fence || inCode;
	});
}

/** The full source path of an expanded line, where its feature states its base and its path. */
const sourcePathOf = ({ feature }: TExpandedLine): string | undefined => (feature.base && feature.path ? feature.base + feature.path : undefined);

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
/** The message for a line that matches no step of any stepper. */
export const lineMatchesNoStepRefusal = (line: string): string => `"${line}" doesn't match a step`;
/** The message for a statement a line holds that doesn't resolve to one step, with the detail of why it doesn't. */
export const statementDoesNotResolve = (line: string, detail: string): string => `statement '${line}' doesn't resolve: ${detail}`;
/** The message of a feature's line that fails to load, which begins with the feature's path and the line's number. */
export const featureLineRefusal = (path: string, lineNumber: number | undefined, message: string): string => `${path}:${lineNumber}: ${message}`;
/** The refusal of a line that parses to more than one step, which names each step it parses to. */
export const lineParsesToSeveralStepsRefusal = (line: string, steps: readonly string[]): string =>
	`"${line}" parses to more than one step: ${steps.join(", ")}. Quote each term, escaping a quote within it as \\", or state the line as steps of their own`;

export class Resolver {
	public backgroundWarnings: { path: string; line: string; error: string }[] = [];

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
		const consumed = backgrounds.map((background) => {
			const lines = background.content.split("\n");
			const actualSourcePath = background.base && background.path ? background.base + background.path : undefined;
			return lines.map((line, i) => this.callResolveFeatureLine(getActionable(line), background.path, lines, i, actualSourcePath));
		});
		this.parseRules();
		for (const [at, background] of backgrounds.entries()) {
			for (const [i, line] of background.content.split("\n").entries()) {
				const actionable = getActionable(line);
				if (consumed[at]?.[i] === true || !actionable) continue;
				try {
					this.findSingleStepAction(actionable);
				} catch (e) {
					// Collects a warning instead of throwing, so the LSP logs a background line that doesn't resolve and continues.
					this.backgroundWarnings.push({ path: background.path, line, error: errorDetail(e) });
				}
			}
		}
	}

	// X-DECISION: the Resolver parses the rules a scope states itself, once the scope's lines have passed the hooks, through one core
	// helper, with its own backgrounds, so every stepper that states rules, a stepper's constant rule among them, is parsed the same way
	// and a stepper doesn't implement a hook for it.
	/** Parses each rule a step states that isn't parsed, each line as a statement is: to one step, its terms held to their domains where it
	 *  runs, or a Resolver error step where it doesn't resolve. */
	private parseRules(): void {
		parseStatedRules(this.steppers, ({ in: line, source }) => this.statementOfLine(line, source, [0]));
	}

	/** Returns whether a stepper's resolveFeatureLine consumes the line, calling each in the steppers' order up to the first that does. */
	private callResolveFeatureLine(line: string, path: string, allLines?: string[], lineIndex?: number, actualSourcePath?: string): boolean {
		return this.resolvable(this.steppers).hooks.some(({ stepper, step }) =>
			step.resolveFeatureLine?.(line, path, stepper, this.backgrounds, allLines, lineIndex, actualSourcePath),
		);
	}

	public async resolveStepsFromFeatures(features: TExpandedFeature[]) {
		const steps: TResolvedFeature[] = [];
		for (const feature of features) {
			// Steppers select what applies in each feature before it resolves.
			this.startFeatureResolution(feature.path);
			const featureSteps = await this.findFeatureSteps(feature);
			const { expanded: _expanded, ...resolved } = feature;
			steps.push({ ...resolved, featureSteps });
		}
		return steps;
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

	public async findFeatureSteps(feature: TExpandedFeature): Promise<TFeatureStep[]> {
		const { steps, errors } = await this.findFeatureStepsTolerant(feature);
		const [firstError] = errors;
		if (firstError) {
			const { featureLine, error } = firstError;
			throw statedAs(error, `${featureLineRefusal(feature.path, featureLine.lineNumber, error.message)}\nRun with --show-steppers to list each step and its pattern.`);
		}
		return steps.filter((s) => s.action.stepperName !== "Directive");
	}

	public findFeatureStepsTolerant(feature: TExpandedFeature): Promise<{ steps: TFeatureStep[]; errors: { featureLine: TExpandedLine; error: Error }[] }> {
		return Promise.resolve(this.findFeatureStepsTolerantSync(feature));
	}

	public findFeatureStepsTolerantSync(feature: TExpandedFeature): { steps: TFeatureStep[]; errors: { featureLine: TExpandedLine; error: Error }[] } {
		const steps: TFeatureStep[] = [];
		const errors: { featureLine: TExpandedLine; error: Error }[] = [];
		const allLines = feature.expanded.map((fl) => fl.line);
		// Each line passes the hooks first, and the rules they state are parsed before a line resolves, so a line applies a rule its
		// feature states after it.
		const inCode = linesInCode(allLines);
		const consumed = feature.expanded.map(
			(featureLine, i) => !inCode[i] && this.callResolveFeatureLine(getActionable(featureLine.line), feature.path, allLines, i, sourcePathOf(featureLine)),
		);
		this.parseRules();
		let seq = 0;
		// A pending scenario's lines state steps the steppers don't provide yet, so they aren't resolved, up to the next heading.
		let pending = false;
		for (const [i, featureLine] of feature.expanded.entries()) {
			if (inCode[i]) continue;
			const actionable = getActionable(featureLine.line);
			const actualSourcePath = sourcePathOf(featureLine);

			if (consumed[i]) {
				steps.push({
					source: { path: actualSourcePath || feature.path, lineNumber: featureLine.lineNumber },
					in: featureLine.line,
					seqPath: [seq],
					action: {
						stepperName: "Directive",
						actionName: "directive",
						step: {
							exact: actionable,
							description: "A placeholder for a line a stepper's resolveFeatureLine hook consumes, such as a Wayfare or a Backgrounds line; it passes without running an action.",
							action: async () => ({ ok: true }),
						},
					},
					statements: new Map(),
				});
				continue;
			}

			if (!actionable) {
				continue;
			}

			if (pending) {
				if (this.headingOf(actionable) === undefined) continue;
				pending = isPendingScenario(actionable);
			}
			seq++;

			try {
				const action = this.findSingleStepAction(actionable);
				if (action.actionName === SCENARIO_START) {
					seq = 0;
					pending = isPendingScenario(actionable);
				}
				const source = { path: featureLine.feature.base + featureLine.feature.path, lineNumber: featureLine.lineNumber };
				steps.push(refuseUnboundedLists(refuseUnlimitedWaits(refuseUnqualified(this.withStatements({ source, in: featureLine.line, seqPath: [seq], action })))));
			} catch (e) {
				errors.push({ featureLine, error: asError(e) });
			}
		}
		return { steps, errors };
	}
	/** The heading a line states, a feature's or a scenario's, pending or not, or undefined where it isn't a heading. */
	private headingOf(line: string): string | undefined {
		return this.findActionableSteps(line).find(({ actionName }) => HEADINGS.includes(actionName))?.actionName;
	}

	/**
	 * Returns the one step that a line matches. The form of a line determines whether it is prose. A sentence matches only a
	 * step whose pattern starts with a capital letter. The sentence `Scenario: Sign in.` matches the `Scenario:` heading
	 * step. A sentence that doesn't match such a step resolves to a prose step. A line that starts with a character other
	 * than a letter resolves to a prose step when it doesn't match a step. A pattern matches a line as
	 * written.
	 */
	findSingleStepAction(line: string): TStepAction {
		return this.refusingWritten(line, statedCase(statingDuration(line, this.parsedStepAction(line))));
	}

	/** Returns the one step a line parses to, as findSingleStepAction does, without holding the terms it writes to their domains.
	 *  Where a line matches several steps, a step whose domain refuses a term the line writes doesn't take the line. */
	parsedStepAction(line: string): TStepAction {
		const sentence = SENTENCE.test(line);
		const found = this.findActionableSteps(line).filter((a) => !sentence || writtenCapitalized(a.step));
		if (found.length === 0 && (sentence || STARTS_WITH_NON_LETTER.test(line))) return this.selectStep(line, this.proseSteps());
		const admitted = found.length > 1 ? found.filter((action) => this.refusalOf(action) === undefined) : found;
		return this.withStatementsAsWritten(this.selectStep(line, admitted.length === 0 ? found : admitted));
	}

	/** The first term of an action that its placeholder's domain refuses, by the placeholder's name, with its domain and the refusal. A
	 *  domain's refusal reads the world as it stands, so a statement's terms are held here where it runs, after the lines before it. */
	refusalOf(action: TStepAction): TRefusedTerm | undefined {
		const refusing = this.refusingDomains(this.steppers);
		for (const [name, value] of Object.entries(action.stepValuesMap === undefined ? {} : action.stepValuesMap)) {
			const refusal = refusing.get(value.domain)?.(value.term, this.steppers);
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

	/**
	 * Restores the outer quotes of a statement where its quoted text matches a step. A statement that a line passes in
	 * quotes is matched without the quotes. A statement that starts and ends with a quoted term loses the quotes of its own
	 * terms in the same way. `"Le Artiste" is past negotiating on "signed"` is such a statement. The statement keeps its
	 * outer quotes when its text without them doesn't match a step and its text with them does.
	 */
	private withStatementsAsWritten(action: TStepAction): TStepAction {
		if (action.stepValuesMap === undefined) return action;
		for (const value of Object.values(action.stepValuesMap)) {
			// Only a statement that contains a quote can lose the quotes of its own terms, so other statements aren't matched again.
			if (value.domain !== DOMAIN_STATEMENT || value.origin !== Origin.quoted || !value.term.includes('"')) continue;
			const written = `"${value.term}"`;
			if (!this.matchesAStep(value.term) && this.matchesAStep(written)) value.term = written;
		}
		return action;
	}

	/** Selects one step from the steps a line matched. It returns the unique step when exactly one candidate is unique.
	 *  Otherwise it keeps the candidates that read a closing reading's words as the reading, and removes fallback steps when a non-fallback step remains. It then removes each step that another
	 *  candidate precludes. It throws unless exactly one step remains. */
	private selectStep(line: string, candidates: TStepAction[]): TStepAction {
		let stepActions = candidates;
		if (stepActions.length > 1) {
			const unique = stepActions.filter((a) => a.step.unique);
			if (unique.length === 1) {
				return itemAt(unique, 0);
			}
			stepActions = this.readingClosingWords(stepActions);
			// Removes fallback steps when a non-fallback step remains.
			const nonFallback = stepActions.filter((a) => !a.step.fallback);
			if (nonFallback.length > 0) {
				stepActions = nonFallback;
			}
			// Removes each step that another candidate precludes when several candidates remain.
			if (stepActions.length > 1) {
				const precludes = stepActions.flatMap((a) => (a.step.precludes === undefined ? [] : a.step.precludes));
				stepActions = stepActions.filter((a) => !precludes.includes(`${a.stepperName}.${a.actionName}`));
			}
			if (stepActions.length !== 1) {
				throw Error(
					lineParsesToSeveralStepsRefusal(
						line,
						stepActions.map((a) => `${a.stepperName}.${a.actionName}`),
					),
				);
			}
		} else if (stepActions.length < 1) {
			throw Error(lineMatchesNoStepRefusal(line));
		}
		return itemAt(stepActions, 0);
	}

	/** The candidates of a line that closes with the words of the reading `refused`, which no other step states. The reading reads a
	 *  statement that resolves to a step, so a heading that closes with the words, as `Scenario: A second run is refused` does, and a
	 *  line whose opening words match no step aren't the reading's. A candidate that wraps a statement holds the closing words in its
	 *  statement, which is parsed in turn, so it is the line's step: `not that passes is refused` negates the reading. A candidate that
	 *  takes no statement would read the closing words as part of its last value, as `set x to "2" is refused` would set x to all that
	 *  follows, so the reading is the line's step in its place. */
	private readingClosingWords(candidates: TStepAction[]): TStepAction[] {
		const [reading, ...more] = candidates.filter((a) => a.step.reading === READING.refused);
		if (reading === undefined || more.length > 0) return candidates;
		const others = candidates.filter((a) => a !== reading);
		const lists = this.statementLists(this.steppers);
		const statementsIn = (action: TStepAction) =>
			Object.values(action.stepValuesMap === undefined ? {} : action.stepValuesMap).flatMap((value) => statementsOf(value, lists.has(value.domain)) ?? []);
		if (others.some(({ actionName }) => HEADINGS.includes(actionName)) || !statementsIn(reading).every((statement) => this.matchesAStep(statement))) return others;
		const wrapping = others.filter((action) => statementsIn(action).length > 0);
		return wrapping.length > 0 ? wrapping : [reading];
	}

	/** The step a line parses to at `seqPath`, with each statement it holds parsed to its steps. Throws where the line, or a statement
	 *  it holds at any depth, doesn't resolve to one step, or where a domain refuses a term the line writes. A call's statement parses
	 *  here apart from the step that holds it, so the limit a list or a wait states is checked on a feature's line and by the step as it runs. */
	parsedStep(line: string, source: TFeatureStep["source"], seqPath: TSeqPath): TFeatureStep {
		return refuseUnqualified(this.withStatements({ source, in: line, seqPath, action: this.findSingleStepAction(line) }));
	}

	/** A step with each statement a value of its line holds parsed to its steps, by its placeholder: a statement's one line, each line
	 *  of a list of statements, or each line of the backgrounds a placeholder names, one level below the step. Throws where a statement
	 *  doesn't resolve to one step, naming the statement. */
	private withStatements(step: Omit<TFeatureStep, "statements">): TFeatureStep {
		const { stepValuesMap } = step.action;
		const lists = this.statementLists(this.steppers);
		const statements = new Map(
			Object.entries(stepValuesMap === undefined ? {} : stepValuesMap).flatMap(([name, value]) => {
				if (value.domain === DOMAIN_BACKGROUND_NAMES) return [[name, this.backgroundSteps(value.term, step)] as const];
				const lines = statementsOf(value, lists.has(value.domain));
				return lines === undefined ? [] : [[name, lines.map((line, at) => this.statementStep(line, step, at))] as const];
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
	private backgroundSteps(names: string, { seqPath }: Pick<TFeatureStep, "seqPath">): TFeatureStep[] {
		const context: TFeature = { path: "", base: WITHOUT_SOURCE, name: "statement-context", content: "" };
		return expandLine(`Backgrounds: ${backgroundNamesSchema.parse(names).join(", ")}`, undefined, this.backgrounds, context).map((expanded, at) =>
			this.statementOfLine(expanded.line, { path: expanded.feature.base + expanded.feature.path, lineNumber: expanded.lineNumber }, [...seqPath, at]),
		);
	}

	// U-DECISION: a statement a line holds resolves to one step as it loads, and its terms are held to their domains where it runs, as
	// a line resolves then. A domain's refusal reads the world as it stands, and a statement runs after the lines before it, which can
	// declare the class or the domain its term names, as `set of Ticket …` declares the class a later statement names.
	/** The step a statement `step` holds parses to, at the statement's place below the step. Throws where it doesn't resolve to one step,
	 *  naming the statement. */
	private statementStep(line: string, { source, seqPath }: Pick<TFeatureStep, "source" | "seqPath">, at: number): TFeatureStep {
		try {
			return this.nestedStep(line, source, [...seqPath, at]);
		} catch (e) {
			throw statedAs(e, statementDoesNotResolve(line, errorDetail(e)));
		}
	}

	/** The step a statement, a rule's line or a background's line a statement names parses to at `seqPath`, or, where it doesn't resolve to
	 *  one step, a Resolver error step whose action returns why. Its terms are held to their domains where it runs (`heldToDomains`). */
	statementOfLine(line: string, source: TFeatureStep["source"], seqPath: TSeqPath): TFeatureStep {
		try {
			return this.nestedStep(line, source, seqPath);
		} catch (e) {
			return unresolvedStep(line, source, seqPath, e);
		}
	}

	/** The step a nested line parses to at `seqPath`, without holding its terms to their domains. Each resolveFeatureLine hook reads the
	 *  line first, so a nested `Backgrounds:` line's names are checked as it loads. */
	private nestedStep(line: string, source: TFeatureStep["source"], seqPath: TSeqPath): TFeatureStep {
		this.callResolveFeatureLine(line, source === undefined ? WITHOUT_SOURCE : source.path);
		return this.withStatements({ source, in: line, seqPath, action: statingDuration(line, this.parsedStepAction(line)) });
	}

	/** The domains whose value is a list of statements, by name: core's read statements, and each the steppers declare, derived again only
	 *  where the steppers change. */
	private readonly statementLists = heldPerEntries(
		(steppers: readonly AStepper[]) => steppers,
		(steppers: readonly AStepper[]): ReadonlySet<string> =>
			new Set([DOMAIN_READ_STATEMENT, ...steppers.flatMap((stepper) => declaredDomains(stepper).flatMap(({ selectors, statements }) => (statements === true ? selectors : [])))]),
	);

	/** Each step that `offers` allows and the stepper that declares it, indexed by the first character of the lines it matches, and
	 *  each step that declares resolveFeatureLine with its stepper, in the steppers' order. Both are derived again only where a
	 *  stepper's steps change. */
	private readonly resolvable = heldPerSteps(
		(steppers: readonly AStepper[]): TResolvable => ({
			offered: indexByFirst(declaredSteps(steppers).filter(({ stepperName, actionName, step }) => !this.offers || this.offers(stepperName, actionName, step))),
			hooks: steppers.flatMap((stepper) => Object.values(stepper.steps).flatMap((step) => (step.resolveFeatureLine === undefined ? [] : [{ stepper, step }]))),
		}),
	);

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
			return step.rules().flatMap((stated) => patternApplies(stated.pattern, line, actionName, stepperName, { ...step, rule: parsedRule(step, stated) }));
		if (step.gwta) return patternApplies(step.gwta, line, actionName, stepperName, step);
		return step.exact === line ? [{ actionName, stepperName, step }] : [];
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

/** The step action a line resolves to under a pattern, where the pattern matches it. A line that starts with an uppercase
 *  letter matches only a pattern that starts with an uppercase letter or a placeholder. Prose starts with an
 *  uppercase letter and a step starts with a lowercase letter, so this check separates them. */
function patternApplies(pattern: string, line: string, actionName: string, stepperName: string, step: TStepperStep): TStepAction[] {
	if (/^[A-Z]/.test(line) && !CAPITALIZED.test(pattern) && !pattern.startsWith("{")) return [];
	const applied = matchGwtaToAction(pattern, line, actionName, stepperName, step);
	return applied === undefined ? [] : [applied];
}

export function findFeatureStepsFromStatement(statement: string, steppers: AStepper[], world: TWorld, base: string | undefined, seqStart: number[]): TFeatureStep[] {
	const featureSteps: TFeatureStep[] = [];
	if (!world.runtime.backgrounds) {
		throw new Error("runtime.backgrounds is undefined, so an inline Backgrounds: line can't expand. Set world.runtime.backgrounds before resolving a statement.");
	}
	// expandLine requires a feature context. A Backgrounds: line ignores the context and reads the named backgrounds from
	// world.runtime.backgrounds. A regular statement takes its source path from the context. The `base` argument holds the
	// full path. contextFeature.base holds that path, and contextFeature.path is empty. A statement passed to a step called
	// over RPC or MCP doesn't have a source file, so its base path is empty.
	const contextFeature: TFeature = { path: "", base: base === undefined ? WITHOUT_SOURCE : base, name: "statement-context", content: statement };
	const expanded = expandLine(statement, undefined, world.runtime.backgrounds, contextFeature);
	// Increments the last segment of seqStart for each expanded line that resolves to a step.
	const prefix = seqStart.slice(0, -1);
	let latest = itemAt(seqStart, seqStart.length - 1);
	const resolver = new Resolver(steppers, []);
	for (const x of expanded) {
		const step = featureStepOfLine(resolver, x.line, { path: x.feature.base + x.feature.path, lineNumber: x.lineNumber }, [...prefix, latest]);
		if (!isUnresolved(step)) latest += 1;
		featureSteps.push(step);
	}
	return featureSteps;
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

/** The step a line parses to at `seqPath`, or, where it or a statement it holds doesn't resolve to one step, a Resolver error step. */
export function featureStepOfLine(resolver: Resolver, line: string, source: TFeatureStep["source"], seqPath: number[]): TFeatureStep {
	try {
		return resolver.parsedStep(line, source, seqPath);
	} catch (e) {
		return unresolvedStep(line, source, seqPath, e);
	}
}

/** The Resolver error step of a line that doesn't resolve to one step. The registry doesn't hold that step, and its action returns
 *  the resolution's error: the refusal `why` carries, with its cause and its remedy, or else a failure with its detail. */
function unresolvedStep(line: string, source: TFeatureStep["source"], seqPath: number[], why: unknown): TFeatureStep {
	const { refused, remedy } = carriedRefusal(why);
	const description = typeof why === "string" ? why : errorDetail(why);
	const action = async () => (refused === undefined || remedy === undefined ? actionNotOK(`"${line}" doesn't resolve to a step: ${description}`) : actionRefused(refused, remedy));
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

// X-DECISION: a statement names its step by the predicate the step proves, a waypoint's by the outcome the waypoint states, as an offer and
// the affordances state it, so a statement reaches the one step in scope that proves its functor, and a functor that one step doesn't
// prove is refused.
/** The step a statement dispatches to at `seqPath`: the one step in scope that proves the statement's functor, with each placeholder
 *  given the statement's argument, so a statement's values don't pass through a parse of its line, and each statement it holds
 *  dispatched the same way, by its placeholder. The statement's line is the step's line. A statement whose functor isn't the predicate
 *  of one step in scope, or whose arguments its step's pattern doesn't name, is a Resolver error step. */
export function featureStepOfStatement(
	{ statement, line }: TStatedStatement,
	steppers: AStepper[],
	domains: Readonly<Record<string, TRegisteredDomain>>,
	base: string | undefined,
	seqPath: number[],
): TFeatureStep {
	const source = { path: base === undefined ? WITHOUT_SOURCE : base };
	const applying = provingSteps(steppers, statement.functor);
	const [action] = applying;
	if (action === undefined || applying.length > 1)
		return unresolvedStep(
			line,
			source,
			seqPath,
			`${applying.length} steps in scope prove "${statement.functor}"; state a statement of one step's predicate or one waypoint's outcome`,
		);
	const patternOf = provedPattern(declaredSteps(steppers));
	try {
		const stepValuesMap = valuesOf(statement, patternOfStep(action, action.step.rule), action.step.compares, patternOf, domains);
		const statements = new Map(
			statement.args.flatMap((arg) => {
				const held = heldStatements(arg);
				if (held === undefined) return [];
				const steps = held.map((one, at) => featureStepOfStatement({ statement: one, line: astToLine(one, patternOf, domains) }, steppers, domains, base, [...seqPath, at]));
				return [[arg.name, steps] as const];
			}),
		);
		return { source, in: line, seqPath, action: statedCase({ ...action, stepValuesMap, options: [...statement.options] }), statements };
	} catch (e) {
		return unresolvedStep(line, source, seqPath, e);
	}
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

/** The domains `steppers` declare whose value is a list of statements, by name, apart from core's read statements. */
const listedStatementDomains = heldPerSteps(
	(steppers: readonly AStepper[]): ReadonlySet<string> =>
		new Set(
			steppers.flatMap((stepper) =>
				declaredDomains(stepper).flatMap(({ selectors, statements }) => (statements === true ? selectors.filter((selector) => selector !== DOMAIN_READ_STATEMENT) : [])),
			),
		),
);

/** The steps each statement a call's validated `values` state parses to, by its parameter, whose domain `domainOf` names, at `seqPath`: a
 *  line's steps, or a stated statement's step, which its functor dispatches without a parse of its line; each line of a list of
 *  statements; and the lines of the backgrounds a parameter names. Throws the refusal of a read statement that isn't a read, at its
 *  parameter. A call doesn't have a feature, so each statement resolves without a feature's path. */
export function callStatements(
	domainOf: ReadonlyMap<string, string>,
	values: Readonly<Record<string, unknown>>,
	steppers: AStepper[],
	world: TWorld,
	seqPath: TSeqPath,
): Map<string, TFeatureStep[]> {
	const lines = (written: string) => statementList(written).flatMap((line, at) => findFeatureStepsFromStatement(line, steppers, world, undefined, [...seqPath, at]));
	const listed = listedStatementDomains(steppers);
	return new Map(
		Object.entries(values).flatMap(([name, value]): [string, TFeatureStep[]][] => {
			const domain = domainOf.get(name);
			if (domain === DOMAIN_STATEMENT) {
				const stated = StatementValueSchema.parse(value);
				const at = [...seqPath, 0];
				return [
					[
						name,
						typeof stated === "string"
							? findFeatureStepsFromStatement(stated, steppers, world, undefined, at)
							: [featureStepOfStatement(stated, steppers, world.domains, undefined, at)],
					],
				];
			}
			if (domain === DOMAIN_READ_STATEMENT) {
				const written = String(value);
				const steps = lines(written);
				refuseUnread(written, name, steps, steppers);
				return [[name, steps]];
			}
			if (domain === DOMAIN_BACKGROUND_NAMES)
				return [[name, findFeatureStepsFromStatement(`Backgrounds: ${backgroundNamesSchema.parse(value).join(", ")}`, steppers, world, undefined, [...seqPath, 0])]];
			return domain !== undefined && listed.has(domain) ? [[name, lines(String(value))]] : [];
		}),
	);
}
