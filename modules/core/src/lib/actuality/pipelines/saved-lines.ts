/**
 * The bound of a saved waypoint's lines. The save records the actions that the lines require, which its writer holds, and each run holds those of them that its caller holds. So a line does no more than
 * its writer could and no more than its caller may, however the waypoint is reached. The list is data of the record, apart from who runs the lines and when, so work kept for later runs under the same bound.
 */
import { actionsRequired, capabilityAllows, EVERY_ACTION, stepRequirements, widening, type TAction, type TRequirements } from "../../domains/actions.js";
import { admitApart, inCall, laterCall, mayRun, readsHeld, runAnothersText, writeActionsHeld } from "../../domains/capability-context.js";
import type { TDeclaredQuorum } from "../../domains/quorum.js";
import { SAVE_DECLARATION_METHOD } from "../../domains/saved-declaration.js";
import { fieldRefusal, type TCausedRefusal } from "../../domains/refusal-terms.js";
import { heldOfCall } from "../../pipelines/principal.js";
import { argumentActionsHeld } from "../../steps/pipelines/gate.js";
import { normalizeDomainKey } from "../../domains/domains.js";
import { contractWrites } from "../../steps/domains/contract.js";
import type { TFeatureStep, TStepContext, TWaypointRule } from "../../steps/domains/stepper.js";
import { REMEDY, refusalError } from "../../transport/domains/rpc-wire.js";
import { reachedSteps } from "../derivations/feature-waypoints.js";
import type { TWorld } from "../domains/world.js";

/** The field of a saved declaration that a refusal of its lines names. */
export const STATEMENTS_FIELD = "statements";

/** Returns what each of `lines`, each statement they nest and each line of the waypoints they apply requires. */
const requirementsOf = (lines: readonly TFeatureStep[]): TRequirements[] =>
	reachedSteps(lines).map(({ action }) => stepRequirements(action.stepperName, action.actionName, action.step));

/** Returns each action that `requirements` name, once. An action that only an argument of a call determines, as a file's address does, isn't among them (`argumentActionsHeld`). */
const actionsIn = (requirements: readonly TRequirements[]): TAction[] => [...new Set(requirements.flatMap(actionsRequired))];

/** Returns each action that `lines`, each statement they nest and each line of the waypoints they apply require, once. */
export const linesActions = (lines: readonly TFeatureStep[]): TAction[] => actionsIn(requirementsOf(lines));

/** Returns each type of record that the contract of a step which `lines` reach states that the step writes. */
export const linesWrite = (lines: readonly TFeatureStep[], domains: TWorld["domains"]): string[] =>
	reachedSteps(lines).flatMap(({ action }) => contractWrites(action.step, (domain) => domains[normalizeDomainKey(domain)]?.topology?.persistedAs));

// C-DECISION: the lines run apart from the statement that saves them, so an action that a person confirms for that statement refuses the save as it refuses the start of a process.
// C-DECISION: the step of a line declares what every caller of it needs, and a read returns what its caller reads. So the list holds each read of the writer beside what the lines require, and the lines read
// as widely as their writer did.
// C-DECISION: an argument may name a file only as its line runs, as a variable does, so the list holds each action that only an argument determines which the writer may take at the save. One that a person
// confirms, or that the quorum lists, isn't among them, and a line that comes to need it is refused as it runs.
/** Returns the actions that `lines`, the statements that `what` runs apart from the call in force, run under. Throws the refusal of the first action that the call lacks of those they require, of one
 *  that a person confirms before the call takes it, and of a line that requires every action, since no list bounds it: `field` states the lines. */
export function actionsApart(what: string, field: string, lines: readonly TFeatureStep[], quorum: TDeclaredQuorum | undefined): TAction[] {
	const requirements = requirementsOf(lines);
	const lacked = requirements.map((each) => mayRun(inCall(), each)).find((action) => action !== undefined);
	if (lacked !== undefined) throw refusalError(widening(lacked));
	const actions = actionsIn(requirements);
	if (actions.some((action) => action === EVERY_ACTION))
		throw refusalError(fieldRefusal(field, `a line requires every action, which only a feature's own line holds. State that line in the feature instead of in ${what}`));
	admitApart(what, actions);
	return [...new Set([...actions, ...argumentActionsHeld(quorum), ...readsHeld()])];
}

/** Returns how `statement`, which `what` proves apart from the call in force and later than it, is proved each time: under `needs`, the actions it requires with the reads and the writes that the call in force holds, and
 *  inside each statement that encloses it. Throws as `actionsApart` does. */
export function provedLater(what: string, field: string, statement: readonly TFeatureStep[], quorum: TDeclaredQuorum | undefined): { needs: string[]; within: TStepContext } {
	const needs = [...new Set([...actionsApart(what, field, statement, quorum), ...writeActionsHeld()])];
	return { needs, within: laterCall(needs) };
}

/** Returns the context that runs text which another party wrote under `allowed`, the actions that a record keeps for the text, of which it holds those that the call in force holds. */
export async function underActionsOf(world: TWorld, allowed: readonly string[]): Promise<TStepContext> {
	const held = await heldOfCall(world, allowed);
	return (run) => runAnothersText(held, run);
}

/** Returns the context that the lines of `rule` run in: the call in force for a rule that a feature or a background states, and for a saved one the actions that its save recorded. Returns the refusal of a
 *  saved rule whose lines require an action that its record doesn't list, whose remedy saves the lines again. */
export async function savedLinesContext(world: TWorld, { outcome, proof, wayfare, savedUnder }: TWaypointRule): Promise<TStepContext | TCausedRefusal> {
	if (savedUnder === undefined) return (run) => run();
	const unlisted = linesActions([...proof, ...wayfare]).filter((action) => !capabilityAllows([...savedUnder], action));
	if (unlisted.length === 0) return await underActionsOf(world, savedUnder);
	const issue = `the record of the saved waypoint "${outcome}" doesn't list ${unlisted.join(" and ")}, which its lines require, so they don't run. Save the same lines again to record it`;
	return { ...fieldRefusal(STATEMENTS_FIELD, issue), remedy: { do: REMEDY.call, step: SAVE_DECLARATION_METHOD } };
}
