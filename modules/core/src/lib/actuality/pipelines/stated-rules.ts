/**
 * The parsed rules of the steps that state rules. A step states each rule as written (`TStatedRule`), and each is parsed once, in the
 * scope that states it: every line of its proof and of its wayfare to the step that line resolves to (`TWaypointRule`). A step that
 * applies a rule holds the parsed rule, so a proof, a wayfare, the cycle check and the read check read its lines without parsing them
 * again. Each rule's parsed object is held before any line of the scope is parsed, so a line can apply a rule stated after it in its
 * scope, and rules that apply each other hold each other's objects, which `waypointCycles` refuses. A rule's lines are parsed where a
 * check at load first reads them, or else in the order the rules are stated, so a check of a line reads the parsed lines of a rule
 * stated after it.
 */
import type { TStepInput } from "../domains/actuality.js";
import { actionUnknown } from "../../domains/util.js";
import { UNRESOLVED_STEP, isUnresolved, type AStepper, type TFeatureStep, type TStatedRule, type TStepperStep, type TWaypointRule } from "../../steps/domains/stepper.js";
import { BlockNames } from "../../steps/derivations/block-names.js";

/** The parsed rule of each rule a step states, by the step and the rule as it states it. Each stepper of each world declares its own step objects, so
 *  a rule two worlds' steppers state, such as a module's constant, is parsed through each world's steps apart. */
const parsedOf = new WeakMap<TStepperStep, WeakMap<TStatedRule, TWaypointRule>>();

/** The parsed rules `step` holds, held from its first. */
function heldBy(step: TStepperStep): WeakMap<TStatedRule, TWaypointRule> {
	const held = parsedOf.get(step);
	if (held !== undefined) return held;
	const made = new WeakMap<TStatedRule, TWaypointRule>();
	parsedOf.set(step, made);
	return made;
}

/** The parts of a rule that hold lines, which are the lines of one block. */
const RULE_LINES = ["proof", "wayfare"] as const;
type TRuleLines = Record<(typeof RULE_LINES)[number], TFeatureStep[]>;
/** Parses a line of a rule, whose block binds `names`. */
export type TParseRuleLine = (line: TStepInput, names: BlockNames) => TFeatureStep;

/** The rule as stated and its parsed lines, by each parsed rule, so a line that didn't resolve can be parsed again in its place. */
const linesHeld = new WeakMap<TWaypointRule, { stated: TStatedRule; parsed: TRuleLines }>();

/** Holds `stated` as the parsed rule of `step`, whose lines `linesOf` returns, with `parsed`, the lines it holds. */
function heldRule(step: TStepperStep, stated: TStatedRule, parsed: TRuleLines, linesOf: (part: (typeof RULE_LINES)[number]) => TFeatureStep[]): TWaypointRule {
	const rule: TWaypointRule = {
		...stated,
		get proof() {
			return linesOf("proof");
		},
		get wayfare() {
			return linesOf("wayfare");
		},
	};
	heldBy(step).set(stated, rule);
	linesHeld.set(rule, { stated, parsed });
	return rule;
}

/** The step a line of a rule stands as while a line of that same rule is being parsed and reads it: the line isn't parsed yet, so it is a
 *  Resolver error step, which a check at load refuses as a line that doesn't resolve. */
function unparsedLine({ in: line, source }: TStepInput): TFeatureStep {
	const description = `"${line}" was needed before it was parsed, because another line of the same rule refers back to the rule. A rule whose lines apply the rule itself is a cycle and is rejected.`;
	return { in: line, source, seqPath: [0], action: { ...UNRESOLVED_STEP, step: { description, action: async () => actionUnknown(description) } }, statements: new Map() };
}

// X-DECISION: a rule's lines are parsed where a check at load, such as the read check of a negation or of a read statement, first reads
// them, so the check reads the parsed lines of a rule stated after the line it checks. A rule whose own line reads it reads its lines
// that aren't parsed yet as Resolver error steps; such a rule applies itself, which `waypointCycles` refuses as actuality starts.
/** Parses the lines of each rule a step of `steppers` states that isn't parsed, each line through `parse`. Each such rule's object is
 *  held before the first line is parsed, so a line applies any rule the steps state, and each rule's lines are parsed where they are
 *  first read, or else in the order the rules are stated. */
export function parseStatedRules(steppers: readonly AStepper[], parse: TParseRuleLine): void {
	const unparsed = steppers.flatMap((stepper) =>
		Object.values(stepper.steps).flatMap((step) => (step.rules === undefined ? [] : step.rules().flatMap((stated) => (heldBy(step).has(stated) ? [] : [{ step, stated }])))),
	);
	const fills = unparsed.map(({ step, stated }) => {
		const parsed: TRuleLines = { proof: [], wayfare: [] };
		let parsing: boolean | undefined;
		const fill = (): void => {
			if (parsing !== undefined) return;
			parsing = true;
			const names = new BlockNames();
			for (const part of RULE_LINES) for (const line of stated[part]) parsed[part].push(parse(line, names));
			parsing = false;
		};
		heldRule(step, stated, parsed, (part) => {
			fill();
			return parsing ? stated[part].map((line, at) => parsed[part][at] ?? unparsedLine(line)) : parsed[part];
		});
		return fill;
	});
	for (const fill of fills) fill();
}

/** Holds `stated`, a rule `step` states while actuality runs, with the lines its stepper parsed as the rule arrived, and returns it. */
export function holdParsedRule(step: TStepperStep, stated: TStatedRule, proof: readonly TFeatureStep[], wayfare: readonly TFeatureStep[]): TWaypointRule {
	const parsed: TRuleLines = { proof: [...proof], wayfare: [...wayfare] };
	return heldRule(step, stated, parsed, (part) => parsed[part]);
}

/** Whether `step`, or a statement it holds, is a Resolver error step. */
const holdsUnresolved = (step: TFeatureStep): boolean => isUnresolved(step) || [...step.statements.values()].some((held) => held.some(holdsUnresolved));

// X-DECISION: a waypoint saved while actuality runs adds an outcome that a rule's line may apply, so where one is saved, each line of the
// rules in scope that didn't resolve, or holds a statement that didn't, is parsed again; a line that resolved isn't. The cycle check reads
// the rules with those lines, and the rules hold them once the saved waypoint is kept.
/** `rules`, each with every line that is or holds a Resolver error step parsed again through `parse`, and `hold`, which holds those lines
 *  as the rules' own. */
export function unresolvedParsedAgain(rules: readonly TWaypointRule[], parse: TParseRuleLine): { rules: TWaypointRule[]; hold: () => void } {
	const again = rules.map((rule) => {
		const held = linesHeld.get(rule);
		const names = new BlockNames();
		const linesOf = (part: (typeof RULE_LINES)[number]): TFeatureStep[] =>
			rule[part].map((line, at) => {
				const stated = held?.stated[part][at];
				return stated !== undefined && holdsUnresolved(line) ? parse(stated, names) : names.holding(line);
			});
		return { rule: { ...rule, proof: linesOf("proof"), wayfare: linesOf("wayfare") }, held };
	});
	const hold = (): void => {
		for (const { rule, held } of again) if (held !== undefined) for (const part of RULE_LINES) held.parsed[part].splice(0, rule[part].length, ...rule[part]);
	};
	return { rules: again.map(({ rule }) => rule), hold };
}

/** The parsed rule of `stated`, a rule `step` states. Throws where its lines weren't parsed: the Resolver parses a scope's rules once its
 *  lines have passed the hooks that state them, and a stepper that states a rule while actuality runs holds it with its parsed lines. */
export function parsedRule(step: TStepperStep, stated: TStatedRule): TWaypointRule {
	const rule = parsedOf.get(step)?.get(stated);
	if (rule === undefined)
		throw new Error(
			`the lines of the rule for "${stated.outcome}" haven't been parsed yet. A Resolver parses a scope's rules after the hooks that declare them have run on its lines.`,
		);
	return rule;
}
