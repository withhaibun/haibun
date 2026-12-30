/**
 * The chain lint over the features of an actuality and the waypoints they reach (the waypoint roadmap's L6). A feature uses a waypoint
 * whose outcome one of its lines applies, and establishes a waypoint whose rule it states without a wayfare. Three rules read those
 * relations and each feature's recorded verdict: `unestablished-waypoint`, `unused-waypoint` and `feature-without-evidence`, and their
 * findings carry the remedy that opens the source link of the declaration they name where a package holds its file. A fourth,
 * `unused-step`, reads the steps the features' lines state. The rules `waypoint-cycle` and `impure-proof` refuse the rules as they load
 * (`refuseWaypointCycles`, logic's `impureProofLines`), and the affordances state `impure-proof` as a finding as well. Two rules read each
 * waypoint's own lines: `unread-parameters` and `own-wayfare-proof` (`proofFindings`).
 */
import { FEATURE_EVIDENCE, LINT_FINDING, type TFeatureEntry, type TLintFinding } from "../../domains/goal-resolution.js";
import { OPEN_DECLARATION, type TOpenDeclaration } from "../../transport/domains/rpc-wire.js";
import { isUnresolved, type AStepper, type TStatedRule, type TWaypointRule } from "../../steps/domains/stepper.js";
import { phraseParts } from "../../steps/domains/phrase.js";
import { namesBound, variablesRead } from "../../steps/derivations/block-names.js";
import { constructorName } from "../../domains/constructor-name.js";
import { OUTSIDE_ACTION } from "../../domains/vocabularies.js";
import type { TSourceLink } from "../../domains/source-link.js";
import { LEVEL_STATUS, type TLevelStatus } from "../domains/level-status.js";
import type { TCause, TFeatureTrace } from "../domains/feature-trace.js";
import type { TLinkLine } from "./feature-waypoints.js";
import { actionsRequired, stepRequirements } from "../../domains/actions.js";
import { stepMethodName } from "../../steps/domains/step-method.js";

/** A feature's level in this actuality: its status, and whether the status ends the level. */
type TFeatureLevel = { status: TLevelStatus; ended: boolean };

// U-DECISION: a level that ended in this actuality states the verdict before the last recorded trace does, since it is newer.
/** A feature as the chain reads it, by its path and its name, with the outcomes of the waypoints it reaches, the status of its level in this actuality
 *  where it started, its trace in the last recorded actuality where one states it, and the source link of its file, or null where a
 *  package doesn't hold it. A level that ended states the verdict; else the trace states it, completed where it passed and failed where
 *  it didn't; else the feature has no recorded verdict, and its status is its level's, pending where it hasn't started. */
export function featureEntry(
	{ path, name }: { path: string; name: string },
	{ uses, establishes }: Pick<TFeatureEntry, "uses" | "establishes">,
	level: TFeatureLevel | undefined,
	trace: TFeatureTrace | undefined,
	cause: TCause | null,
	declaration: TSourceLink | null,
): TFeatureEntry {
	const reached = { path, name, cause, uses, establishes, declaration };
	if (level?.ended === true) return { ...reached, status: level.status, evidence: FEATURE_EVIDENCE.actuality };
	if (trace !== undefined) return { ...reached, status: trace.passed ? LEVEL_STATUS.completed : LEVEL_STATUS.failed, evidence: FEATURE_EVIDENCE.trace };
	return { ...reached, status: level === undefined ? LEVEL_STATUS.pending : level.status, evidence: FEATURE_EVIDENCE.none };
}

/** The path of each feature of `features` whose relation `of` names `outcome`. */
const featuresWith = (features: readonly TFeatureEntry[], of: "uses" | "establishes", outcome: string): string[] =>
	features.filter((feature) => feature[of].includes(outcome)).map(({ path }) => path);

/** The path of each feature of `features` that uses the waypoint whose outcome is `outcome`. */
export const usersOf = (features: readonly TFeatureEntry[], outcome: string): string[] => featuresWith(features, "uses", outcome);

/** The path of each feature of `features` that establishes the waypoint whose outcome is `outcome`. */
export const establishersOf = (features: readonly TFeatureEntry[], outcome: string): string[] => featuresWith(features, "establishes", outcome);

// U-DECISION: a finding's remedy and a feature's declaration are null where a package doesn't hold the file, as for a feature or a waypoint
// a caller sends as text, which `lineLocation` doesn't link, so the field is required and states the absence by name.
/** The remedy that opens `source`, a declaration's source link, or null where it is null. */
export const declarationRemedy = (source: TSourceLink | null): TOpenDeclaration | null => (source === null ? null : { do: OPEN_DECLARATION, source });

/** The remedy that opens the line that states `rule`, which `link` links, or null where the rule doesn't state its line, as a saved
 *  waypoint doesn't, or `link` doesn't link it, as for a waypoint a caller sends as text. */
export function ruleDeclaration(rule: Pick<TStatedRule, "source">, link: TLinkLine): TOpenDeclaration | null {
	const { path, lineNumber } = rule.source;
	const source = lineNumber === undefined ? undefined : link({ path, lineNumber });
	return declarationRemedy(source === undefined ? null : source);
}

/** Whether a waypoint's proof reads the environment outside the store: a line of it is an outside check, such as a service that responds
 *  or a file the file system holds. The environment establishes such a waypoint, so no feature or wayfare needs to. */
export const readsEnvironment = ({ proof }: Pick<TWaypointRule, "proof">): boolean => proof.some(({ action }) => action.step.contract?.actionType === OUTSIDE_ACTION.check);

/** A finding of what a waypoint's proof reads. */
type TProofFinding = Extract<TLintFinding, { kind: typeof LINT_FINDING.UNREAD_PARAMETERS | typeof LINT_FINDING.OWN_WAYFARE_PROOF }>;

// X-DECISION: both rules are findings and don't refuse the rules as they load. A proof that reads a variable of its wayfare is also how a waypoint states what a feature
// did earlier in one actuality, such as a page it opened, which no record of the instance states.
/** The findings of what the proof of each of `rules` reads, each with the remedy that opens its declaration through `link`. A waypoint that takes parameters and whose proof
 *  reads none of them is `unread-parameters`: its proof holds for every argument once it holds for one, so a call with other arguments doesn't run its wayfare. A waypoint
 *  whose proof reads variables, each of which its own wayfare binds, is `own-wayfare-proof`: its proof doesn't hold before the wayfare has run in this actuality, so each
 *  actuality runs the wayfare again. A waypoint that doesn't state a proof, whose wayfare runs at each call, isn't judged, nor is a proof with a line the steppers don't resolve. */
export const proofFindings = (rules: readonly TWaypointRule[], link: TLinkLine): TProofFinding[] =>
	rules.flatMap((rule): TProofFinding[] => {
		if (rule.after !== undefined || rule.proof.length === 0 || rule.proof.some(isUnresolved)) return [];
		const read = new Set(rule.proof.flatMap(variablesRead));
		const parameters = phraseParts(rule.pattern).map(({ name }) => name);
		const remedy = ruleDeclaration(rule, link);
		if (parameters.length > 0) return parameters.some((name) => read.has(name)) ? [] : [{ kind: LINT_FINDING.UNREAD_PARAMETERS, waypoint: rule.outcome, parameters, remedy }];
		const bound = new Set(rule.wayfare.flatMap(namesBound));
		return read.size > 0 && [...read].every((name) => bound.has(name)) ? [{ kind: LINT_FINDING.OWN_WAYFARE_PROOF, waypoint: rule.outcome, bound: [...read], remedy }] : [];
	});

// U-DECISION: `unused-waypoint` reads the waypoints a feature states, since a library's waypoints and the saved ones serve features of
// other configs, so one config that doesn't use one of them states nothing about it. `unestablished-waypoint` stays a finding and doesn't
// refuse the rules as they load, since a waypoint without a wayfare also checks what a feature's own lines before it made hold.
/** The findings of the chain lint over `features` and `rules`, the rules of every scope, each with the remedy that opens its declaration
 *  through `link`. */
export function chainFindings(features: readonly TFeatureEntry[], rules: readonly TWaypointRule[], link: TLinkLine): TLintFinding[] {
	const waypoints = rules.filter(({ after }) => after === undefined);
	const unestablished = waypoints.flatMap((rule): TLintFinding[] => {
		const usedBy = usersOf(features, rule.outcome);
		if (rule.wayfare.length > 0 || usedBy.length === 0 || readsEnvironment(rule) || establishersOf(features, rule.outcome).length > 0) return [];
		return [{ kind: LINT_FINDING.UNESTABLISHED_WAYPOINT, waypoint: rule.outcome, usedBy, remedy: ruleDeclaration(rule, link) }];
	});
	const unused = waypoints
		.filter((rule) => rule.scope !== undefined && usersOf(features, rule.outcome).length === 0)
		.map((rule): TLintFinding => ({ kind: LINT_FINDING.UNUSED_WAYPOINT, waypoint: rule.outcome, remedy: ruleDeclaration(rule, link) }));
	const unevidenced = features
		.filter(({ evidence }) => evidence === FEATURE_EVIDENCE.none)
		.map(({ path, declaration }): TLintFinding => ({ kind: LINT_FINDING.FEATURE_WITHOUT_EVIDENCE, feature: path, remedy: declarationRemedy(declaration) }));
	return [...unestablished, ...unused, ...proofFindings(rules, link), ...unevidenced];
}

// C-DECISION: a caller that holds a step's action can call each declared step, so the finding states that no line tests the step, and
// names the action, and never that the step can't be reached. One finding names every such step of a stepper, so a feature that loads a
// stepper for one of its steps adds one entry to the list.
/** The `unused-step` finding of each of `steppers` that declares a step `stated`, the methods the lines of the features and their waypoints
 *  state, doesn't hold. */
export const unusedSteps = (steppers: readonly AStepper[], stated: ReadonlySet<string>): TLintFinding[] =>
	steppers.flatMap((stepper): TLintFinding[] => {
		const stepperName = constructorName(stepper);
		const steps = Object.entries(stepper.steps).filter(([stepName]) => !stated.has(stepMethodName(stepperName, stepName)));
		if (steps.length === 0) return [];
		return [
			{
				kind: LINT_FINDING.UNUSED_STEP,
				stepperName,
				steps: steps.map(([stepName, step]) => ({ stepName, actions: actionsRequired(stepRequirements(stepperName, stepName, step)) })),
			},
		];
	});
