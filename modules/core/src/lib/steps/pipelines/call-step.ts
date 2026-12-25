/**
 * Calls a registered step by name, with its arguments as data instead of a written line.
 *
 * A caller that runs a step without a feature file needs four things: the tool from the registry, a synthetic seqPath,
 * a feature step built for transport, and dispatch. External protocols, chains, goals and agents that act on a delegated
 * proposal are such callers. This module performs all four, so one module defines the shape of a call by name. The
 * step's gate, cycles and record treat such a call the same as a written line.
 *
 * `StepRegistry.named` throws for a name that isn't registered, before dispatch. A caller that handles a missing step
 * calls `named` itself and catches the error. `callStepByName` returns the seqPath because a caller that records the call
 * needs its identity.
 */
import { runSteppers, type TWorld } from "../../actuality/domains/world.js";
import { runRegistry, type StepTool } from "./step-registry.js";
import { hostOfMethodName, stepMethodName } from "../domains/step-method.js";
import { declaredComponents, type AStepper, type TStepperStep, type TFeatureStep } from "../domains/stepper.js";
import { lineOfCall, mapInputToStepValues } from "../derivations/named-vars.js";
import { validateToolInput } from "../derivations/tool-validation.js";
import { actionNotOK } from "../../domains/util.js";
import { constructorName } from "../../domains/constructor-name.js";
import { errorDetail } from "../../domains/util.js";
import { DOMAIN_STATEMENT, persistedDomainOf, registeredDomain, takesOneStatement } from "../../domains/domains.js";
import { Access, declaredLevels } from "../../domains/resources.js";
import { readDeclarationsOf } from "../../records/derivations/read-records.js";
import { partDeclarationIn } from "../../records/derivations/unit-parts.js";
import { requiredReferencesOf, typesNamedBy } from "../../records/derivations/named-records.js";
import { lineOfStatementValue, StatementValueSchema } from "../domains/statement-value.js";
import { proveClaimed, type DispatchContext } from "../../actuality/pipelines/step-dispatch.js";
import { misreadOf, Resolver } from "../../actuality/pipelines/resolver.js";
import { refuseUnqualified } from "../derivations/qualifier-refusal.js";
import { allocateSyntheticSeqPath } from "../../domains/host-id.js";
import type { TSeqPath, TStepResult } from "../../domains/protocol.js";
import { runInCall, runInvoked } from "../../domains/capability-context.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { ComponentDelegationSchema, type TComponentGrant, type TComponentStep } from "../../domains/authority-types.js";
import { actionsRequired, actionsToReadAndWrite } from "../../domains/actions.js";
import { writeLevels } from "../domains/contract.js";

/**
 * Returns the feature step that a call from a transport (RPC, MCP) runs as, with input that holds each value as the step
 * takes it. A feature line holds its feature step; a call from outside actuality builds one from the tool and its input. It
 * reads the registered step definition, so dispatch (augment, autoAssert, preconditions) receives the same shape from both
 * paths. It doesn't parse a statement: a caller that states one calls `validatedFeatureStep`, and a statement parameter of a step
 * built here is refused where its arguments are read.
 */
export const buildFeatureStepForTransport = (tool: StepTool, input: Readonly<Record<string, unknown>>, seqPath: TSeqPath): TFeatureStep =>
	featureStepOfCall(tool, input, input, seqPath);

/**
 * Returns the feature step that a call from a transport runs as, with its input validated and coerced by each parameter's
 * domain, and each statement it states parsed to its steps as the call arrives. The step's line and terms state the input as the
 * call gave it, so the line states a statement as its text rather than as its resolved steps. Throws where the input doesn't
 * validate, a statement it states doesn't resolve to one step, a read statement it states isn't a read, or the call's line reads as another statement.
 */
export function validatedFeatureStep(tool: StepTool, input: Record<string, unknown>, seqPath: TSeqPath, world: TWorld, steppers: AStepper[]): TFeatureStep {
	const values = validateToolInput(seqPath, tool, input, world);
	const step = featureStepOfCall(tool, statedLines(tool, input, world), values, seqPath);
	// The host that runs a remote step parses the statements its call states.
	if (tool.stepDef === undefined) return step;
	const called = Resolver.within(steppers, world).withStatements(step);
	const misread = misreadOf(step.in, tool.descriptor, steppers, world);
	if (misread !== undefined) throw Error(misread);
	// Dispatch reads whether the call holds the value of each qualifier its step requires, since the envelope that states a level is in force there. The
	// statements the call holds are enclosed by the same.
	return refuseUnqualified(called, new Set(tool.stepDef.requiresQualifiers));
}

/** A call's input with each statement it states as a call stated as that call's line, so the line of the call states it. */
export const statedLines = (tool: StepTool, input: Record<string, unknown>, world: TWorld): Record<string, unknown> =>
	Object.fromEntries(
		Object.entries(input).map(([key, value]) =>
			takesOneStatement(tool.paramDomainKeys.get(key)) && typeof value !== "string"
				? [key, lineOfStatementValue(StatementValueSchema.parse(registeredDomain(world.domains, DOMAIN_STATEMENT, key).schema.parse(value)))]
				: [key, value],
		),
	);

/** The feature step of a call whose line states `stated` and whose values are `values`, without its statements' steps. */
export function featureStepOfCall(tool: StepTool, stated: Readonly<Record<string, unknown>>, values: Readonly<Record<string, unknown>>, seqPath: TSeqPath): TFeatureStep {
	// A proxy tool (RemoteStepperProxy) dispatches out of process and doesn't hold a step definition in this process. The
	// carrier holds the step's pattern and an action that refuses, so the handler runs.
	const { descriptor } = tool;
	const step: TStepperStep =
		tool.stepDef === undefined
			? {
					gwta: descriptor.pattern,
					description: "A carrier for a step that runs at another host: it holds the step's pattern and an action that refuses, since this process doesn't run the step's action.",
					action: () => actionNotOK(`${descriptor.method} runs at another host, so this process doesn't run its action`),
				}
			: tool.stepDef;
	// A tool of another host is registered under a host-scoped method. Its stepper and step names are the names that host
	// registers, and dispatch resolves a step by those names. A call to a remote tool without targetHostId resolves the
	// local step of the same name and runs it in this process.
	const targetHostId = hostOfMethodName(descriptor.method);
	return {
		...(targetHostId === undefined ? {} : { targetHostId }),
		// `in` holds the feature line that states this call, so the record of a call from outside actuality is a line a feature can run.
		in: lineOfCall(descriptor.pattern, stated),
		action: { stepperName: descriptor.stepperName, actionName: descriptor.stepName, step, stepValuesMap: mapInputToStepValues(stated, values, descriptor.pattern) },
		statements: new Map(),
		seqPath,
		programmatic: true,
	};
}

/** The result of a call by name: the call's synthetic seqPath and the step's result. */
type TStepCall = { seqPath: TSeqPath; result: TStepResult };

/** The input of a step that doesn't take an argument. */
export const NO_INPUT: Readonly<Record<string, unknown>> = {};

/** Proves the feature step `stepOf` builds for the tool of `method`, at a seqPath this host allocates. */
async function proveCall(ctx: DispatchContext, method: string, stepOf: (tool: StepTool, seqPath: TSeqPath) => TFeatureStep): Promise<TStepCall> {
	const tool = ctx.registry.named(method);
	const seqPath = allocateSyntheticSeqPath(ctx.world);
	const result = await proveClaimed(ctx, stepOf(tool, seqPath));
	return { seqPath, result };
}

export const callStepByName = (ctx: DispatchContext, method: string, input: Readonly<Record<string, unknown>>): Promise<TStepCall> =>
	proveCall(ctx, method, (tool, seqPath) => buildFeatureStepForTransport(tool, input, seqPath));

/**
 * Calls a step by name from a stepper. A stepper holds its world and its steppers but doesn't hold a registry, so the
 * call reads actuality's registry through `runRegistry`. A new registry lacks the tools a transport added to actuality's
 * registry.
 */
export async function callStepFrom(from: { getWorld: () => TWorld; steppers: AStepper[] }, method: string, input: Readonly<Record<string, unknown>>): Promise<TStepCall> {
	const world = from.getWorld();
	return await callStepByName({ registry: runRegistry(world), world, steppers: from.steppers }, method, input);
}

/** Calls a step by name from a stepper with input as a caller states it. Each value is validated and coerced by its
 *  parameter's domain, as a call over RPC is, so a statement given as text resolves to its steps. Throws where the input
 *  doesn't validate. */
export async function callStatedStepFrom(from: { getWorld: () => TWorld; steppers: AStepper[] }, method: string, input: Record<string, unknown>): Promise<TStepCall> {
	const world = from.getWorld();
	const ctx = { registry: runRegistry(world), world, steppers: from.steppers };
	return await proveCall(ctx, method, (tool, seqPath) => validatedFeatureStep(tool, input, seqPath, world, from.steppers));
}

/** Calls the step `method` by name with input as a caller states it (`callStatedStepFrom`), as the invocation of the change request the
 *  Note `grant` grants (`runInvoked`), for each action the step requires, which the registry states: the call runs those of them the
 *  quorum lists, and no other action it lists. The pipeline that read the grant, its quorum and its reading calls it. */
export async function callInvokedStepFrom(
	from: { getWorld: () => TWorld; steppers: AStepper[] },
	grant: string,
	method: string,
	input: Record<string, unknown>,
): Promise<TStepCall> {
	const { descriptor } = runRegistry(from.getWorld()).calledWith(method, input);
	return await runInvoked({ grant, actions: actionsRequired(descriptor) }, () => callStatedStepFrom(from, method, input));
}

/** Returns the actions a call of the step `method` holds: each action the step requires, and the read and the write
 *  action of each level its contract writes at (`writeLevels`). Throws where another host runs the step or it doesn't state `readsAt`. */
function stepActions(world: TWorld, method: string, { descriptor, stepDef }: StepTool): string[] {
	const { readsAt } = descriptor;
	if (stepDef === undefined) throw new Error(`${method} runs at another host, and a component calls a step this process runs. Name a step of this process`);
	if (readsAt === undefined) throw new Error(`${method} is called from a component and doesn't state readsAt, the level of the records it reads`);
	return [...actionsRequired(descriptor), ...actionsToReadAndWrite(readsAt, writeLevels(stepDef, world.domains))];
}

/** The refusal of a component's delegation that reads a type no persisted domain declares, naming the stepper that declares it. */
export const undeclaredReadsRefusal = (stepper: string, component: string, reads: string): string =>
	`${stepper} declares that ${component} reads ${reads}, which isn't a persisted type. Name the declared type whose records ${component} reads`;
/** The refusal of a component's delegation that reads the records of `reads` and not those of `names`, a type kept at private whose records the field `field` of each names. */
export const unreadReferencesRefusal = (stepper: string, component: string, reads: string, field: string, names: string): string =>
	`${stepper} declares that ${component} reads ${reads}, whose required field ${field} names a ${names}, and ${component} doesn't read ${names}, so a typed read of a ${reads} is refused where that ${names} is private. Name ${names} among the types ${component} reads`;

/** Throws where a component reads a type whose schema requires the ids of records it may not read: records of a type that is kept at private and that `reads` doesn't name. */
function assertReadsReferences(domains: TWorld["domains"], stepper: string, component: string, reads: readonly string[]): void {
	const declarations = readDeclarationsOf(domains);
	for (const read of reads) {
		const declaration = partDeclarationIn(declarations, read);
		for (const field of requiredReferencesOf(declaration)) {
			const unread = typesNamedBy(declaration, field).find((type) => !reads.includes(type) && declaredLevels(persistedDomainOf(domains, type))?.levels.includes(Access.private));
			if (unread !== undefined) throw new Error(unreadReferencesRefusal(stepper, component, read, field, unread));
		}
	}
}

/** Returns the grant of each component `steppers` declare: its declaration, with each step it calls and the actions a call of that step
 *  holds, and the actions its delegation allows, which are the actions of those steps or the actions it states. Throws where two
 *  components share a name, since a component's delegation is found by its target. */
export function componentGrants(world: TWorld, steppers: readonly AStepper[]): TComponentGrant[] {
	const grants = steppers.flatMap((stepper) =>
		declaredComponents(stepper).map((declared): TComponentGrant => {
			const { component, allows, because } = ComponentDelegationSchema.parse(declared);
			const name = constructorName(stepper);
			const { reads } = allows;
			for (const read of reads) if (persistedDomainOf(world.domains, read) === undefined) throw new Error(undeclaredReadsRefusal(name, component, read));
			assertReadsReferences(world.domains, name, component, reads);
			if ("actions" in allows) return { component, stepper: name, steps: [], allowedAction: allows.actions, reads, because };
			// A step with cases is a step of the component for each case, so a call of one case holds that case's actions alone.
			const steps = allows.steps.flatMap((step): TComponentStep[] => {
				const method = stepMethodName(name, step);
				const tool = runRegistry(world).named(method);
				if (tool.cases === undefined) return [{ method, allowedAction: stepActions(world, method, tool) }];
				return [...tool.cases].map(([stated, called]) => ({ method, case: stated, allowedAction: stepActions(world, method, called) }));
			});
			return { component, stepper: name, steps, allowedAction: [...new Set(steps.flatMap(({ allowedAction }) => allowedAction))], reads, because };
		}),
	);
	const shared = grants.find((grant, i) => grants.findIndex((other) => other.component === grant.component) !== i);
	if (shared !== undefined) throw new Error(`two steppers declare the component ${shared.component}, and each component's delegation targets its own name`);
	return grants;
}

/** Runs `within` as `component`, under the delegation the instance recorded to it, holding the actions its declaration states and reading
 *  the private records of the types it names alone. A route that serves public records calls it for the private reads it computes from. */
export function runAsComponent<T>(world: TWorld, component: string, within: () => Promise<T>): Promise<T> {
	return runInCall(heldAuthority(world.runtime, `a call of ${component}`).componentCall(component, undefined), within);
}

/**
 * Calls a step by name from a component, under the delegation the instance recorded to it, acting as `principal`, the party for which
 * the component acts once its protocol proved that party, such as an activity's signer, or as an unnamed principal where its protocol
 * doesn't prove one. The call holds the actions of that step alone and reads the private records of the component's types alone, within its delegation, and the authority refuses a call
 * of a component that doesn't hold its delegation or doesn't declare the step. The step's gate, record and proof are a call's, so what
 * the component did reads as that step, and why it holds reads as the delegation.
 */
export async function callStepAsComponent(world: TWorld, component: string, method: string, input: Record<string, unknown>, principal: string | undefined): Promise<TStepCall> {
	const stated = runRegistry(world).caseStatedBy(method, input);
	const call = heldAuthority(world.runtime, `a call of ${component}`).componentCall(component, { method, principal, ...(stated === undefined ? {} : { case: stated }) });
	return await runInCall(call, () => callStatedStepFrom({ getWorld: () => world, steppers: runSteppers(world) }, method, input));
}

/** What the log states of a call of `method` that took effect where the read `answering` threw `detail`. */
export const unansweredSaid = (method: string, answering: string, detail: string): string => `${method} ran, and ${answering} didn't return what it changed: ${detail}`;

/** Returns the result of `tool` for a caller that reads what the step changed. It calls the read step that the
 *  descriptor's `answeredBy` names, whether the step passed or failed. A failed step may still have changed its target: a
 *  navigation can reach its page and fail while it waits for that page. It returns the read's result for a passed step.
 *  It returns a failed step's failure with the read's products. It returns the step's own result where the descriptor doesn't
 *  name a read step, and where the read fails or its caller may not make it, since the step has taken effect whatever the read does. */
export async function answeredFor(ctx: DispatchContext, tool: StepTool, result: TStepResult): Promise<TStepResult> {
	const { answeredBy, stepperName, method } = tool.descriptor;
	if (!answeredBy) return result;
	const answering = stepMethodName(stepperName, answeredBy);
	let read: TStepResult;
	try {
		({ result: read } = await callStepByName(ctx, answering, NO_INPUT));
	} catch (err) {
		ctx.world.eventLogger.warn(unansweredSaid(method, answering, errorDetail(err)));
		return result;
	}
	if (!read.ok) return result;
	return result.ok ? read : { ...result, products: read.products };
}
