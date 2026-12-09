/**
 * The actions a key invokes proving only that it holds itself: an invocation of the key's own root, without a delegation from the
 * instance. A key reads what was delegated to it this way, and a step that admits it (`admitsOwnRoot`, with its reason) is called this way, so a key without
 * a delegation reaches those actions alone. The verifier reads them from the steps it serves, and a page from the steps it reads.
 */
import { DELEGATIONS_READ_ACTION } from "../../domains/authority-types.js";
import type { TStepDescriptor } from "../domains/step-discovery.js";

/** The actions a key's own root admits: the read of its delegations, and the action of each step of `steps` that states `admitsOwnRoot`. */
export const ownRootActions = (steps: readonly Pick<TStepDescriptor, "admitsOwnRoot" | "capability">[]): string[] => [
	DELEGATIONS_READ_ACTION,
	...steps.filter(({ admitsOwnRoot }) => admitsOwnRoot !== undefined).map(({ capability }) => capability),
];
