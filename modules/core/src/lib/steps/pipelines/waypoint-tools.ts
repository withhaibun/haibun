/**
 * The tool of each waypoint in scope, which the registry holds among the tools of the steps, so every reader of the registry lists a
 * waypoint and every transport calls it as it does a step. A waypoint's tool states its outcome as its pattern, its outcome's
 * placeholders as its parameters, its wayfare's title as its description and the library that states its rule. A call of it requires
 * what the step that ensures a waypoint requires, the action that applies one, and each action the lines of its proof and its wayfare
 * require. The call is stated as that step's call of the outcome with the call's values (`StepTool.calls`).
 */
import type { TWorld } from "../../actuality/domains/world.js";
import { linesActions } from "../../actuality/pipelines/saved-lines.js";
import { parsedRule } from "../../actuality/pipelines/stated-rules.js";
import { actionsRequired, requirementsOf, stepRequirements } from "../../domains/actions.js";
import { constructorName } from "../../domains/constructor-name.js";
import { itemAt } from "../../domains/item-at.js";
import { errorDetail } from "../../domains/util.js";
import { sameEntries } from "../derivations/held-per-entries.js";
import { stepDeclaration } from "../derivations/step-tools.js";
import { stepMethodName, stepOfMethod } from "../domains/step-method.js";
import { READING, type AStepper, type TStatedRule, type TStepperStep } from "../domains/stepper.js";
import { ENTRY_KIND, WAYPOINTS_DESCRIPTION, WAYPOINTS_LISTED_AS, WAYPOINT_OUTCOME_PARAM, waypointMethod } from "../domains/waypoint-call.js";
import type { StepTool } from "./step-registry.js";

/** The refusal of two outcomes in scope whose words give one method. */
export const waypointsNamedAlikeRefusal = (method: string, outcomes: readonly string[]): string =>
	`the waypoints ${outcomes.map((outcome) => `"${outcome}"`).join(" and ")} are both listed as ${method}. Word one of the outcomes differently.`;

/** What the log states of a waypoint in scope that isn't listed, with why its parameters can't be declared. */
const waypointNotListedSaid = (outcome: string, why: string): string => `the waypoint "${outcome}" isn't listed among the steps: ${why}`;

/** A step that states waypoints' rules, with its stepper, its name and the tool of its stepper's step that ensures a waypoint. */
type TStating = { stepper: AStepper; stepName: string; step: TStepperStep; ensuring: TStepperStep; ensure: StepTool };

/** A value of a waypoint's call as its line quotes it: a text as it is, and any other value as its JSON text. */
const quotable = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value));

export class WaypointTools {
	/** The rules the held tools were built from, each compared by identity, so the tools are built again only where the rules in scope change. */
	private held: { rules: readonly TStatedRule[]; tools: ReadonlyMap<string, StepTool> } = { rules: [], tools: new Map() };

	constructor(
		private readonly steppers: readonly AStepper[],
		private readonly world: TWorld,
	) {}

	// X-DECISION: a waypoint is called by name through the step of its own stepper that reads as `ensure`, so a stepper that states
	// rules and declares no such step lists no waypoint: its outcomes are stated by lines alone.
	/** The steps of the steppers that state rules, each with the tool among `steps` that ensures a waypoint of its stepper. */
	private stating(steps: ReadonlyMap<string, StepTool>): TStating[] {
		return this.steppers.flatMap((stepper) => {
			const declared = Object.entries(stepper.steps);
			const [ensureName, ensuring] = declared.find(([, step]) => step.reading === READING.ensure) ?? [];
			const ensure = ensureName === undefined ? undefined : steps.get(stepMethodName(stepper, ensureName));
			if (ensuring === undefined || ensure === undefined) return [];
			return declared.flatMap(([stepName, step]) => (step.rules === undefined || step.reading === undefined ? [] : [{ stepper, stepName, step, ensuring, ensure }]));
		});
	}

	/** The tool of each waypoint in scope now, by its method, among the tools `steps` of the steps. The same map is returned while the
	 *  rules in scope stay the same. Throws where two outcomes give one method. */
	tools(steps: ReadonlyMap<string, StepTool>): ReadonlyMap<string, StepTool> {
		const stated = this.stating(steps).flatMap((stating) => (stating.step.rules === undefined ? [] : stating.step.rules().map((rule) => ({ stating, rule }))));
		const rules = stated.map(({ rule }) => rule);
		if (sameEntries(this.held.rules, rules)) return this.held.tools;
		const tools = new Map<string, StepTool>();
		for (const [outcome, alike] of Map.groupBy(stated, ({ rule }) => rule.outcome)) {
			const tool = this.toolOf(
				itemAt(alike, 0).stating,
				alike.map(({ rule }) => rule),
			);
			if (tool === undefined) continue;
			const named = tools.get(tool.descriptor.method);
			if (named !== undefined) throw new Error(waypointsNamedAlikeRefusal(tool.descriptor.method, [named.descriptor.pattern, outcome]));
			tools.set(tool.descriptor.method, tool);
		}
		this.held = { rules, tools };
		return tools;
	}

	// X-DECISION: a feature states a waypoint as it is written, so an outcome may name a domain that no stepper registers. A call of it by
	// name can't state its values, so the waypoint isn't listed and the log states why; the other waypoints and the steps stay listed.
	/** The declaration of a waypoint's parameters, or undefined, with a warning in the log, where its outcome doesn't declare them. */
	private declared(stepper: AStepper, stepName: string, step: TStepperStep, outcome: string): ReturnType<typeof stepDeclaration> | undefined {
		try {
			return stepDeclaration(stepper, stepName, step, this.world);
		} catch (err) {
			this.world.eventLogger.warn(waypointNotListedSaid(outcome, errorDetail(err)));
			return undefined;
		}
	}

	/** The tool of the waypoint that `rules`, the rules of one outcome in scope, state. A proof proves the outcome through each of them,
	 *  so a call requires what the lines of each require. The lines of a saved rule run under the actions its save recorded, so they add none. */
	private toolOf({ stepper, stepName, step, ensuring, ensure }: TStating, rules: readonly TStatedRule[]): StepTool | undefined {
		const { outcome, pattern, description, library } = itemAt(rules, 0);
		const method = waypointMethod(outcome);
		const declared = this.declared(stepper, stepOfMethod(method).stepName, { ...ensuring, gwta: pattern, description }, outcome);
		if (declared === undefined) return undefined;
		const { descriptor, paramDomainKeys } = declared;
		const lines = rules.flatMap((stated) => {
			const { proof, wayfare, savedUnder } = parsedRule(step, stated);
			return savedUnder === undefined ? [...proof, ...wayfare] : [];
		});
		const { capability } = ensure.descriptor;
		const also = [...actionsRequired(ensure.descriptor), ...actionsRequired(stepRequirements(constructorName(stepper), stepName, step)), ...linesActions(lines)];
		const alsoRequires = [...new Set(also)].filter((action) => action !== capability);
		return {
			descriptor: {
				...descriptor,
				kind: ENTRY_KIND.waypoint,
				library,
				method,
				stepperName: WAYPOINTS_LISTED_AS,
				stepperDescription: WAYPOINTS_DESCRIPTION,
				pattern: outcome,
				...requirementsOf({ ...ensure.descriptor, alsoRequires: alsoRequires.length === 0 ? undefined : alsoRequires }),
			},
			paramDomainKeys,
			transport: "local",
			isAsync: true,
			handler: ensure.handler,
			calls: (input) => ({
				tool: ensure,
				input: { [WAYPOINT_OUTCOME_PARAM]: { waypoint: outcome, params: Object.fromEntries(Object.entries(input).map(([name, value]) => [name, quotable(value)])) } },
			}),
		};
	}
}
