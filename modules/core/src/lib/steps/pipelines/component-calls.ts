/**
 * What a component calls and reads: the delegation each stepper declares for a component of its own, such as an inbox or a status list's route, and the calls the
 * component makes under the delegation the instance recorded to it.
 */
import { runSteppers, type TWorld } from "../../actuality/domains/world.js";
import { constructorName } from "../../domains/constructor-name.js";
import { persistedDomainOf } from "../../domains/domains.js";
import { Access, declaredLevels } from "../../domains/resources.js";
import { actionsRequired, actionsToReadAndWrite } from "../../domains/actions.js";
import { ComponentDelegationSchema, type TComponentGrant, type TComponentStep } from "../../domains/authority-types.js";
import { runInCall } from "../../domains/capability-context.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { partDeclarationIn } from "../../records/derivations/unit-parts.js";
import { requiredReferencesOf, typesNamedBy } from "../../records/derivations/named-records.js";
import { writeLevels } from "../domains/contract.js";
import { stepMethodName } from "../domains/step-method.js";
import { declaredComponents, type AStepper } from "../domains/stepper.js";
import { StepCalls, type TStepCall } from "./call-step.js";
import { runRegistry } from "./step-registry.js";

/** The refusal of a component's delegation that reads a type no persisted domain declares, naming the stepper that declares it. */
export const undeclaredReadsRefusal = (stepper: string, component: string, reads: string): string =>
	`${stepper} declares that ${component} reads ${reads}, which isn't a persisted type. Name the declared type whose records ${component} reads`;
/** The refusal of a component's delegation that reads the records of `reads` and not those of `names`, a type kept at confidential whose records the field `field` of each names. */
export const unreadReferencesRefusal = (stepper: string, component: string, reads: string, field: string, names: string): string =>
	`${stepper} declares that ${component} reads ${reads}, whose required field ${field} names a ${names}, and ${component} doesn't read ${names}, so a typed read of a ${reads} is refused where that ${names} is confidential. Name ${names} among the types ${component} reads`;

// C-DECISION: a component's calls are a class of their own beside `StepCalls`, since they act under the delegation a component holds, and `StepCalls` acts as its caller.
/** The delegations and the calls of a world's components. */
export class ComponentCalls {
	constructor(private readonly world: TWorld) {}

	/** Returns the grant of each component `steppers` declare: its declaration, with each step it calls and the actions a call of that step
	 *  holds, and the actions its delegation allows, which are the actions of those steps or the actions it states. Throws where two
	 *  components share a name, since a component's delegation is found by its target. */
	grants(steppers: readonly AStepper[]): TComponentGrant[] {
		const grants = steppers.flatMap((stepper) =>
			declaredComponents(stepper).map((declared): TComponentGrant => {
				const { component, allows, because } = ComponentDelegationSchema.parse(declared);
				const name = constructorName(stepper);
				const { reads } = allows;
				for (const read of reads) if (persistedDomainOf(this.world.domains, read) === undefined) throw new Error(undeclaredReadsRefusal(name, component, read));
				this.assertReadsReferences(name, component, reads);
				if ("actions" in allows) return { component, stepper: name, steps: [], allowedAction: allows.actions, reads, because };
				const steps = allows.steps.map((step): TComponentStep => {
					const method = stepMethodName(name, step);
					return { method, allowedAction: this.actionsOf(method) };
				});
				return { component, stepper: name, steps, allowedAction: [...new Set(steps.flatMap(({ allowedAction }) => allowedAction))], reads, because };
			}),
		);
		const shared = grants.find((grant, i) => grants.findIndex((other) => other.component === grant.component) !== i);
		if (shared !== undefined) throw new Error(`two steppers declare the component ${shared.component}, and each component's delegation targets its own name`);
		return grants;
	}

	/** Runs `within` as `component`, under the delegation the instance recorded to it, holding the actions its declaration states and reading
	 *  the confidential records of the types it names alone. A route that serves unrestricted records calls it for the confidential reads it computes from. */
	run<T>(component: string, within: () => Promise<T>): Promise<T> {
		return runInCall(heldAuthority(this.world.runtime, `a call of ${component}`).componentCall(component, undefined), within);
	}

	/**
	 * Calls a step by name from a component, under the delegation the instance recorded to it, acting as `principal`, the party for which
	 * the component acts once its protocol proved that party, such as an activity's signer, or as an unnamed principal where its protocol
	 * doesn't prove one. The call holds the actions of that step alone and reads the confidential records of the component's types alone, within its delegation, and the authority refuses a call
	 * of a component that doesn't hold its delegation or doesn't declare the step. The step's gate, record and proof are a call's, so what
	 * the component did reads as that step, and why it holds reads as the delegation.
	 */
	async call(component: string, method: string, input: Record<string, unknown>, principal: string | undefined): Promise<TStepCall> {
		const call = heldAuthority(this.world.runtime, `a call of ${component}`).componentCall(component, { method, principal });
		return await runInCall(call, () => StepCalls.of(this.world, runSteppers(this.world)).stated(method, input));
	}

	/** Returns the actions a call of the step `method` holds: each action the step requires, and the read and the write
	 *  action of each level its contract writes at (`writeLevels`). Throws where another host runs the step or it doesn't state the level of the records it reads. */
	private actionsOf(method: string): string[] {
		const { descriptor, stepDef } = runRegistry(this.world).named(method);
		const { readsRecordsAt } = descriptor;
		if (stepDef === undefined) throw new Error(`${method} runs at another host, and a component calls a step this process runs. Name a step of this process`);
		if (readsRecordsAt === undefined) throw new Error(`${method} is called from a component and doesn't state readsRecordsAt, the level of the records it reads`);
		return [...actionsRequired(descriptor), ...actionsToReadAndWrite(readsRecordsAt, writeLevels(stepDef, this.world.domains))];
	}

	/** Throws where a component reads a type whose schema requires the ids of records it may not read: records of a type that is kept at confidential and that `reads` doesn't name. */
	private assertReadsReferences(stepper: string, component: string, reads: readonly string[]): void {
		const declarations = readDeclarationsOf(this.world.domains);
		for (const read of reads) {
			const declaration = partDeclarationIn(declarations, read);
			for (const field of requiredReferencesOf(declaration)) {
				const unread = typesNamedBy(declaration, field).find(
					(type) => !reads.includes(type) && declaredLevels(persistedDomainOf(this.world.domains, type))?.levels.includes(Access.confidential),
				);
				if (unread !== undefined) throw new Error(unreadReferencesRefusal(stepper, component, read, field, unread));
			}
		}
	}
}
