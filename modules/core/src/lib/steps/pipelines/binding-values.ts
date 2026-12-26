/**
 * The value a line binds a name to, read by the form the line states it in (`valueForm`). A value built from a secret is a secret. A value that doesn't read is refused with its cause:
 * a name that isn't set, an operand that isn't a number, or a value that isn't a member of its ordered set.
 */
import type { TWorld } from "../../actuality/domains/world.js";
import { DOMAIN_JSON, DOMAIN_NUMBER, DOMAIN_STRING, domainKeyOfLabel, domainParts, jsonValueDomain, normalizeDomainKey } from "../../domains/domains.js";
import { parseDotPath } from "../../domains/dot-path.js";
import { Origin, type TOrigin, type TStepValue } from "../../domains/protocol.js";
import { isRefusal } from "../../domains/util.js";
import { VALUE_FORM, valueForm, type TValueForm } from "../domains/binding.js";
import { isName } from "../domains/names.js";
import { WRITES_VALUE, type TValueWriter } from "../domains/value-text.js";
import { EXPR, isNumberText, type TArithmeticOperator, type TExpr, type TValueTermExpr } from "../domains/statement-ast.js";
import type { TFeatureStep } from "../domains/stepper.js";

/** A value: what it is, its domain and whether it is a secret. The value of a name that isn't set is undefined. */
type TValue = Pick<TStepValue, "value" | "domain" | "secret">;
/** A value a line states, or why it states none. */
type TRead = TValue | { refused: string };

/** What each arithmetic operator computes. */
const COMPUTES = { sum: (a, b) => a + b, difference: (a, b) => a - b } as const satisfies Record<TArithmeticOperator, (a: number, b: number) => number>;

/** The refusal of a sum's operand that isn't set, with the reason it isn't. */
export const unsetOperandRefusal = (reason: string): string => `${reason}; bind it before this step reads it`;

/** The text an operand names in a refusal: a literal's text or a term's name. */
const named = (expr: TExpr): string => (expr.kind === EXPR.literal || expr.kind === EXPR.term ? expr.text : expr.kind);

/** An operand's value as a number, or the refusal of a value that isn't one. */
function numberOf(expr: TExpr, { value }: TValue): number | { refused: string } {
	const number = typeof value === "number" || (typeof value === "string" && isNumberText(value)) ? Number(value) : NaN;
	return Number.isFinite(number) ? number : { refused: `${named(expr)} holds ${JSON.stringify(value)}, which isn't a number, so it doesn't add or subtract` };
}

/** A text of `length` random lowercase letters and digits. */
function randomCharacters(length: number): string {
	const digits = Array.from(crypto.getRandomValues(new Uint32Array(length)), (random) => (random % 36).toString(36));
	return digits.join("");
}

/** Reads the values that the lines of one step bind, in the world the step runs in. */
export class BindingValues {
	constructor(
		private readonly world: TWorld,
		private readonly featureStep: TFeatureStep,
	) {}

	/** The value `stated` binds, or why it states none. A call states a value as data, whose domain is its type's. A name that isn't set has an undefined value. */
	async of(stated: TStepValue): Promise<TStepValue | { refused: string }> {
		const read = stated.value === undefined ? await this.read(stated) : { value: stated.value, domain: jsonValueDomain(stated.value) };
		return isRefusal(read) ? read : { ...read, term: stated.term, origin: Origin.var };
	}

	private read({ term, origin }: TStepValue): Promise<TRead> {
		if (origin === Origin.quoted) return this.filled(term, WRITES_VALUE.text, DOMAIN_STRING);
		if (origin !== Origin.defined) return this.named(term, origin);
		const form = valueForm(term);
		return form === undefined ? this.domainTerm(term) : this.formed(form);
	}

	/** The value a line states in `form`. */
	private async formed(form: TValueForm): Promise<TRead> {
		switch (form.form) {
			case VALUE_FORM.text:
				return this.filled(form.template, WRITES_VALUE.text, DOMAIN_STRING);
			case VALUE_FORM.number:
				return { value: form.number, domain: DOMAIN_NUMBER };
			case VALUE_FORM.list:
				return this.list(form.items);
			case VALUE_FORM.typed:
				return this.filled(form.template, WRITES_VALUE.text, domainKeyOfLabel(this.world.domains, form.label));
			case VALUE_FORM.random:
				return { value: randomCharacters(form.length), domain: DOMAIN_STRING };
			case VALUE_FORM.json:
				return this.filled(form.template, WRITES_VALUE.json, DOMAIN_JSON);
			case VALUE_FORM.computed:
				return this.computed(form.computes);
			case VALUE_FORM.named: {
				const held = await this.named(form.name, Origin.defined);
				return isRefusal(held) || held.value !== undefined || isName(parseDotPath(form.name).baseName) ? held : this.domainTerm(form.name);
			}
		}
	}

	/** A template of `domain` with each name in braces given its value as `writes` writes it. */
	private async filled(template: string, writes: TValueWriter, domain: string): Promise<TRead> {
		const filled = await this.world.shared.interpolate(template, this.featureStep, { writes });
		return "error" in filled ? { refused: filled.error } : { ...filled, domain };
	}

	/** The value a name names: a waypoint's or a quantifier's argument, a variable, a path into one, or an environment variable. */
	private named(name: string, origin: TOrigin): Promise<TValue> {
		return this.world.shared.resolveVariable({ term: name, origin }, this.featureStep, { secure: true });
	}

	/** A list of the values its items state. */
	private async list(items: readonly TValueForm[]): Promise<TRead> {
		const values: unknown[] = [];
		let secret = false;
		for (const item of items) {
			const read = await this.formed(item);
			if (isRefusal(read)) return read;
			values.push(read.value);
			if (read.secret === true) secret = true;
		}
		return { value: values, domain: DOMAIN_JSON, secret };
	}

	/** The value of a domain that names `term` as its own, as a page's target is `shu:graph-node "a@test.com"`. */
	private domainTerm(term: string): Promise<TRead> {
		const { domains } = this.world;
		const domain = Object.keys(domains).find((key) => domainParts(key).length === 1 && domains[key]?.names?.(term) === true);
		return domain === undefined ? Promise.resolve({ value: undefined, domain: DOMAIN_STRING }) : this.filled(term, WRITES_VALUE.target, domain);
	}

	/** The value a value term computes. */
	private computed(expr: TValueTermExpr): Promise<TRead> {
		return expr.kind === EXPR.arithmetic ? this.arithmetic(expr) : this.next(expr);
	}

	/** The value of an operand: a number as written, a name's value, or the value a nested value term computes. */
	private async operand(expr: TExpr): Promise<TRead> {
		if (expr.kind === EXPR.literal) return { value: expr.text, domain: isNumberText(expr.text) ? DOMAIN_NUMBER : DOMAIN_STRING };
		if (expr.kind === EXPR.arithmetic || expr.kind === EXPR.next) return this.computed(expr);
		if (expr.kind !== EXPR.term) return { refused: `a value term's operand is a number or a name, and ${expr.kind} isn't one` };
		// U-DECISION: an operand reads a variable, or a waypoint's or a quantifier's argument, and not an environment variable.
		const held = await this.named(expr.text, Origin.var);
		return held.value === undefined ? { refused: unsetOperandRefusal(await this.world.shared.unsetReason(expr.text, this.featureStep)) } : held;
	}

	/** The sum or the difference an arithmetic term computes. */
	private async arithmetic(expr: Extract<TExpr, { kind: typeof EXPR.arithmetic }>): Promise<TRead> {
		const [left, right] = [await this.operand(expr.left), await this.operand(expr.right)];
		if (isRefusal(left)) return left;
		if (isRefusal(right)) return right;
		const [a, b] = [numberOf(expr.left, left), numberOf(expr.right, right)];
		if (typeof a !== "number") return a;
		if (typeof b !== "number") return b;
		return { value: COMPUTES[expr.operator](a, b), domain: DOMAIN_NUMBER, secret: left.secret === true || right.secret === true };
	}

	/** The member of an ordered set after a name's value, or its value where it is the last member. */
	private async next(expr: Extract<TExpr, { kind: typeof EXPR.next }>): Promise<TRead> {
		const held = await this.operand(expr.value);
		if (isRefusal(held)) return held;
		const domain = this.world.domains[normalizeDomainKey(held.domain)];
		if (domain?.comparator === undefined || domain.values === undefined)
			return { refused: `${named(expr.value)} holds a value of ${held.domain}, which isn't an ordered set, so it doesn't have a value after it` };
		const at = domain.values.indexOf(String(held.value));
		if (at === -1) return { refused: `${named(expr.value)} holds "${String(held.value)}", which isn't a member of the ordered set ${held.domain}` };
		const next = domain.values[at + 1];
		return { value: next === undefined ? held.value : next, domain: held.domain, secret: held.secret };
	}
}
