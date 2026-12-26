/**
 * The predicate registry's check of the steppers' declarations: each step declared once with every face the registry derives
 * from it. A step's faces are its pattern, which parses a line, its functor (an action or a reading), the IRI its method
 * names, and the renderer its pattern gives. A finding is a missing face, a pattern another step declares where neither step
 * takes its lines from the other, a pattern whose own line parses to another step or to more than one, a parameter whose domain is string, or a
 * contract whose terms the registry doesn't list (`contract-declarations.ts`).
 */
import { declaredDomains, type AStepper, type TStepAction, type TStepperStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { DOMAIN_STRING, domainParts, STATEMENT_STEPS_DOMAINS } from "@haibun/core/lib/domains/domains.js";
import { declaredSteps } from "@haibun/core/lib/steps/derivations/predicate-registry.js";
import { joinedLine } from "@haibun/core/lib/steps/derivations/statement-ast.js";
import { phraseParts, placeholderOf, stepParts } from "@haibun/core/lib/steps/domains/phrase.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { contractFindings } from "./contract-declarations.js";

type TDeclarationFinding = { method: string; finding: string };

export const MISSING_PATTERN = "doesn't declare a pattern, an exact line, prose or rules. Give it a pattern or an exact line.";
export const DUPLICATE_PATTERN = "declares the same pattern as another step. Change one pattern, or state fallback in the step that leaves its lines to the other.";
export const PARSES_TWO_WAYS = "declares a pattern whose own example line doesn't parse to this step alone";
/** The remedy of a pattern whose own line parses to another step, or doesn't parse to one step. */
const PARSES_ALONE = "Change the pattern so only this step parses its line, or state fallback in the step that leaves its lines to the other.";
export const STRING_PARAMETER = "takes a parameter whose domain is string, which doesn't describe what the value is";

/** The place of a term, and the place of a statement, in a pattern's shape. */
const TERM_PLACE = "{}";
const STATEMENT_PLACE = "{statement}";
/** A pattern with each placeholder's name and domain left out apart from whether it takes a statement, and the words of a connective between two of the statements it joins,
 *  so two patterns that parse the same lines compare equal. A term's place and a statement's place read different texts: `given x as pass` holds a statement, and
 *  `given x as "pass"` a value. */
const shapeOf = (step: TStepperStep): string | undefined =>
	step.gwta === undefined
		? step.exact
		: step.gwta
				.replace(/\{([^}]*)\}/g, (_, placeholder: string) => {
					const { domain } = placeholderOf(placeholder);
					return STATEMENT_STEPS_DOMAINS.includes(domain) ? joinedLine([STATEMENT_PLACE, STATEMENT_PLACE], domain) : TERM_PLACE;
				})
				.toLowerCase();

/** The term a sample line gives a placeholder where its domain doesn't complete one. */
const SAMPLE_TERM = "x";

/** The text of a pattern that each of its lines states: the pattern without the parts a line may leave out. */
const requiredText = (gwta: string): string => gwta.replace(/\([^)]*\)\?/g, "");

/** A line that a pattern states: each placeholder given the statement `statement` where its domain holds statements, two of it where a connective joins them, and
 *  otherwise the term `termOf` gives its domain, quoted unless the pattern quotes it. */
const sampleLine = (gwta: string, statement: string, termOf: (domain: string) => string): string =>
	requiredText(gwta)
		.replace(/\\(.)/g, "$1")
		.replace(/(")?\{([^}]*)\}/g, (_, quoted: string | undefined, placeholder: string) => {
			const { domain } = placeholderOf(placeholder);
			if (STATEMENT_STEPS_DOMAINS.includes(domain)) return joinedLine([statement, statement], domain);
			return quoted === undefined ? `"${termOf(domain)}"` : `"${termOf(domain)}`;
		});

/** The line of the first step whose line needs no term, though it may take one, which a sample line states where a place takes a statement, since a line that holds a connective reads only where
 *  each text the connective joins is a statement. */
function sampleStatement(declared: readonly TStepAction[]): string {
	const [line] = declared.flatMap(({ step: { gwta } }) =>
		gwta !== undefined && phraseParts(requiredText(gwta)).length === 0 ? [sampleLine(gwta, SAMPLE_TERM, () => SAMPLE_TERM)] : [],
	);
	return line === undefined ? SAMPLE_TERM : line;
}

/** Those of `peers`, the steps that declare one pattern, that take its lines, as the resolver selects one: the unique step, or those that aren't a fallback. */
function takingLines<T extends { step: TStepperStep }>(peers: readonly T[]): T[] {
	const unique = peers.filter(({ step }) => step.unique);
	return unique.length === 1 ? unique : peers.filter(({ step }) => peers.length === 1 || step.fallback !== true);
}

/** The findings of the steppers' declarations. `resolve` returns the step a line parses to, and throws where it doesn't parse to one. */
export function declarationFindings(steppers: readonly AStepper[], resolve: (line: string) => TStepAction): TDeclarationFinding[] {
	return [...stepFindings(steppers, resolve), ...contractFindings(steppers)];
}

/** The findings of each step's faces. */
function stepFindings(steppers: readonly AStepper[], resolve: (line: string) => TStepAction): TDeclarationFinding[] {
	const declared = declaredSteps(steppers);
	const completions = new Map(
		steppers.flatMap(declaredDomains).flatMap(({ selectors, completions: complete }) => (complete === undefined ? [] : selectors.map((selector) => [selector, complete] as const))),
	);
	// A step takes its line where each term is one its domain accepts: the first its domain completes.
	const completed = (domain: string): string => completions.get(domain)?.("")[0] ?? SAMPLE_TERM;
	const byShape = Map.groupBy(
		declared.filter(({ step }) => shapeOf(step) !== undefined),
		({ step }) => shapeOf(step),
	);
	const statement = sampleStatement(declared);
	return declared.flatMap((one): TDeclarationFinding[] => {
		const method = stepMethodName(one.stepperName, one.actionName);
		const { step } = one;
		if (step.gwta === undefined && step.exact === undefined && step.prose !== true && step.rules === undefined) return [{ method, finding: MISSING_PATTERN }];
		const shape = shapeOf(step);
		const peers = shape === undefined ? undefined : byShape.get(shape);
		const taking = peers === undefined ? [one] : takingLines(peers);
		if (taking.length !== 1) return [{ method, finding: DUPLICATE_PATTERN }];
		if (step.gwta === undefined || !taking.includes(one)) return [];
		const untyped = stepParts(step).flatMap(({ name, domain }) => (domainParts(domain).includes(DOMAIN_STRING) ? [name] : []));
		if (untyped.length > 0) return [{ method, finding: `${STRING_PARAMETER}: ${untyped.join(", ")}. Give each a domain that describes its value.` }];
		const line = sampleLine(step.gwta, statement, completed);
		try {
			const parsed = resolve(line);
			return parsed.stepperName === one.stepperName && parsed.actionName === one.actionName
				? []
				: [{ method, finding: `${PARSES_TWO_WAYS}: \`${line}\` parses to ${parsed.stepperName}.${parsed.actionName}. ${PARSES_ALONE}` }];
		} catch (err) {
			return [{ method, finding: `${PARSES_TWO_WAYS}: \`${line}\` doesn't parse to one step (${errorDetail(err)}). ${PARSES_ALONE}` }];
		}
	});
}
