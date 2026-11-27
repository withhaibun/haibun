/**
 * The actions a key invokes proving only that it holds itself: an invocation of the key's own root, without a delegation from the
 * instance. A key reads what was delegated to it this way, and a step that admits it (`admitsOwnRoot`, with its reason) is called this way, so a key without
 * a delegation reaches those actions alone. The verifier reads them from the steps it serves.
 */
import { DELEGATIONS_READ_ACTION } from "../../domains/authority-types.js";
import type { StepTool } from "../pipelines/step-registry.js";

/** The actions a key's own root admits: the read of its delegations, and the action of each step of `tools` that states `admitsOwnRoot`. */
export const ownRootActions = (tools: readonly StepTool[]): string[] => [
	DELEGATIONS_READ_ACTION,
	...tools.filter(({ descriptor }) => descriptor.admitsOwnRoot !== undefined).map(({ descriptor }) => descriptor.capability),
];
