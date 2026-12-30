/**
 * The names a line binds and the variables it reads, and the names the lines of one block bind. A block is a feature's lines before its first scenario, the lines of a scenario, or the lines of a wayfare. A name has one value within its
 * block, so a line that binds a name again is refused with the line that binds it first.
 */
import { DOMAIN_BINDING_NAME, WHOLE_TEXT_DOMAINS, paramDomainKey } from "../../domains/domains.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import { namesInBraces } from "../domains/names.js";
import { namesComputed, valueTerm } from "../domains/statement-ast.js";
import { ruleStatedAt, type TFeatureStep } from "../domains/stepper.js";

/** The refusal of a line that binds `name` where the line `first` of its block binds it. */
export const boundAgainRefusal = (name: string, { in: line, source }: Pick<TFeatureStep, "in" | "source">): string =>
	`"${name}" has a value in this block already, from "${line}"${source === undefined ? "" : ` (${ruleStatedAt({ source })})`}; bind another name, or state the line in a scenario or a wayfare of its own`;

/** Each name `step` binds, and each name a statement it holds binds, at any depth. */
export const namesBound = ({ action, statements }: TFeatureStep): string[] => [
	...Object.values({ ...action.stepValuesMap }).flatMap(({ domain, term }) => (paramDomainKey(domain) === DOMAIN_BINDING_NAME ? [term] : [])),
	...[...statements.values()].flat().flatMap(namesBound),
];

/** The names a parameter's term reads: each name in its braces, and for a term that isn't a quoted text or an environment variable, the term itself and each operand of the value term it states. */
export function namesReadIn({ term, origin }: TStepValue): string[] {
	if (origin === Origin.quoted || origin === Origin.env) return namesInBraces(term);
	const computes = valueTerm(term);
	return [term, ...namesInBraces(term), ...(computes === undefined ? [] : namesComputed(computes))];
}

/** Each variable `step` reads, and each a statement it holds reads, at any depth: the name before the first dot of each name its terms read. A statement's own text is read as the step it parsed to. */
export const variablesRead = ({ action, statements }: TFeatureStep): string[] => [
	...Object.values({ ...action.stepValuesMap }).flatMap((value) =>
		WHOLE_TEXT_DOMAINS.includes(paramDomainKey(value.domain)) ? [] : namesReadIn(value).map((name) => name.split(".", 1).join()),
	),
	...[...statements.values()].flat().flatMap(variablesRead),
];

// C-DECISION: a name is bound once in a block wherever its lines state it, a statement of an `if … then` among them, so a reader finds a name's value at the one line that states it. The
// rule reads the lines of a block, and not the values actuality holds: a scenario's lines read the names the lines before it bind, a wayfare's among them, and a wayfare applied again binds its names again.
/** Holds the first line of a block that binds each name. */
export class BlockNames {
	readonly #lines = new Map<string, TFeatureStep>();

	/** Returns `step`, a line of the block, with its names held. Throws where the block binds one of them already. */
	holding(step: TFeatureStep): TFeatureStep {
		for (const name of namesBound(step)) {
			const first = this.#lines.get(name);
			if (first !== undefined) throw new Error(boundAgainRefusal(name, first));
			this.#lines.set(name, step);
		}
		return step;
	}
}
