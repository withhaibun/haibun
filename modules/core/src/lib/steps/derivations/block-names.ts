/**
 * The names the lines of one block bind. A block is a feature's lines before its first scenario, the lines of a scenario, or the lines of a wayfare. A name has one value within its
 * block, so a line that binds a name again is refused with the line that binds it first.
 */
import { DOMAIN_BINDING_NAME, paramDomainKey } from "../../domains/domains.js";
import { ruleStatedAt, type TFeatureStep } from "../domains/stepper.js";

/** The refusal of a line that binds `name` where the line `first` of its block binds it. */
export const boundAgainRefusal = (name: string, { in: line, source }: Pick<TFeatureStep, "in" | "source">): string =>
	`"${name}" has a value in this block already, from "${line}"${source === undefined ? "" : ` (${ruleStatedAt({ source })})`}; bind another name, or state the line in a scenario or a wayfare of its own`;

/** Each name `step` binds, and each name a statement it holds binds, at any depth. */
const namesBound = ({ action, statements }: TFeatureStep): string[] => [
	...Object.values({ ...action.stepValuesMap }).flatMap(({ domain, term }) => (paramDomainKey(domain) === DOMAIN_BINDING_NAME ? [term] : [])),
	...[...statements.values()].flat().flatMap(namesBound),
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
