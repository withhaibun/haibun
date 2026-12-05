/**
 * The value a value term computes from the variables it names: a sum or a difference of numbers and variables, or the next member
 * of a variable's ordered set, which stays at the last member. A term that doesn't compute is refused with its cause: a variable it
 * names isn't set, a value isn't a number, or a value isn't a member of its ordered set.
 */
import type { TWorld } from "../../actuality/domains/world.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import { isRefusal } from "../../domains/util.js";
import { DOMAIN_NUMBER, DOMAIN_STRING, normalizeDomainKey } from "../../domains/domains.js";
import type { AStepper, TFeatureStep } from "../domains/stepper.js";
import { EXPR, isNumberText, type TArithmeticOperator, type TExpr, type TValueTermExpr } from "../domains/statement-ast.js";

/** A value an operand holds or a term computes: the value, its domain and whether it is a secret. */
type TValue = Pick<TStepValue, "value" | "domain" | "secret">;
/** A computed value, or why it doesn't compute. */
type TComputed = TValue | { refused: string };
/** What each arithmetic operator computes. */
const COMPUTES = { sum: (a, b) => a + b, difference: (a, b) => a - b } as const satisfies Record<TArithmeticOperator, (a: number, b: number) => number>;
/** What a term computes over: the world whose variables and domains it reads, the step it fills and actuality's steppers. */
type TComputing = { world: TWorld; featureStep: TFeatureStep; steppers: AStepper[] };

/** The text an operand names in a refusal: a literal's text or a term's name. */
const named = (expr: TExpr): string => (expr.kind === EXPR.literal || expr.kind === EXPR.term ? expr.text : expr.kind);

/** The value of an operand: a literal as written, a variable's value, or the value a nested value term computes. */
async function operandValue(expr: TExpr, computing: TComputing): Promise<TComputed> {
	const { world, featureStep, steppers } = computing;
	if (expr.kind === EXPR.literal) return { value: expr.text, domain: isNumberText(expr.text) ? DOMAIN_NUMBER : DOMAIN_STRING };
	if (expr.kind === EXPR.arithmetic || expr.kind === EXPR.next) return await computedValue(expr, computing);
	if (expr.kind !== EXPR.term) return { refused: `a value term's operand is a number or a variable, and ${expr.kind} isn't one` };
	// U-DECISION: an operand reads a variable, or a waypoint's or a quantifier's binding, as `increment` read its variable, and not an
	// environment variable.
	const resolved = await world.shared.resolveVariable({ term: expr.text, origin: Origin.var }, featureStep, steppers, { secure: true });
	if (resolved.value !== undefined) return resolved;
	return { refused: `${await world.shared.unsetReason(expr.text, featureStep)}; set it before this step reads it` };
}

/** An operand's value as a number, or the refusal of a value that isn't one. */
function numberOf(expr: TExpr, value: TValue): number | { refused: string } {
	const number = typeof value.value === "number" || typeof value.value === "string" ? Number(value.value) : NaN;
	return Number.isFinite(number) ? number : { refused: `${named(expr)} holds ${JSON.stringify(value.value)}, which isn't a number, so it doesn't add or subtract` };
}

/** The sum or the difference an arithmetic term computes. A value computed from a secret is a secret. */
async function arithmeticValue(expr: Extract<TExpr, { kind: typeof EXPR.arithmetic }>, computing: TComputing): Promise<TComputed> {
	const [left, right] = [await operandValue(expr.left, computing), await operandValue(expr.right, computing)];
	if (isRefusal(left)) return left;
	if (isRefusal(right)) return right;
	const [a, b] = [numberOf(expr.left, left), numberOf(expr.right, right)];
	if (typeof a !== "number") return a;
	if (typeof b !== "number") return b;
	return { value: COMPUTES[expr.operator](a, b), domain: DOMAIN_NUMBER, secret: left.secret === true || right.secret === true };
}

/** The member of an ordered set after a variable's value, or its value where it is the last member. */
async function nextValue(expr: Extract<TExpr, { kind: typeof EXPR.next }>, computing: TComputing): Promise<TComputed> {
	const held = await operandValue(expr.value, computing);
	if (isRefusal(held)) return held;
	const domain = computing.world.domains[normalizeDomainKey(held.domain)];
	if (domain?.comparator === undefined || domain.values === undefined)
		return { refused: `${named(expr.value)} holds a value of ${held.domain}, which isn't an ordered set, so it doesn't have a value after it` };
	const at = domain.values.indexOf(String(held.value));
	if (at === -1) return { refused: `${named(expr.value)} holds "${String(held.value)}", which isn't a member of the ordered set ${held.domain}` };
	const next = domain.values[at + 1];
	return { value: next === undefined ? held.value : next, domain: held.domain, secret: held.secret };
}

/** The value a value term computes, or why it doesn't compute. */
const computedValue = async (expr: TValueTermExpr, computing: TComputing): Promise<TComputed> =>
	expr.kind === EXPR.arithmetic ? await arithmeticValue(expr, computing) : await nextValue(expr, computing);

/** The value of a step's parameter that states a value term, as the parameter's term `written` states it, or why it doesn't compute. */
export async function valueOfTerm(expr: TValueTermExpr, written: string, computing: TComputing): Promise<TStepValue | { refused: string }> {
	const computed = await computedValue(expr, computing);
	return isRefusal(computed) ? computed : { ...computed, term: written, origin: Origin.var };
}
